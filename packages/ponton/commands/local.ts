import { execFileSync, spawn } from 'node:child_process'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { JobContext } from '../../sdk/context.ts'
import { JOB_FILE, jobName, matchesBranch, resolveConfig, resolveInputs } from '../../server/config.ts'
import { fail, flags, inputFlags } from '../args.ts'

function git(...args: string[]): string {
  try {
    return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
  } catch {
    return ''
  }
}

function jobFiles(dir: string, names: string[]): string[] {
  if (!existsSync(dir)) return []
  const files = readdirSync(dir, { withFileTypes: true })
    .filter((f) => f.isFile() && JOB_FILE.test(f.name) && !/\.d\.m?ts$/.test(f.name))
    .map((f) => f.name)
    .sort()
  if (!names.length) return files

  const known = files.map((f) => jobName(f).name)
  const unknown = names.filter((name) => !known.includes(name))
  if (unknown.length) {
    fail(
      `no job named ${unknown.map((name) => `"${name}"`).join(', ')} in .ponton/ (found: ${known.join(', ') || 'none'})`,
    )
  }
  return files.filter((f) => names.includes(jobName(f).name))
}

export async function local(names: string[]) {
  const dir = resolve('.ponton')
  const read = (f: string) => (existsSync(join(dir, f)) ? readFileSync(join(dir, f), 'utf8') : null)
  const given = inputFlags()
  if (Object.keys(given).length && !names.length) fail('inputs need a job: name the job they are for')

  const actions = process.env.GITHUB_ACTIONS === 'true'
  const repo = process.env.GITHUB_REPOSITORY ?? 'local'
  const branch = {
    name:
      process.env.GITHUB_HEAD_REF || process.env.GITHUB_REF_NAME || git('rev-parse', '--abbrev-ref', 'HEAD') || 'local',
    sha: process.env.GITHUB_SHA || git('rev-parse', 'HEAD'),
  }
  const defaultBranch =
    process.env.PONTON_DEFAULT_BRANCH ||
    git('symbolic-ref', '--short', 'refs/remotes/origin/HEAD').replace(/^origin\//, '') ||
    'main'

  const jobs = jobFiles(dir, names)
    .map((file) => {
      const { name, label } = jobName(file)
      const config = resolveConfig(name, read)
      return { file, name, config, label: config.label ?? label }
    })
    .filter(({ config }) => names.length || (!config.manual && matchesBranch(config.branches, branch.name)))
    .map((job) => {
      try {
        return { ...job, inputs: resolveInputs(job.config, names.length ? given : {}) }
      } catch (err) {
        fail(`${job.name}: ${(err as Error).message}`)
      }
    })

  if (flags.matrix) {
    console.log(JSON.stringify(jobs.map(({ name, label }) => ({ job: name, label }))))
    return
  }
  if (!existsSync(dir)) fail('no .ponton/ directory here')
  if (!jobs.length) fail('no jobs to run in .ponton/ (manual jobs run only when named)')

  const ext = import.meta.url.endsWith('.ts') ? 'ts' : 'js'
  const entry = fileURLToPath(new URL(`../../runner/entry.${ext}`, import.meta.url))
  const { PONTON_API_URL, PONTON_JOB_TOKEN, ...inherited } = process.env

  let failed = 0
  for (const [index, { file, name, config, label, inputs }] of jobs.entries()) {
    console.log(`\n━━ ${label} ━━`)
    const context: JobContext = {
      id: index + 1,
      name,
      repo,
      run: { id: Number(process.env.GITHUB_RUN_ID) || 0 },
      branch,
      defaultBranch,
      inputs,
    }
    const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', entry, join(dir, file)], {
      stdio: 'inherit',
      env: {
        ...inherited,
        ...config.env,
        CI: 'true',
        PONTON_REPO: repo,
        PONTON_BRANCH: branch.name,
        PONTON_SHA: branch.sha,
        PONTON_JOB_NAME: name,
        PONTON_JOB_LABEL: label,
        ...Object.fromEntries(
          Object.entries(inputs).map(([key, value]) => [`PONTON_INPUT_${key.toUpperCase().replace(/-/g, '_')}`, value]),
        ),
        PONTON_CONTEXT: JSON.stringify(context),
      },
    })
    const code = await new Promise<number>((done) => child.on('close', (c) => done(c ?? 1)))
    console.log(code === 0 ? `✓ ${name} passed` : `✗ ${name} failed (exit code ${code})`)
    if (code !== 0) {
      failed++
      if (actions) console.log(`::error title=${label} failed::${name} exited with code ${code}`)
    }
  }
  if (failed) process.exit(1)
}
