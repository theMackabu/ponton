import { createHash, createHmac, timingSafeEqual } from 'node:crypto'
import { rm } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import {
  GaugeDisplays,
  GaugeStates,
  GaugeTypes,
  type GaugeDisplay,
  type GaugeState,
  type GaugeType,
} from '../sdk/format.ts'
import type { Db, JobRow, RepoRow, RunRow } from './db.ts'
import type { LogLine, Scheduler } from './scheduler.ts'
import { HttpError, now } from './util.ts'

const MAX_BODY = 5 * 1024 * 1024
const JOB_COLUMNS = 'id, runId, name, label, file, status, exitCode, error, config, startedAt, finishedAt'

interface Ctx {
  req: IncomingMessage
  res: ServerResponse
  url: URL
  params: string[]
  raw: Buffer
  body: Record<string, unknown>
  job: JobRow & { repo: string }
}

type Auth = 'none' | 'admin' | 'job' | 'hook'
type Route = [method: string, pattern: RegExp, auth: Auth, handler: (ctx: Ctx) => unknown]

function safeEqual(a: string, b: string): boolean {
  const hash = (s: string) => createHash('sha256').update(s).digest()
  return timingSafeEqual(hash(a), hash(b))
}

function bearer(req: IncomingMessage): string | null {
  const match = /^Bearer (.+)$/.exec(req.headers.authorization ?? '')
  return match ? match[1] : null
}

async function readBody(req: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > MAX_BODY) throw new HttpError(413, 'request body too large')
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}

const optString = (v: unknown, name: string): string | null => {
  if (v === undefined || v === null) return null
  if (typeof v !== 'string') throw new HttpError(400, `"${name}" must be a string`)
  return v
}
const optNumber = (v: unknown, name: string): number | null => {
  if (v === undefined || v === null) return null
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new HttpError(400, `"${name}" must be a number`)
  return v
}
const optInt = (v: unknown, name: string): number | null => {
  if (v === undefined || v === null) return null
  if (!Number.isInteger(v)) throw new HttpError(400, `"${name}" must be an integer`)
  return v as number
}

export function createApp(db: Db, scheduler: Scheduler, opts: { token?: string }) {
  const repo = (name: string) => {
    const row = db.get<RepoRow>('SELECT * FROM repos WHERE name = ?', name)
    if (!row) throw new HttpError(404, `unknown repo "${name}"`)
    return row
  }

  const jobView = (job: Omit<JobRow, 'token'>) => ({
    ...job,
    config: JSON.parse(job.config),
    steps: db.all(
      'SELECT label, command, exitCode, durationMs, startedAt FROM steps WHERE jobId = ? ORDER BY id',
      job.id,
    ),
  })

  const runView = (run: RunRow) => ({
    ...run,
    jobs: db.all<JobRow>(`SELECT ${JOB_COLUMNS} FROM jobs WHERE runId = ? ORDER BY id`, run.id).map(jobView),
    gauges: db.all('SELECT * FROM gauges WHERE runId = ? ORDER BY name', run.id),
    annotations: db.all('SELECT * FROM annotations WHERE runId = ? ORDER BY id', run.id),
  })

  const getRun = (id: string) => {
    const run = db.get<RunRow>('SELECT * FROM runs WHERE id = ?', Number(id))
    if (!run) throw new HttpError(404, `unknown run ${id}`)
    return run
  }

  const routes: Route[] = [
    ['GET', /^\/health$/, 'none', () => ({ ok: true })],

    [
      'GET',
      /^\/api\/repos$/,
      'admin',
      () =>
        db.all('SELECT name, url, createdAt, webhookSecret IS NOT NULL AS hasWebhookSecret FROM repos ORDER BY name'),
    ],
    [
      'POST',
      /^\/api\/repos$/,
      'admin',
      ({ body }) => {
        const { name, url } = body
        if (typeof name !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(name)) {
          throw new HttpError(400, '"name" must be letters, digits, dots, dashes or underscores')
        }
        if (typeof url !== 'string' || !url || url.startsWith('-'))
          throw new HttpError(400, '"url" must be a git URL or path')
        db.run(
          `INSERT INTO repos (name, url, webhookSecret, createdAt) VALUES (?, ?, ?, ?)
           ON CONFLICT (name) DO UPDATE SET url = excluded.url, webhookSecret = excluded.webhookSecret`,
          name,
          url,
          optString(body.webhookSecret, 'webhookSecret'),
          now(),
        )
        return { name, url }
      },
    ],
    [
      'DELETE',
      /^\/api\/repos\/([^/]+)$/,
      'admin',
      async ({ params }) => {
        const { name } = repo(params[0])
        db.run('DELETE FROM repos WHERE name = ?', name)
        db.run('DELETE FROM secrets WHERE repo = ?', name)
        db.run('DELETE FROM store WHERE repo = ?', name)
        await rm(scheduler.mirrorPath(name), { recursive: true, force: true })
        return { deleted: name }
      },
    ],

    [
      'GET',
      /^\/api\/repos\/([^/]+)\/secrets$/,
      'admin',
      ({ params }) =>
        db
          .all<{ key: string }>('SELECT key FROM secrets WHERE repo = ? ORDER BY key', repo(params[0]).name)
          .map((s) => s.key),
    ],
    [
      'PUT',
      /^\/api\/repos\/([^/]+)\/secrets\/([^/]+)$/,
      'admin',
      ({ params, body }) => {
        const [name, key] = [repo(params[0]).name, params[1]]
        if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key))
          throw new HttpError(400, 'secret names must be valid environment variable names')
        if (key.startsWith('PONTON_') || key === 'CI')
          throw new HttpError(400, 'names starting with PONTON_ are reserved')
        if (typeof body.value !== 'string') throw new HttpError(400, '"value" must be a string')
        db.run(
          'INSERT INTO secrets (repo, key, value) VALUES (?, ?, ?) ON CONFLICT (repo, key) DO UPDATE SET value = excluded.value',
          name,
          key,
          body.value,
        )
        return { key }
      },
    ],
    [
      'DELETE',
      /^\/api\/repos\/([^/]+)\/secrets\/([^/]+)$/,
      'admin',
      ({ params }) => {
        db.run('DELETE FROM secrets WHERE repo = ? AND key = ?', repo(params[0]).name, params[1])
        return { deleted: params[1] }
      },
    ],

    [
      'GET',
      /^\/api\/repos\/([^/]+)\/branches$/,
      'admin',
      ({ params }) =>
        db.all(
          `SELECT branch, id AS runId, sha, status, message, createdAt, finishedAt FROM runs
           WHERE id IN (SELECT MAX(id) FROM runs WHERE repo = ? GROUP BY branch) ORDER BY id DESC`,
          repo(params[0]).name,
        ),
    ],
    [
      'GET',
      /^\/api\/repos\/([^/]+)\/branches\/(.+)$/,
      'admin',
      ({ params }) => {
        const run = db.get<RunRow>(
          'SELECT * FROM runs WHERE repo = ? AND branch = ? ORDER BY id DESC LIMIT 1',
          repo(params[0]).name,
          params[1],
        )
        if (!run) throw new HttpError(404, `no runs for branch "${params[1]}"`)
        return runView(run)
      },
    ],
    [
      'POST',
      /^\/api\/repos\/([^/]+)\/runs$/,
      'admin',
      async ({ params, body }) =>
        runView(
          await scheduler.trigger(params[0], {
            branch: body.branch as string,
            sha: optString(body.sha, 'sha') ?? undefined,
            trigger: 'api',
          }),
        ),
    ],
    [
      'GET',
      /^\/api\/runs$/,
      'admin',
      ({ url }) => {
        const limit = Math.min(Math.max(Number(url.searchParams.get('limit')) || 30, 1), 500)
        return db.all(
          'SELECT * FROM runs WHERE (?1 IS NULL OR repo = ?1) AND (?2 IS NULL OR branch = ?2) ORDER BY id DESC LIMIT ?3',
          url.searchParams.get('repo'),
          url.searchParams.get('branch'),
          limit,
        )
      },
    ],
    ['GET', /^\/api\/runs\/(\d+)$/, 'admin', ({ params }) => runView(getRun(params[0]))],
    [
      'POST',
      /^\/api\/runs\/(\d+)\/cancel$/,
      'admin',
      ({ params }) => {
        const run = getRun(params[0])
        scheduler.cancelRun(run.id)
        return runView(getRun(params[0]))
      },
    ],

    [
      'GET',
      /^\/api\/jobs\/(\d+)$/,
      'admin',
      ({ params }) => {
        const job = db.get<JobRow>(`SELECT ${JOB_COLUMNS} FROM jobs WHERE id = ?`, Number(params[0]))
        if (!job) throw new HttpError(404, `unknown job ${params[0]}`)
        return jobView(job)
      },
    ],
    [
      'GET',
      /^\/api\/jobs\/(\d+)\/logs$/,
      'admin',
      ({ params, url, req, res }) => {
        const id = Number(params[0])
        const job = () => db.get<JobRow>('SELECT status, exitCode FROM jobs WHERE id = ?', id)
        if (!job()) throw new HttpError(404, `unknown job ${id}`)
        const after = Number(url.searchParams.get('after')) || 0
        const lines = db.all<LogLine>(
          'SELECT seq, ts, stream, text FROM logs WHERE jobId = ? AND seq > ? ORDER BY seq',
          id,
          after,
        )

        if (!url.searchParams.has('follow')) {
          if (url.searchParams.get('format') === 'json') return lines
          res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' })
          res.end(lines.map((l) => `${l.text}\n`).join(''))
          return
        }

        res.writeHead(200, {
          'content-type': 'text/event-stream',
          'cache-control': 'no-cache',
          connection: 'keep-alive',
        })
        const send = ({ seq, ts, stream, text }: LogLine) =>
          res.write(`id: ${seq}\ndata: ${JSON.stringify({ seq, ts, stream, text })}\n\n`)
        const end = () => {
          res.end(`event: end\ndata: ${JSON.stringify(job())}\n\n`)
          cleanup()
        }
        const cleanup = () => {
          scheduler.events.off(`log:${id}`, send)
          scheduler.events.off(`end:${id}`, end)
        }
        lines.forEach(send)
        const { status } = job()!
        if (status !== 'queued' && status !== 'running') return end()
        scheduler.events.on(`log:${id}`, send)
        scheduler.events.on(`end:${id}`, end)
        req.on('close', cleanup)
      },
    ],

    [
      'POST',
      /^\/hooks\/push\/([^/]+)$/,
      'hook',
      async ({ params, body }) => {
        let branch = body.branch
        if (typeof body.ref === 'string') {
          if (!body.ref.startsWith('refs/heads/')) return { ignored: 'not a branch' }
          branch = body.ref.slice('refs/heads/'.length)
        }
        const sha = optString(body.after ?? body.sha, 'sha') ?? undefined
        if (body.deleted === true || (sha && /^0+$/.test(sha))) return { ignored: 'branch deleted' }
        const run = await scheduler.trigger(params[0], {
          branch: branch as string,
          sha,
          trigger: 'push',
        })
        return { runId: run.id, status: run.status }
      },
    ],

    [
      'POST',
      /^\/job\/annotations$/,
      'job',
      ({ job, body }) => {
        const label = optString(body.label, 'label')
        const description = optString(body.description, 'description')
        const href = optString(body.href, 'href')
        const filename = optString(body.filename, 'filename')
        if (!label && !description && !href)
          throw new HttpError(400, 'an annotation needs a label, description or href')
        const kind = filename ? 'code' : href ? 'link' : 'attachment'
        const id = db.run(
          `INSERT INTO annotations (runId, jobId, kind, label, description, href, filename, line, endLine, color, icon, createdAt)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          job.runId,
          job.id,
          kind,
          label,
          description,
          href,
          filename,
          optInt(body.line, 'line'),
          optInt(body.endLine, 'endLine'),
          optString(body.color, 'color'),
          optString(body.icon, 'icon'),
          now(),
        )
        return { id, kind }
      },
    ],
    [
      'PUT',
      /^\/job\/gauges\/([^/]+)$/,
      'job',
      ({ job, params, body }) => {
        const type = (body.type ?? 'percent') as GaugeType
        if (!GaugeTypes.includes(type)) throw new HttpError(400, `"type" must be one of ${GaugeTypes.join(', ')}`)
        const value = optNumber(body.value, 'value')
        if (type === 'percent' && value !== null && !(value >= 0 && value <= 1)) {
          throw new HttpError(400, '"value" must be between 0 and 1 for a percent gauge')
        }
        const state = optString(body.state, 'state')
        if (state !== null && !GaugeStates.includes(state as GaugeState)) {
          throw new HttpError(400, `"state" must be one of ${GaugeStates.join(', ')}`)
        }
        if (type === 'status' && state === null) throw new HttpError(400, 'a status gauge needs a "state"')
        const display = (body.display ?? 'table') as GaugeDisplay
        if (!GaugeDisplays.includes(display)) {
          throw new HttpError(400, `"display" must be one of ${GaugeDisplays.join(', ')}`)
        }
        db.run(
          `INSERT INTO gauges (runId, name, jobId, type, value, unit, max, previous, state, display, label, description, href, color, icon, updatedAt)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT (runId, name) DO UPDATE SET jobId = excluded.jobId, type = excluded.type, value = excluded.value,
             unit = excluded.unit, max = excluded.max, previous = excluded.previous, state = excluded.state, display = excluded.display,
             label = excluded.label, description = excluded.description, href = excluded.href, color = excluded.color,
             icon = excluded.icon, updatedAt = excluded.updatedAt`,
          job.runId,
          params[0],
          job.id,
          type,
          value,
          optString(body.unit, 'unit'),
          optNumber(body.max, 'max'),
          optNumber(body.previous, 'previous'),
          state,
          display,
          optString(body.label, 'label'),
          optString(body.description, 'description'),
          optString(body.href, 'href'),
          optString(body.color, 'color'),
          optString(body.icon, 'icon'),
          now(),
        )
        return { name: params[0] }
      },
    ],
    [
      'POST',
      /^\/job\/steps$/,
      'job',
      ({ job, body }) => {
        if (typeof body.command !== 'string') throw new HttpError(400, '"command" must be a string')
        db.run(
          'INSERT INTO steps (jobId, label, command, exitCode, durationMs, startedAt) VALUES (?, ?, ?, ?, ?, ?)',
          job.id,
          optString(body.label, 'label'),
          body.command,
          optInt(body.exitCode, 'exitCode') ?? 0,
          optInt(body.durationMs, 'durationMs') ?? 0,
          optString(body.startedAt, 'startedAt') ?? now(),
        )
        return { ok: true }
      },
    ],
    [
      'GET',
      /^\/job\/store\/(.+)$/,
      'job',
      ({ job, params }) => {
        const row = db.get<{ value: string }>('SELECT value FROM store WHERE repo = ? AND key = ?', job.repo, params[0])
        return { value: row ? JSON.parse(row.value) : null }
      },
    ],
    [
      'PUT',
      /^\/job\/store\/(.+)$/,
      'job',
      ({ job, params, body }) => {
        if (body.value === undefined) throw new HttpError(400, '"value" is required')
        db.run(
          `INSERT INTO store (repo, key, value, updatedAt) VALUES (?, ?, ?, ?)
           ON CONFLICT (repo, key) DO UPDATE SET value = excluded.value, updatedAt = excluded.updatedAt`,
          job.repo,
          params[0],
          JSON.stringify(body.value),
          now(),
        )
        return { ok: true }
      },
    ],
    [
      'DELETE',
      /^\/job\/store\/(.+)$/,
      'job',
      ({ job, params }) => {
        db.run('DELETE FROM store WHERE repo = ? AND key = ?', job.repo, params[0])
        return { ok: true }
      },
    ],
  ]

  function authorize(auth: Auth, ctx: Ctx) {
    const token = bearer(ctx.req)
    const admin = () => {
      if (opts.token && !(token && safeEqual(token, opts.token))) throw new HttpError(401, 'missing or wrong token')
    }
    if (auth === 'admin') admin()
    if (auth === 'job') {
      const job = token
        ? db.get<Ctx['job']>(
            `SELECT jobs.*, runs.repo FROM jobs JOIN runs ON runs.id = jobs.runId WHERE jobs.token = ? AND jobs.status = 'running'`,
            token,
          )
        : undefined
      if (!job) throw new HttpError(401, 'not a running job')
      ctx.job = job
    }
    if (auth === 'hook') {
      const { webhookSecret } = db.get<RepoRow>('SELECT * FROM repos WHERE name = ?', ctx.params[0]) ?? {}
      if (!webhookSecret) return admin()
      const expected = createHmac('sha256', webhookSecret).update(ctx.raw).digest('hex')
      const given = String(
        ctx.req.headers['x-hub-signature-256'] ?? ctx.req.headers['x-gitea-signature'] ?? '',
      ).replace(/^sha256=/, '')
      if (!safeEqual(given, expected)) throw new HttpError(401, 'bad webhook signature')
    }
  }

  return async (req: IncomingMessage, res: ServerResponse) => {
    try {
      const url = new URL(req.url ?? '/', 'http://localhost')
      for (const [method, pattern, auth, handler] of routes) {
        const match = req.method === method && pattern.exec(url.pathname)
        if (!match) continue
        const raw = method === 'GET' ? Buffer.alloc(0) : await readBody(req)
        let body: Record<string, unknown> = {}
        if (raw.length) {
          try {
            body = JSON.parse(raw.toString('utf8'))
          } catch {
            throw new HttpError(400, 'body must be JSON')
          }
          if (typeof body !== 'object' || body === null) throw new HttpError(400, 'body must be a JSON object')
        }
        const ctx = {
          req,
          res,
          url,
          params: match.slice(1).map(decodeURIComponent),
          raw,
          body,
        } as Ctx
        authorize(auth, ctx)
        const result = await handler(ctx)
        if (!res.headersSent) {
          res.writeHead(200, { 'content-type': 'application/json' })
          res.end(JSON.stringify(result ?? null))
        }
        return
      }
      throw new HttpError(404, 'not found')
    } catch (err) {
      const status = err instanceof HttpError ? err.status : err instanceof URIError ? 400 : 500
      if (status === 500) console.error(err)
      if (res.headersSent) return void res.end()
      res.writeHead(status, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ error: (err as Error).message }))
    }
  }
}
