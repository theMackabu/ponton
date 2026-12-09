#!/usr/bin/env node
import { execFileSync, spawn } from 'node:child_process'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { availableParallelism, homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { JOB_FILE, jobName, resolveConfig } from './server/config.ts'

const USAGE = `ponton — a small push-triggered CI server

Server
  ponton serve [--port 7878] [--host 127.0.0.1] [--data ~/.ponton]
           [--executor docker|host] [--concurrency N] [--image node:26]

Repos
  ponton repo add <name> <git-url-or-path> [--webhook-secret S]
  ponton repo ls
  ponton repo rm <name>
  ponton hook <name>                     print a post-receive hook for a bare repo
  ponton secret set <repo> <KEY> [value] value is read from stdin if omitted
  ponton secret ls <repo>
  ponton secret rm <repo> <KEY>

Runs
  ponton trigger <repo> [branch] [--sha S] [--wait]
  ponton runs [repo] [--branch B]
  ponton status <run-id>
  ponton branch <repo> <branch>          latest run on a branch
  ponton logs <job-id> [-f]
  ponton cancel <run-id>

Local
  ponton run [job...]                    run .ponton/ jobs here, without a server
  ponton run --list                      print the job names as JSON
  ponton run --matrix                    print [{ job, label }] as JSON

Environment: PONTON_URL (default http://127.0.0.1:7878), PONTON_TOKEN`

const { values: flags, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    port: { type: 'string' },
    host: { type: 'string' },
    data: { type: 'string' },
    executor: { type: 'string' },
    concurrency: { type: 'string' },
    image: { type: 'string' },
    'webhook-secret': { type: 'string' },
    sha: { type: 'string' },
    branch: { type: 'string' },
    wait: { type: 'boolean' },
    follow: { type: 'boolean', short: 'f' },
    list: { type: 'boolean' },
    matrix: { type: 'boolean' },
    help: { type: 'boolean', short: 'h' },
  },
})

const URL_BASE = (process.env.PONTON_URL ?? 'http://127.0.0.1:7878').replace(
  /\/$/,
  '',
)
const TOKEN = process.env.PONTON_TOKEN

function fail(message: string): never {
  console.error(message)
  process.exit(1)
}

function need(value: string | undefined, name: string): string {
  return value ?? fail(`missing <${name}>\n\n${USAGE}`)
}

async function request(
  method: string,
  path: string,
  body?: unknown,
): Promise<Response> {
  let res: Response
  try {
    res = await fetch(URL_BASE + path, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(TOKEN ? { authorization: `Bearer ${TOKEN}` } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch {
    fail(
      `cannot reach the server at ${URL_BASE} (is \`ponton serve\` running?)`,
    )
  }
  if (!res.ok) {
    const text = await res.text()
    let message = text
    try {
      message = JSON.parse(text).error
    } catch {}
    fail(`error: ${message}`)
  }
  return res
}

async function api<T = any>(
  method: string,
  path: string,
  body?: unknown,
): Promise<T> {
  return (await request(method, path, body)).json() as Promise<T>
}

const enc = encodeURIComponent

function table(rows: (string | number | null | undefined)[][]) {
  const widths: number[] = []
  for (const row of rows)
    row.forEach(
      (cell, i) =>
        (widths[i] = Math.max(widths[i] ?? 0, String(cell ?? '').length)),
    )
  for (const row of rows)
    console.log(
      row
        .map((cell, i) => String(cell ?? '').padEnd(widths[i]))
        .join('  ')
        .trimEnd(),
    )
}

function duration(from: string | null, to: string | null): string {
  if (!from) return ''
  const seconds = Math.round(
    (new Date(to ?? Date.now()).getTime() - new Date(from).getTime()) / 1000,
  )
  return seconds >= 60
    ? `${Math.floor(seconds / 60)}m${seconds % 60}s`
    : `${seconds}s`
}

function printRun(run: any) {
  console.log(
    `Run ${run.id}  ${run.status}  ${run.repo} ${run.branch} @ ${run.sha.slice(0, 10)}  ${run.message ?? ''}`,
  )
  if (run.jobs.length) {
    console.log('\nJobs')
    table(
      run.jobs.map((j: any) => [
        `  ${j.id}`,
        j.label,
        j.status,
        j.exitCode ? `exit ${j.exitCode}` : '',
        duration(j.startedAt, j.finishedAt),
        j.error ?? '',
      ]),
    )
  } else {
    console.log('\nNo job files in .ponton/ at this commit.')
  }
  if (run.gauges.length) {
    console.log('\nGauges')
    table(
      run.gauges.map((g: any) => [
        `  ${g.name}`,
        g.value === null ? '' : `${Math.round(g.value * 100)}%`,
        g.label ?? '',
        g.href ?? '',
      ]),
    )
  }
  if (run.annotations.length) {
    console.log('\nAnnotations')
    table(
      run.annotations.map((a: any) => [
        `  ${a.kind}`,
        a.filename
          ? `${a.filename}${a.line ? `:${a.line}` : ''}`
          : (a.href ?? ''),
        [a.label, a.description].filter(Boolean).join(' — '),
      ]),
    )
  }
}

const finished = (status: string) => status !== 'queued' && status !== 'running'

async function followLogs(jobId: string) {
  const res = await request('GET', `/api/jobs/${jobId}/logs?follow`)
  let buffer = ''
  for await (const chunk of res.body!.pipeThrough(new TextDecoderStream())) {
    buffer += chunk
    let index: number
    while ((index = buffer.indexOf('\n\n')) >= 0) {
      const event = buffer.slice(0, index)
      buffer = buffer.slice(index + 2)
      const data = /^data: (.*)$/m.exec(event)?.[1]
      if (!data) continue
      if (event.startsWith('event: end'))
        return JSON.parse(data) as { status: string; exitCode: number | null }
      console.log(JSON.parse(data).text)
    }
  }
}

async function serve() {
  const { startServer } = await import('./server/index.ts')
  const executor = flags.executor ?? process.env.PONTON_EXECUTOR ?? 'docker'
  if (executor !== 'docker' && executor !== 'host')
    fail('--executor must be docker or host')
  const host = flags.host ?? '127.0.0.1'
  const server = await startServer({
    port: Number(flags.port ?? process.env.PORT ?? 7878),
    host,
    dataDir: resolve(
      flags.data ?? process.env.PONTON_DATA ?? join(homedir(), '.ponton'),
    ),
    executor,
    concurrency: Number(flags.concurrency ?? availableParallelism()),
    defaultImage: flags.image ?? process.env.PONTON_IMAGE ?? 'node:26',
    token: TOKEN,
    jobApiUrl: process.env.PONTON_JOB_API_URL,
  }).catch((err) => fail(err.message))
  console.log(
    `ponton listening on http://${host}:${server.port} (jobs run ${server.executor === 'docker' ? 'in Docker' : 'on this host'})`,
  )
  if (!TOKEN)
    console.log(
      'PONTON_TOKEN is not set: the API is open to anything that can reach this address.',
    )
  let closing = false
  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.on(signal, async () => {
      if (closing) process.exit(1)
      closing = true
      console.log('\nStopping running jobs...')
      await server.close()
      process.exit(0)
    })
  }
}

async function repoCommand([action, name, url]: string[]) {
  if (action === 'add') {
    const location = existsSync(need(url, 'git-url-or-path'))
      ? resolve(url)
      : url
    await api('POST', '/api/repos', {
      name: need(name, 'name'),
      url: location,
      webhookSecret: flags['webhook-secret'],
    })
    console.log(`Added ${name} -> ${location}`)
  } else if (action === 'ls' || action === undefined) {
    const repos = await api<any[]>('GET', '/api/repos')
    table(
      repos.map((r) => [
        r.name,
        r.url,
        r.hasWebhookSecret ? '(webhook secret set)' : '',
      ]),
    )
  } else if (action === 'rm') {
    await api('DELETE', `/api/repos/${enc(need(name, 'name'))}`)
    console.log(`Removed ${name}`)
  } else fail(USAGE)
}

async function secretCommand([action, repo, key, value]: string[]) {
  const base = `/api/repos/${enc(need(repo, 'repo'))}/secrets`
  if (action === 'set') {
    const secret = value ?? readFileSync(0, 'utf8').replace(/\r?\n$/, '')
    await api('PUT', `${base}/${enc(need(key, 'KEY'))}`, { value: secret })
    console.log(`Set ${key}`)
  } else if (action === 'ls') {
    for (const k of await api<string[]>('GET', base)) console.log(k)
  } else if (action === 'rm') {
    await api('DELETE', `${base}/${enc(need(key, 'KEY'))}`)
    console.log(`Removed ${key}`)
  } else fail(USAGE)
}

async function trigger([repo, branch = 'main']: string[]) {
  let run = await api('POST', `/api/repos/${enc(need(repo, 'repo'))}/runs`, {
    branch,
    sha: flags.sha,
  })
  if (!flags.wait) {
    printRun(run)
    return
  }
  console.log(`Run ${run.id} started (${run.jobs.length} jobs)`)
  while (!finished(run.status)) {
    await new Promise((r) => setTimeout(r, 500))
    run = await api('GET', `/api/runs/${run.id}`)
  }
  printRun(run)
  if (run.status === 'failed' || run.status === 'canceled') process.exit(1)
}

async function runs([repo]: string[]) {
  const query = new URLSearchParams()
  if (repo) query.set('repo', repo)
  if (flags.branch) query.set('branch', flags.branch)
  const rows = await api<any[]>('GET', `/api/runs?${query}`)
  table(
    rows.map((r) => [
      r.id,
      r.status,
      r.repo,
      r.branch,
      r.sha.slice(0, 10),
      duration(r.startedAt, r.finishedAt),
      r.message,
    ]),
  )
}

async function logs([jobId]: string[]) {
  need(jobId, 'job-id')
  if (!flags.follow) {
    process.stdout.write(
      await (await request('GET', `/api/jobs/${jobId}/logs`)).text(),
    )
    return
  }
  const end = await followLogs(jobId)
  if (end && end.status !== 'passed') process.exit(1)
}

function hook([repo]: string[]) {
  const auth = TOKEN ? ` -H "authorization: Bearer $PONTON_TOKEN"` : ''
  console.log(`#!/bin/sh
while read old new ref; do
  case "$ref" in refs/heads/*)
    curl -fsS -X POST "${URL_BASE}/hooks/push/${need(repo, 'name')}"${auth} \\
      -H 'content-type: application/json' \\
      -d "{\\"ref\\":\\"$ref\\",\\"after\\":\\"$new\\"}" >/dev/null || echo "ponton: could not notify server" ;;
  esac
done`)
}

async function runLocal(names: string[]) {
  const dir = resolve('.ponton')
  if (!existsSync(dir)) {
    if (flags.list || flags.matrix) return console.log('[]')
    fail('no .ponton/ directory here')
  }
  const files = readdirSync(dir, { withFileTypes: true })
    .filter(
      (f) => f.isFile() && JOB_FILE.test(f.name) && !/\.d\.m?ts$/.test(f.name),
    )
    .map((f) => f.name)
    .filter((f) => !names.length || names.includes(jobName(f).name))
    .sort()
  const read = (f: string) =>
    existsSync(join(dir, f)) ? readFileSync(join(dir, f), 'utf8') : null
  if (flags.list) {
    console.log(JSON.stringify(files.map((f) => jobName(f).name)))
    return
  }
  if (flags.matrix) {
    const entries = files.map((f) => {
      const { name, label } = jobName(f)
      return { job: name, label: resolveConfig(name, read).label ?? label }
    })
    console.log(JSON.stringify(entries))
    return
  }
  if (!files.length) fail('no matching job files in .ponton/')

  const gitOut = (...args: string[]) => {
    try {
      return execFileSync('git', args, {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      }).trim()
    } catch {
      return ''
    }
  }
  const actions = process.env.GITHUB_ACTIONS === 'true'
  const branch = {
    name:
      process.env.GITHUB_HEAD_REF ||
      process.env.GITHUB_REF_NAME ||
      gitOut('rev-parse', '--abbrev-ref', 'HEAD') ||
      'local',
    sha: process.env.GITHUB_SHA || gitOut('rev-parse', 'HEAD'),
  }
  const repo = process.env.GITHUB_REPOSITORY ?? 'local'
  const entry = fileURLToPath(new URL('./job/entry.ts', import.meta.url))

  let failed = 0
  for (const [index, file] of files.entries()) {
    const { name, label } = jobName(file)
    const config = resolveConfig(name, read)
    const title = config.label ?? label
    console.log(`\n━━ ${title} ━━`)
    const context = {
      id: index + 1,
      name,
      repo,
      run: { id: Number(process.env.GITHUB_RUN_ID) || 0 },
      branch,
    }
    const { PONTON_API_URL, PONTON_JOB_TOKEN, ...env } = process.env
    const child = spawn(
      process.execPath,
      ['--disable-warning=ExperimentalWarning', entry, join(dir, file)],
      {
        stdio: 'inherit',
        env: {
          ...env,
          ...config.env,
          CI: 'true',
          PONTON_REPO: repo,
          PONTON_BRANCH: branch.name,
          PONTON_SHA: branch.sha,
          PONTON_JOB_NAME: name,
          PONTON_JOB_LABEL: title,
          PONTON_CONTEXT: JSON.stringify(context),
        },
      },
    )
    const code = await new Promise<number>((done) =>
      child.on('close', (c) => done(c ?? 1)),
    )
    console.log(
      code === 0 ? `✓ ${name} passed` : `✗ ${name} failed (exit code ${code})`,
    )
    if (code !== 0) {
      failed++
      if (actions)
        console.log(
          `::error title=${title} failed::${name} exited with code ${code}`,
        )
    }
  }
  if (failed) process.exit(1)
}

const [command, ...args] = positionals
if (flags.help || !command) {
  console.log(USAGE)
  process.exit(command || flags.help ? 0 : 1)
}

switch (command) {
  case 'serve':
    await serve()
    break
  case 'repo':
    await repoCommand(args)
    break
  case 'secret':
    await secretCommand(args)
    break
  case 'trigger':
    await trigger(args)
    break
  case 'runs':
    await runs(args)
    break
  case 'status':
    printRun(await api('GET', `/api/runs/${need(args[0], 'run-id')}`))
    break
  case 'branch':
    printRun(
      await api(
        'GET',
        `/api/repos/${enc(need(args[0], 'repo'))}/branches/${enc(need(args[1], 'branch'))}`,
      ),
    )
    break
  case 'logs':
    await logs(args)
    break
  case 'cancel':
    printRun(await api('POST', `/api/runs/${need(args[0], 'run-id')}/cancel`))
    break
  case 'hook':
    hook(args)
    break
  case 'run':
    await runLocal(args)
    break
  default:
    fail(`unknown command "${command}"\n\n${USAGE}`)
}
