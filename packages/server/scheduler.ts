import { randomBytes } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { chmod, mkdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { JOB_FILE, jobName, matchesBranch, resolveConfig, resolveInputs, type JobConfig } from './config.ts'
import type { Db, JobRow, RepoRow, RunRow, Status } from './db.ts'
import type { Executor, JobProcess, JobSpec } from './executor.ts'
import * as git from './git.ts'
import { HttpError, now } from './util.ts'
import { hashToken, type Vault } from './vault.ts'

export const JOBS_DIR = '.ponton'

export interface LogLine {
  jobId: number
  seq: number
  ts: string
  stream: 'stdout' | 'stderr' | 'system'
  text: string
}

export interface TriggerRequest {
  branch: string
  sha?: string
  trigger: string
  jobs?: string[]
  inputs?: Record<string, string>
}

interface PlannedJob {
  file: string
  name: string
  label: string
  config?: JobConfig
  inputs: Record<string, string>
  error: string | null
}

export interface SchedulerOptions {
  dataDir: string
  concurrency: number
  defaultImage: string
  jobApiUrl: () => string
}

function masker(secrets: string[]): (text: string) => string {
  const values = secrets.filter((v) => v.length >= 4).flatMap((v) => v.split('\n').filter((l) => l.length >= 4))
  return (text) => values.reduce((t, v) => t.replaceAll(v, '***'), text)
}

export class Scheduler {
  readonly events = new EventEmitter().setMaxListeners(0)

  private db: Db
  private vault: Vault
  private executor: Executor
  private opts: SchedulerOptions
  private queue: number[] = []
  private running = 0
  private inFlight = new Set<Promise<void>>()
  private processes = new Map<number, JobProcess>()
  private canceled = new Set<number>()
  private seq = new Map<number, number>()
  private repoLocks = new Map<string, Promise<unknown>>()

  constructor(db: Db, executor: Executor, vault: Vault, opts: SchedulerOptions) {
    this.db = db
    this.vault = vault
    this.executor = executor
    this.opts = opts
  }

  recover() {
    const at = now()
    this.db.run(
      `UPDATE jobs SET status = 'failed', error = 'server restarted', finishedAt = ? WHERE status IN ('queued', 'running')`,
      at,
    )
    this.db.run(`UPDATE runs SET status = 'failed', finishedAt = ? WHERE status IN ('queued', 'running')`, at)
  }

  mirrorPath(repo: string): string {
    return join(this.opts.dataDir, 'mirrors', `${repo}.git`)
  }

  private lock<T>(repo: string, fn: () => Promise<T>): Promise<T> {
    const next = (this.repoLocks.get(repo) ?? Promise.resolve()).then(fn, fn)
    this.repoLocks.set(
      repo,
      next.catch(() => {}),
    )
    return next
  }

  trigger(repoName: string, req: TriggerRequest): Promise<RunRow> {
    const repo = this.db.get<RepoRow>('SELECT * FROM repos WHERE name = ?', repoName)
    if (!repo) throw new HttpError(404, `unknown repo "${repoName}"`)
    const { branch } = req
    if (typeof branch !== 'string' || !git.validBranch(branch)) throw new HttpError(400, 'invalid branch name')
    if (req.sha !== undefined && !/^[0-9a-f]{7,64}$/.test(req.sha)) throw new HttpError(400, 'invalid sha')
    if (req.inputs && Object.keys(req.inputs).length && !req.jobs?.length) {
      throw new HttpError(400, 'inputs need a job: name the job they are for')
    }

    return this.lock(repoName, async () => {
      const mirror = this.mirrorPath(repoName)
      await mkdir(join(this.opts.dataDir, 'mirrors'), { recursive: true })
      await git.sync(repo.url, mirror)
      const sha = await git.resolveCommit(mirror, req.sha ?? `refs/heads/${branch}`)
      if (!sha) throw new HttpError(404, req.sha ? `commit ${req.sha} not found` : `branch "${branch}" not found`)

      const files = await git.listFiles(mirror, sha, JOBS_DIR)
      const configs = new Map<string, string | null>()
      for (const f of files.filter((f) => f.endsWith('.json'))) {
        configs.set(f, await git.readFile(mirror, sha, `${JOBS_DIR}/${f}`))
      }
      const planned = this.plan(
        files.filter((f) => JOB_FILE.test(f) && !/\.d\.m?ts$/.test(f)).sort(),
        (f) => configs.get(f) ?? null,
        req,
      )

      const requested = Boolean(req.jobs?.length)
      if (!requested) {
        const active = this.db.all<{ id: number }>(
          `SELECT id FROM runs WHERE repo = ? AND branch = ? AND trigger != 'manual' AND status IN ('queued', 'running')`,
          repoName,
          branch,
        )
        for (const { id } of active) this.cancelRun(id)
      }

      const runId = this.db.run(
        'INSERT INTO runs (repo, branch, sha, message, status, trigger, createdAt, finishedAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        repoName,
        branch,
        sha,
        await git.subject(mirror, sha),
        planned.length ? 'queued' : 'skipped',
        requested ? 'manual' : req.trigger,
        now(),
        planned.length ? null : now(),
      )

      for (const job of planned) {
        const jobId = this.db.run(
          'INSERT INTO jobs (runId, name, label, file, status, error, config, inputs, token, finishedAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
          runId,
          job.name,
          job.label,
          `${JOBS_DIR}/${job.file}`,
          job.error ? 'failed' : 'queued',
          job.error,
          JSON.stringify(job.config ?? {}),
          JSON.stringify(job.inputs),
          hashToken(randomBytes(24).toString('hex')),
          job.error ? now() : null,
        )
        if (job.error) this.log(jobId, 'system', job.error)
        else this.queue.push(jobId)
      }
      this.finalizeRun(runId)
      this.pump()
      return this.db.get<RunRow>('SELECT * FROM runs WHERE id = ?', runId)!
    })
  }

  private plan(files: string[], read: (file: string) => string | null, req: TriggerRequest): PlannedJob[] {
    const names = files.map((file) => jobName(file).name)
    const unknown = (req.jobs ?? []).filter((name) => !names.includes(name))
    if (unknown.length) {
      throw new HttpError(400, `no job named "${unknown[0]}" at this commit (found: ${names.join(', ') || 'none'})`)
    }

    const planned: PlannedJob[] = []
    for (const file of files) {
      const { name, label } = jobName(file)
      const requested = req.jobs?.includes(name) ?? false
      if (req.jobs?.length && !requested) continue

      let config: JobConfig
      try {
        config = resolveConfig(name, read)
      } catch (err) {
        planned.push({ file, name, label, inputs: {}, error: `invalid config: ${(err as Error).message}` })
        continue
      }
      if (!requested && (config.manual || !matchesBranch(config.branches, req.branch))) continue

      const job: PlannedJob = { file, name, label: config.label ?? label, config, inputs: {}, error: null }
      try {
        job.inputs = resolveInputs(config, requested ? (req.inputs ?? {}) : {})
      } catch (err) {
        if (requested) throw new HttpError(400, `${name}: ${(err as Error).message}`)
        job.error = (err as Error).message
      }
      planned.push(job)
    }
    return planned
  }

  cancelRun(runId: number) {
    const jobs = this.db.all<JobRow>(`SELECT * FROM jobs WHERE runId = ? AND status IN ('queued', 'running')`, runId)
    for (const job of jobs) {
      if (job.status === 'queued') {
        this.queue = this.queue.filter((id) => id !== job.id)
        this.db.run(`UPDATE jobs SET status = 'canceled', finishedAt = ? WHERE id = ?`, now(), job.id)
        this.events.emit(`end:${job.id}`)
      } else {
        this.canceled.add(job.id)
        this.processes.get(job.id)?.kill()
      }
    }
    this.finalizeRun(runId)
  }

  log(jobId: number, stream: LogLine['stream'], text: string) {
    const seq = (this.seq.get(jobId) ?? 0) + 1
    this.seq.set(jobId, seq)
    const line: LogLine = { jobId, seq, ts: now(), stream, text }
    this.db.run(
      'INSERT INTO logs (jobId, seq, ts, stream, text) VALUES (?, ?, ?, ?, ?)',
      jobId,
      seq,
      line.ts,
      stream,
      text,
    )
    this.events.emit(`log:${jobId}`, line)
  }

  private pump() {
    while (this.running < this.opts.concurrency && this.queue.length) {
      const id = this.queue.shift()!
      this.running++
      const done = this.runJob(id)
        .catch((err) => console.error(`job ${id}:`, err))
        .finally(() => {
          this.running--
          this.inFlight.delete(done)
          this.pump()
        })
      this.inFlight.add(done)
    }
  }

  private async runJob(id: number) {
    const job = this.db.get<JobRow>('SELECT * FROM jobs WHERE id = ?', id)!
    if (job.status !== 'queued') return
    const run = this.db.get<RunRow>('SELECT * FROM runs WHERE id = ?', job.runId)!
    const config: JobConfig = JSON.parse(job.config)
    const inputs: Record<string, string> = JSON.parse(job.inputs)

    const startedAt = now()
    this.db.run(`UPDATE jobs SET status = 'running', startedAt = ? WHERE id = ?`, startedAt, id)
    this.db.run(
      `UPDATE runs SET status = 'running', startedAt = ? WHERE id = ? AND status = 'queued'`,
      startedAt,
      run.id,
    )

    const token = randomBytes(24).toString('hex')
    this.db.run('UPDATE jobs SET token = ? WHERE id = ?', hashToken(token), id)
    let mask = (text: string) => text
    const log = (stream: LogLine['stream'], text: string) => this.log(id, stream, mask(text))

    const workDir = join(this.opts.dataDir, 'work', `job-${id}`)
    const codeDir = join(workDir, 'code')
    const envFile = join(workDir, 'env.json')
    let exitCode: number | null = null
    let spec: JobSpec | undefined
    let error: string | null = null

    try {
      const secrets = this.db
        .all<{ key: string; value: string }>('SELECT key, value FROM secrets WHERE repo = ?', run.repo)
        .map((secret) => ({ key: secret.key, value: this.vault.decrypt(secret.value) }))
      mask = masker(secrets.map((secret) => secret.value))

      await rm(workDir, { recursive: true, force: true })
      await mkdir(workDir, { recursive: true })
      log('system', `Checking out ${run.repo} ${run.branch} @ ${run.sha.slice(0, 10)}`)
      await git.checkout(this.mirrorPath(run.repo), run.sha, run.branch, codeDir)

      const context = {
        id,
        name: job.name,
        repo: run.repo,
        run: { id: run.id },
        branch: { name: run.branch, sha: run.sha },
        defaultBranch: await git.defaultBranch(this.mirrorPath(run.repo)),
        inputs,
      }
      const env: Record<string, string> = {
        ...config.env,
        ...Object.fromEntries(secrets.map((s) => [s.key, s.value])),
        ...Object.fromEntries(
          Object.entries(inputs).map(([name, value]) => [
            `PONTON_INPUT_${name.toUpperCase().replace(/-/g, '_')}`,
            value,
          ]),
        ),
        CI: 'true',
        PONTON_REPO: run.repo,
        PONTON_BRANCH: run.branch,
        PONTON_SHA: run.sha,
        PONTON_RUN_ID: String(run.id),
        PONTON_JOB_ID: String(id),
        PONTON_JOB_NAME: job.name,
        PONTON_API_URL: this.opts.jobApiUrl(),
        PONTON_JOB_TOKEN: token,
        PONTON_CONTEXT: JSON.stringify(context),
      }
      await writeFile(envFile, JSON.stringify(env), { mode: 0o600 })
      await chmod(envFile, 0o600)

      if (!this.canceled.has(id)) {
        spec = {
          id,
          file: job.file,
          codeDir,
          envFile,
          image: config.image ?? this.opts.defaultImage,
          dockerfile: config.dockerfile,
          cores: config.cores,
          memoryMb: config.memoryMb,
          onLine: log,
        }
        if (this.executor.prepare) {
          log('system', `Preparing image from ${spec.dockerfile ?? spec.image}`)
          spec.image = await this.executor.prepare(spec)
          this.db.run(
            'INSERT INTO images (tag, lastUsedAt) VALUES (?, ?) ON CONFLICT (tag) DO UPDATE SET lastUsedAt = excluded.lastUsedAt',
            spec.image,
            now(),
          )
        }
      }

      if (!this.canceled.has(id)) {
        log(
          'system',
          this.executor.kind === 'docker'
            ? `Starting (${config.cores} cores, ${config.memoryMb}MB)`
            : 'Starting on host',
        )
        const proc = this.executor.start(spec!)
        this.processes.set(id, proc)
        const timer = setTimeout(() => {
          error = `timed out after ${config.timeout} minutes`
          proc.kill()
        }, config.timeout * 60_000)
        try {
          exitCode = await proc.done
        } finally {
          clearTimeout(timer)
          this.processes.delete(id)
        }
      }
    } catch (err) {
      error = (err as Error).message
    }

    await this.removeDir(workDir, spec?.image)

    const status: Status = this.canceled.delete(id) ? 'canceled' : exitCode === 0 && !error ? 'passed' : 'failed'
    if (status === 'canceled') error = null
    log('system', `Job ${status}${error ? `: ${error}` : exitCode ? ` (exit code ${exitCode})` : ''}`)
    this.db.run(
      'UPDATE jobs SET status = ?, exitCode = ?, error = ?, finishedAt = ? WHERE id = ?',
      status,
      exitCode,
      error,
      now(),
      id,
    )
    this.seq.delete(id)
    this.events.emit(`end:${id}`)
    this.finalizeRun(run.id)
  }

  private async removeDir(dir: string, image = this.opts.defaultImage) {
    const remove = () => rm(dir, { recursive: true, force: true })
    try {
      await remove()
    } catch {
      await this.executor.removeFiles?.(dir, image)
      await remove().catch((err) => console.error(`could not remove ${dir}: ${(err as Error).message}`))
    }
  }

  async prune(days: number) {
    if (!(days > 0)) return
    const cutoff = new Date(Date.now() - days * 86_400_000).toISOString()
    const runs = this.db
      .all<{ id: number }>('SELECT id FROM runs WHERE finishedAt IS NOT NULL AND finishedAt < ?', cutoff)
      .map((run) => run.id)
    if (runs.length) {
      const ids = runs.join(', ')
      const jobs = `SELECT id FROM jobs WHERE runId IN (${ids})`
      this.db.transaction(() => {
        this.db.run(`DELETE FROM logs WHERE jobId IN (${jobs})`)
        this.db.run(`DELETE FROM steps WHERE jobId IN (${jobs})`)
        this.db.run(`DELETE FROM annotations WHERE runId IN (${ids})`)
        this.db.run(`DELETE FROM gauges WHERE runId IN (${ids})`)
        this.db.run(`DELETE FROM jobs WHERE runId IN (${ids})`)
        this.db.run(`DELETE FROM runs WHERE id IN (${ids})`)
      })
    }

    const stale = this.db.all<{ tag: string }>('SELECT tag FROM images WHERE lastUsedAt < ?', cutoff)
    for (const { tag } of stale) {
      const gone = await this.executor.removeImage?.(tag)
      if (gone) this.db.run('DELETE FROM images WHERE tag = ?', tag)
    }
  }

  clearWorkDir() {
    return this.removeDir(join(this.opts.dataDir, 'work'))
  }

  private finalizeRun(runId: number) {
    const statuses = this.db
      .all<{ status: Status }>('SELECT status FROM jobs WHERE runId = ?', runId)
      .map((j) => j.status)
    if (!statuses.length || statuses.some((s) => s === 'queued' || s === 'running')) return
    const status: Status = statuses.includes('failed')
      ? 'failed'
      : statuses.includes('canceled')
        ? 'canceled'
        : 'passed'
    this.db.run(
      `UPDATE runs SET status = ?, finishedAt = ? WHERE id = ? AND status IN ('queued', 'running')`,
      status,
      now(),
      runId,
    )
  }

  async shutdown() {
    this.queue = []
    for (const [id, proc] of this.processes) {
      this.canceled.add(id)
      proc.kill()
    }
    await Promise.all(this.inFlight)
  }
}
