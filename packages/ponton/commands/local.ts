import { execFileSync, spawn } from 'node:child_process'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { JobContext } from '../../sdk/context.ts'
import { JOB_FILE, jobName, resolveConfig } from '../../server/config.ts'
import { fail, flags } from '../args.ts'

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
  const files = jobFiles(dir, names)
  const read = (f: string) => (existsSync(join(dir, f)) ? readFileSync(join(dir, f), 'utf8') : null)
  const describe = (file: string) => {
    const { name, label } = jobName(file)
    const config = resolveConfig(name, read)
    return { file, name, config, label: config.label ?? label }
  }

  if (flags.matrix) {
    console.log(JSON.stringify(files.map(describe).map(({ name, label }) => ({ job: name, label }))))
    return
  }
  if (!existsSync(dir)) fail('no .ponton/ directory here')
  if (!files.length) fail('no matching job files in .ponton/')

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
  const ext = import.meta.url.endsWith('.ts') ? 'ts' : 'js'
  const entry = fileURLToPath(new URL(`../../runner/entry.${ext}`, import.meta.url))
  const { PONTON_API_URL, PONTON_JOB_TOKEN, ...inherited } = process.env

  let failed = 0
  for (const [index, { file, name, config, label }] of files.map(describe).entries()) {
    console.log(`\n━━ ${label} ━━`)
    const context: JobContext = {
      id: index + 1,
      name,
      repo,
      run: { id: Number(process.env.GITHUB_RUN_ID) || 0 },
      branch,
      defaultBranch,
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
