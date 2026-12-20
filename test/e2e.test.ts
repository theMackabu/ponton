import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHmac } from 'node:crypto'
import { mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { after, before, test } from 'node:test'
import type { JobView, RunView } from '../packages/server/http/views.ts'
import { startServer } from '../packages/server/index.ts'

const executor = process.env.PONTON_TEST_EXECUTOR === 'docker' ? 'docker' : 'host'
const root = realpathSync(mkdtempSync(join(executor === 'docker' ? process.env.HOME! : tmpdir(), '.ponton-e2e-')))
const repoDir = join(root, 'repo')
let server: Awaited<ReturnType<typeof startServer>>
let base: string

const FILES: Record<string, string> = {
  'README.md': 'hello\n',
  '.ponton/config.json': JSON.stringify({
    defaults: { env: { GREETING: 'hello world' } },
    presets: { roomy: { size: 'small' } },
    jobs: {
      checks: { extends: 'roomy', label: 'All the checks' },
      alpine: { image: 'alpine:3.22' },
      mainonly: { branches: ['main'] },
      publish: {
        manual: true,
        inputs: { version: { required: true }, 'dry-run': { default: 'true' } },
      },
    },
  }),
  '.ponton/util/shout.ts': `export const shout = (s: string): string => s.toUpperCase()\n`,
  '.ponton/checks.ts': `
    import { run, annotate, context, Gauge, store } from 'ponton'
    import { shout } from './util/shout.ts'

    const coverage = new Gauge('Coverage', { description: 'line coverage' })

    const { stdout } = await run('echo "$GREETING from $PONTON_BRANCH"', { label: 'Greet' })
    if (stdout.trim() !== 'hello world from ' + context.branch.name) throw new Error('unexpected output: ' + stdout)
    console.log(shout('nested import works for ' + context.repo))
    console.log('default branch is ' + context.defaultBranch)
    await run('echo "token is $API_KEY"')
    const result = await run('exit 7', { allowAnyCode: true })
    if (result.exitCode !== 7) throw new Error('expected 7')

    const count = ((await store.get<number>('count')) ?? 0) + 1
    await store.set('count', count)
    console.log('run number ' + count)
    await new Gauge('Shared', { type: 'number' }).track({ value: 1 })
    coverage.update({ value: 0.5 })
    coverage.update({ value: 0.87, label: '87%' })
    annotate({ label: 'Preview', href: 'https://example.com/preview' })
    annotate({ label: 'Heads up', description: 'something to read' })
    annotate({ level: 'warning', label: 'Lint', description: 'unused variable', filename: 'README.md', line: 1 })
  `,
  '.ponton/mainonly.ts': `console.log('only on main')\n`,
  '.ponton/publish.ts': `
    import { context, inputs } from 'ponton'

    console.log('publishing ' + inputs.version + ' dry=' + inputs['dry-run'] + ' env=' + process.env.PONTON_INPUT_DRY_RUN)
    console.log('same object: ' + (context.inputs === inputs))
  `,
  '.ponton/broken.ts': `import { stop } from 'ponton'\nstop(3)\n`,
  '.ponton/legacy.ts': `export default async () => console.log('never runs')\n`,
  '.ponton/size.ts': `
    import { Gauge, Icons } from 'ponton'
    import { bundleSize } from 'ponton/recipes'

    await bundleSize({ path: 'README.md', limit: 1000 })
    await new Gauge('Shared', { type: 'number' }).track({ value: 100 })
    new Gauge('Deploy', { type: 'status', display: 'inline', icon: Icons.Rocket }).update({ state: 'pass', color: 'green' })
  `,
  '.ponton/script.ts': `
    import { annotate, context, run, stop } from 'ponton'

    await run('echo "script on ' + context.branch.name + '"')
    annotate({ label: 'From a script' })
    if (context.name === 'script') stop(4)
    console.log('unreachable')
  `,
  '.ponton/alpine.ts': `import { run } from 'ponton'\nawait run('mkdir -p out && echo made > out/file')\nawait run('test -f /etc/alpine-release && echo on alpine || echo not alpine')\n`,
  '.ponton/custom.Dockerfile': `FROM debian:bookworm-slim\nENV BUILT_FROM=dockerfile\n`,
  '.ponton/custom.config.json': JSON.stringify({ dockerfile: '.ponton/custom.Dockerfile' }),
  '.ponton/custom.ts': `console.log('built from ' + (process.env.BUILT_FROM ?? 'nothing'))\n`,
}

function git(...args: string[]) {
  return execFileSync('git', ['-C', repoDir, '-c', 'user.name=test', '-c', 'user.email=test@example.com', ...args], {
    encoding: 'utf8',
  }).trim()
}

async function api<T = unknown>(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
  const res = await fetch(base + path, {
    method,
    headers: { 'content-type': 'application/json', ...headers },
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  })
  const text = await res.text()
  const json = text && res.headers.get('content-type')?.includes('json')
  return { status: res.status, body: (json ? JSON.parse(text) : text) as T }
}

async function waitForRun(id: number): Promise<RunView> {
  for (;;) {
    const { body } = await api<RunView>('GET', `/api/runs/${id}`)
    if (body.status !== 'queued' && body.status !== 'running') return body
    await new Promise((done) => setTimeout(done, 100))
  }
}

async function trigger(branch: string): Promise<RunView> {
  const { status, body } = await api<RunView>('POST', '/api/repos/demo/runs', { branch })
  assert.equal(status, 200)
  return body
}

function job(run: RunView, name: string): JobView {
  const found = run.jobs.find((j) => j.name === name)
  assert.ok(found, `no job named ${name}`)
  return found
}

function gauge(run: RunView, name: string) {
  const found = run.gauges.find((g) => g.name === name)
  assert.ok(found, `no gauge named ${name}`)
  return found
}

async function logOf(run: RunView, name: string): Promise<string> {
  return (await api<string>('GET', `/api/jobs/${job(run, name).id}/logs`)).body
}

function query<T>(sql: string): T[] {
  const db = new DatabaseSync(join(root, 'data', 'ponton.db'))
  try {
    return db.prepare(sql).all() as T[]
  } finally {
    db.close()
  }
}

before(async () => {
  mkdirSync(repoDir)
  execFileSync('git', ['init', '--quiet', '-b', 'main', repoDir])
  for (const [path, content] of Object.entries(FILES)) {
    mkdirSync(dirname(join(repoDir, path)), { recursive: true })
    writeFileSync(join(repoDir, path), content)
  }
  git('add', '-A')
  git('commit', '--quiet', '-m', 'first commit')

  server = await startServer({
    port: 0,
    host: executor === 'docker' && process.platform === 'linux' ? '0.0.0.0' : '127.0.0.1',
    dataDir: join(root, 'data'),
    executor,
    concurrency: 4,
    defaultImage: 'node:26',
    retentionDays: 30,
  })
  base = `http://127.0.0.1:${server.port}`
  assert.equal((await api('POST', '/api/repos', { name: 'demo', url: repoDir })).status, 200)
  assert.equal((await api('PUT', '/api/repos/demo/secrets/API_KEY', { value: 'hunter2-secret' })).status, 200)
})

after(async () => {
  await server?.close()
  rmSync(root, { recursive: true, force: true })
})

test('a push runs every top-level job file and records what the jobs reported', async () => {
  const run = await waitForRun((await trigger('main')).id)

  assert.equal(run.sha, git('rev-parse', 'HEAD'))
  assert.equal(run.message, 'first commit')
  assert.deepEqual(
    run.jobs.map((j) => [j.name, j.label, j.status, j.exitCode]),
    [
      ['alpine', 'Alpine', 'passed', 0],
      ['broken', 'Broken', 'failed', 3],
      ['checks', 'All the checks', 'passed', 0],
      ['custom', 'Custom', 'passed', 0],
      ['legacy', 'Legacy', 'failed', 1],
      ['mainonly', 'Mainonly', 'passed', 0],
      ['script', 'Script', 'failed', 4],
      ['size', 'Size', 'passed', 0],
    ],
  )
  assert.equal(run.status, 'failed')

  const checks = job(run, 'checks')
  assert.equal(checks.config.memoryMb, 4096)
  assert.deepEqual(
    checks.steps.map((s) => [s.label, s.exitCode]),
    [
      ['Greet', 0],
      [null, 0],
      [null, 7],
    ],
  )

  assert.deepEqual(
    run.gauges.map((g) => [g.name, g.type, g.value, g.max, g.previous, g.state, g.display, g.icon, g.color]),
    [
      ['Bundle size', 'bytes', 6, 1000, null, null, 'table', 'scale', 'green'],
      ['Coverage', 'percent', 0.87, null, null, null, 'table', null, null],
      ['Deploy', 'status', null, null, null, 'pass', 'inline', 'rocket', 'green'],
      ['Shared', 'number', 1, null, null, null, 'table', null, null],
      ['Shared', 'number', 100, null, null, null, 'table', null, null],
    ],
  )
  const coverage = gauge(run, 'Coverage')
  assert.deepEqual([coverage.label, coverage.description], ['87%', 'line coverage'])

  assert.deepEqual(run.annotations.map((a) => [a.kind, a.level, a.label, a.filename, a.line, a.href]).sort(), [
    ['attachment', 'notice', 'From a script', null, null, null],
    ['attachment', 'notice', 'Heads up', null, null, null],
    ['code', 'warning', 'Lint', 'README.md', 1, null],
    ['link', 'notice', 'Preview', null, null, 'https://example.com/preview'],
  ])

  const log = await logOf(run, 'checks')
  assert.match(log, /hello world from main/)
  assert.match(log, /NESTED IMPORT WORKS FOR DEMO/)
  assert.match(log, /default branch is main/)
  assert.match(log, /run number 1/)
  assert.match(log, /token is \*\*\*/)
  assert.doesNotMatch(log, /hunter2/)

  assert.match(await logOf(run, 'legacy'), /move the default export's body to the top level/)
  assert.match(await logOf(run, 'alpine'), executor === 'docker' ? /^on alpine$/m : /^not alpine$/m)
  assert.match(await logOf(run, 'custom'), executor === 'docker' ? /built from dockerfile/ : /built from nothing/)

  const scriptLog = await logOf(run, 'script')
  assert.match(scriptLog, /^script on main$/m)
  assert.doesNotMatch(scriptLog, /unreachable/)

  assert.equal((await api<RunView>('GET', '/api/repos/demo/branches/main')).body.id, run.id)
})

test('nothing readable or left over stays on disk after a run', () => {
  assert.deepEqual(readdirSync(join(root, 'data', 'work')), [])

  const [secret] = query<{ value: string }>("SELECT value FROM secrets WHERE key = 'API_KEY'")
  assert.match(secret.value, /^v1:/)
  assert.doesNotMatch(secret.value, /hunter2/)

  const tokens = query<{ token: string }>('SELECT token FROM jobs')
  assert.ok(tokens.length > 0)
  for (const { token } of tokens) assert.match(token, /^[0-9a-f]{64}$/)
})

test('the store persists between runs, and a signed webhook triggers one', async () => {
  await api('POST', '/api/repos', { name: 'demo', url: repoDir, webhookSecret: 'shh' })
  const payload = JSON.stringify({ ref: 'refs/heads/main', after: git('rev-parse', 'HEAD') })

  assert.equal((await api('POST', '/hooks/push/demo', payload)).status, 401)

  const signature = `sha256=${createHmac('sha256', 'shh').update(payload).digest('hex')}`
  const hook = await api<{ runId: number }>('POST', '/hooks/push/demo', payload, {
    'x-hub-signature-256': signature,
  })
  assert.equal(hook.status, 200)

  const run = await waitForRun(hook.body.runId)
  assert.equal(run.trigger, 'push')
  assert.match(await logOf(run, 'checks'), /run number 2/)
  assert.equal(gauge(run, 'Bundle size').previous, 6)
  assert.deepEqual(
    run.gauges.filter((g) => g.name === 'Shared').map((g) => [g.value, g.previous]),
    [
      [1, 1],
      [100, 100],
    ],
  )
})

test('a tracked gauge on a new branch compares against the default branch', async () => {
  git('checkout', '--quiet', '-b', 'feature')
  writeFileSync(join(repoDir, 'README.md'), 'hello there\n')
  git('commit', '--quiet', '-am', 'longer readme')
  git('checkout', '--quiet', 'main')

  const size = gauge(await waitForRun((await trigger('feature')).id), 'Bundle size')
  assert.deepEqual([size.value, size.previous], [12, 6])

  const again = await waitForRun((await trigger('feature')).id)
  assert.equal(gauge(again, 'Bundle size').previous, 12)
})

test('manual jobs run only when named, and branch filters apply to pushes', async () => {
  const pushed = await waitForRun((await trigger('feature')).id)
  const names = pushed.jobs.map((j) => j.name)
  assert.ok(!names.includes('publish'))
  assert.ok(!names.includes('mainonly'))
  assert.ok(names.includes('checks'))

  const request = (body: object) => api<RunView & { error?: string }>('POST', '/api/repos/demo/runs', body)
  const missing = await request({ branch: 'feature', jobs: ['publish'] })
  assert.deepEqual([missing.status, missing.body.error], [400, 'publish: missing required input "version"'])
  const typo = await request({ branch: 'feature', jobs: ['publish'], inputs: { version: '1', verison: '2' } })
  assert.equal(typo.status, 400)
  assert.match(typo.body.error ?? '', /unknown input "verison"/)
  const nojob = await request({ branch: 'feature', jobs: ['publsh'] })
  assert.equal(nojob.status, 400)
  assert.match(nojob.body.error ?? '', /no job named "publsh"/)
  assert.equal((await request({ branch: 'feature', inputs: { version: '1' } })).status, 400)

  const started = await request({ branch: 'feature', jobs: ['publish', 'mainonly'], inputs: {} })
  assert.equal(started.status, 400)

  const named = await request({ branch: 'feature', jobs: ['publish'], inputs: { version: '1.2.3' } })
  assert.equal(named.status, 200)
  const run = await waitForRun(named.body.id)
  assert.equal(run.trigger, 'manual')
  assert.deepEqual(
    run.jobs.map((j) => [j.name, j.status, j.inputs]),
    [['publish', 'passed', { version: '1.2.3', 'dry-run': 'true' }]],
  )
  const log = await logOf(run, 'publish')
  assert.match(log, /publishing 1\.2\.3 dry=true env=true/)
  assert.match(log, /same object: true/)

  const filtered = await waitForRun((await request({ branch: 'feature', jobs: ['mainonly'] })).body.id)
  assert.deepEqual(
    filtered.jobs.map((j) => [j.name, j.status]),
    [['mainonly', 'passed']],
  )
})

test('a new push to a branch cancels the run it replaces, and follow streams logs to the end', async () => {
  git('checkout', '--quiet', '-b', 'slow')
  writeFileSync(
    join(repoDir, '.ponton/checks.ts'),
    `import { run } from 'ponton'\nconsole.log('started')\nawait run('sleep 60')\n`,
  )
  git('rm', '--quiet', '.ponton/broken.ts', '.ponton/script.ts', '.ponton/legacy.ts')
  git('commit', '--quiet', '-am', 'slow job')

  const first = await trigger('slow')
  const stream = await fetch(`${base}/api/jobs/${job(first, 'checks').id}/logs?follow`)
  const reader = stream.body!.pipeThrough(new TextDecoderStream()).getReader()
  let seen = ''
  while (!seen.includes('sleep 60')) {
    const { value, done } = await reader.read()
    assert.ok(!done, `job ended before it started sleeping:\n${seen}`)
    seen += value
  }

  const manual = await api<RunView>('POST', '/api/repos/demo/runs', {
    branch: 'slow',
    jobs: ['publish'],
    inputs: { version: '9.9.9' },
  })
  assert.equal((await waitForRun(manual.body.id)).status, 'passed')
  assert.equal((await api<RunView>('GET', `/api/runs/${first.id}`)).body.status, 'running')

  const second = await trigger('slow')
  for (;;) {
    const { value, done } = await reader.read()
    seen += value ?? ''
    if (done) break
  }
  assert.match(seen, /event: end\ndata: \{"status":"canceled"/)
  assert.equal((await waitForRun(first.id)).status, 'canceled')

  await api('POST', `/api/runs/${second.id}/cancel`)
  assert.equal((await waitForRun(second.id)).status, 'canceled')
})

test(
  'a second server with its own data directory leaves running jobs alone',
  { skip: executor !== 'docker' },
  async () => {
    const run = await trigger('slow')
    const checks = job(run, 'checks')
    for (;;) {
      if ((await api<string>('GET', `/api/jobs/${checks.id}/logs`)).body.includes('sleep 60')) break
      await new Promise((done) => setTimeout(done, 100))
    }
    const containers = () =>
      execFileSync('docker', ['ps', '--format', '{{.Names}}', '--filter', 'name=^ponton-'], { encoding: 'utf8' })
        .split('\n')
        .filter((name) => name.endsWith(`-job-${checks.id}`))
    const [mine] = containers()
    assert.match(mine, /^ponton-[0-9a-f]{8}-job-\d+$/)

    const other = await startServer({
      port: 0,
      host: '127.0.0.1',
      dataDir: join(root, 'other-data'),
      executor: 'docker',
      concurrency: 1,
      defaultImage: 'node:26',
      retentionDays: 30,
    })
    try {
      assert.deepEqual(containers(), [mine])
      assert.equal((await api<JobView>('GET', `/api/jobs/${checks.id}`)).body.status, 'running')
    } finally {
      await other.close()
    }

    await api('POST', `/api/runs/${run.id}/cancel`)
    assert.equal((await waitForRun(run.id)).status, 'canceled')
  },
)

test('a commit without .ponton/ jobs is skipped, and unknown branches are a 404', async () => {
  git('checkout', '--quiet', '-b', 'empty')
  git('rm', '--quiet', '-r', '.ponton')
  git('commit', '--quiet', '-m', 'no ponton')
  assert.equal((await trigger('empty')).status, 'skipped')
  assert.equal((await api('POST', '/api/repos/demo/runs', { branch: 'nope' })).status, 404)
})

test('a secret that cannot be decrypted fails the job instead of leaving it running', async () => {
  const db = new DatabaseSync(join(root, 'data', 'ponton.db'))
  db.prepare("INSERT INTO secrets (repo, key, value) VALUES ('demo', 'BROKEN', 'v1:AAAA')").run()
  db.close()

  try {
    const run = await waitForRun((await trigger('feature')).id)
    assert.equal(run.status, 'failed')
    for (const j of run.jobs) {
      assert.deepEqual([j.name, j.status], [j.name, 'failed'])
      assert.match(j.error ?? '', /could not be decrypted/)
    }
    const stream = await fetch(`${base}/api/jobs/${run.jobs[0].id}/logs?follow`)
    assert.match(await stream.text(), /event: end\ndata: \{"status":"failed"/)
  } finally {
    const cleanup = new DatabaseSync(join(root, 'data', 'ponton.db'))
    cleanup.prepare("DELETE FROM secrets WHERE key = 'BROKEN'").run()
    cleanup.close()
  }
})

test('a second server on the same data directory refuses to start and touches nothing', async () => {
  const marker = join(root, 'data', 'work', 'in-use')
  mkdirSync(marker, { recursive: true })
  await assert.rejects(
    startServer({
      port: 0,
      host: '127.0.0.1',
      dataDir: join(root, 'data'),
      executor: 'host',
      concurrency: 1,
      defaultImage: 'node:26',
      retentionDays: 30,
    }),
    /another ponton server \(pid \d+\) is already using/,
  )
  assert.deepEqual(readdirSync(join(root, 'data', 'work')), ['in-use'])
  rmSync(marker, { recursive: true })
})

test('pruning removes runs older than the retention period and keeps recent ones', async () => {
  const runs = (await api<RunView[]>('GET', '/api/runs?limit=500')).body
  const oldest = (await api<RunView>('GET', `/api/runs/${runs.at(-1)!.id}`)).body
  const newest = runs[0]
  const jobIds = oldest.jobs.map((j) => j.id).join(', ')
  const count = (table: string, where: string) =>
    query<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table} WHERE ${where}`)[0].n

  assert.ok(count('logs', `jobId IN (${jobIds})`) > 0)
  assert.ok(count('steps', `jobId IN (${jobIds})`) > 0)
  assert.ok(count('gauges', `runId = ${oldest.id}`) > 0)
  assert.ok(count('annotations', `runId = ${oldest.id}`) > 0)

  const db = new DatabaseSync(join(root, 'data', 'ponton.db'))
  db.prepare("UPDATE runs SET finishedAt = '2020-01-01T00:00:00.000Z' WHERE id = ?").run(oldest.id)
  db.close()
  await server.prune(7)

  assert.equal((await api('GET', `/api/runs/${oldest.id}`)).status, 404)
  assert.equal((await api('GET', `/api/runs/${newest.id}`)).status, 200)
  assert.equal(count('jobs', `id IN (${jobIds})`), 0)
  assert.equal(count('logs', `jobId IN (${jobIds})`), 0)
  assert.equal(count('steps', `jobId IN (${jobIds})`), 0)
  assert.equal(count('gauges', `runId = ${oldest.id}`), 0)
  assert.equal(count('annotations', `runId = ${oldest.id}`), 0)
  assert.ok(count('logs', '1 = 1') > 0)
})

test('an unused image is forgotten only once Docker confirms it is gone', async () => {
  const db = new DatabaseSync(join(root, 'data', 'ponton.db'))
  db.prepare(
    "INSERT INTO images (tag, lastUsedAt) VALUES ('ponton-job:0000000000000000', '2020-01-01T00:00:00.000Z')",
  ).run()
  db.close()
  await server.prune(7)

  const left = query<{ n: number }>("SELECT COUNT(*) AS n FROM images WHERE tag = 'ponton-job:0000000000000000'")[0].n
  assert.equal(left, executor === 'docker' ? 0 : 1)
})
