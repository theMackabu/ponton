import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHmac } from 'node:crypto'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { after, before, test } from 'node:test'
import { startServer } from '../packages/server/index.ts'

const executor = process.env.PONTON_TEST_EXECUTOR === 'docker' ? 'docker' : 'host'
const root = realpathSync(mkdtempSync(join(executor === 'docker' ? process.env.HOME! : tmpdir(), '.ponton-e2e-')))
const repoDir = join(root, 'repo')
let server: Awaited<ReturnType<typeof startServer>>
let base: string

const FILES: Record<string, string> = {
  'README.md': 'hello\n',
  '.ponton/base.config.json': JSON.stringify({
    env: { GREETING: 'hello world' },
  }),
  '.ponton/checks.config.json': JSON.stringify({
    label: 'All the checks',
    size: 'small',
  }),
  '.ponton/util/shout.ts': `export const shout = (s: string): string => s.toUpperCase();\n`,
  '.ponton/checks.ts': `
    import { run, annotate, Gauge, store, type JobContext } from 'ponton';
    import { shout } from './util/shout.ts';

    const coverage = new Gauge('Coverage', { description: 'line coverage' });

    async function first({ branch, repo }: JobContext) {
      const { stdout } = await run('echo "$GREETING from $PONTON_BRANCH"', { label: 'Greet' });
      if (stdout.trim() !== 'hello world from ' + branch.name) throw new Error('unexpected output: ' + stdout);
      console.log(shout('nested import works for ' + repo));
      await run('echo "token is $API_KEY"');
      const result = await run('exit 7', { allowAnyCode: true });
      if (result.exitCode !== 7) throw new Error('expected 7');
    }

    async function second() {
      const count = ((await store.get<number>('count')) ?? 0) + 1;
      await store.set('count', count);
      console.log('run number ' + count);
      coverage.update({ value: 0.5 });
      coverage.update({ value: 0.87, label: '87%' });
      annotate({ label: 'Preview', href: 'https://example.com/preview' });
      annotate({ label: 'Heads up', description: 'something to read' });
      annotate({ label: 'Lint', description: 'unused variable', filename: 'README.md', line: 1 });
    }

    export default [first, second];
  `,
  '.ponton/broken.ts': `export default async () => 3;\n`,
  '.ponton/size.ts': `
    import { Gauge, Icons } from 'ponton'
    import { bundleSize } from 'ponton/recipes'

    await bundleSize({ path: 'README.md', limit: 1000 })
    new Gauge('Deploy', { type: 'status', display: 'inline', icon: Icons.Rocket }).update({ state: 'pass', color: 'green' })
  `,
  '.ponton/script.ts': `
    import { annotate, context, run, stop } from 'ponton';

    await run('echo "script on ' + context.branch.name + '"');
    annotate({ label: 'From a script' });
    if (context.name === 'script') stop(4);
    console.log('unreachable');
  `,
  '.ponton/alpine.config.json': JSON.stringify({ image: 'alpine:3.22' }),
  '.ponton/alpine.ts': `import { run } from 'ponton';\nexport default () => run('test -f /etc/alpine-release && echo on alpine || echo not alpine');\n`,
  '.ponton/custom.Dockerfile': `FROM debian:bookworm-slim\nENV BUILT_FROM=dockerfile\n`,
  '.ponton/custom.config.json': JSON.stringify({
    dockerfile: '.ponton/custom.Dockerfile',
  }),
  '.ponton/custom.ts': `export default () => console.log('built from ' + (process.env.BUILT_FROM ?? 'nothing'));\n`,
}

function git(...args: string[]) {
  return execFileSync('git', ['-C', repoDir, '-c', 'user.name=test', '-c', 'user.email=test@example.com', ...args], {
    encoding: 'utf8',
  }).trim()
}

async function api(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
  const res = await fetch(base + path, {
    method,
    headers: { 'content-type': 'application/json', ...headers },
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  })
  const text = await res.text()
  return {
    status: res.status,
    body: text && res.headers.get('content-type')?.includes('json') ? JSON.parse(text) : text,
  }
}

async function waitForRun(id: number) {
  for (;;) {
    const { body } = await api('GET', `/api/runs/${id}`)
    if (body.status !== 'queued' && body.status !== 'running') return body
    await new Promise((r) => setTimeout(r, 100))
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
  })
  base = `http://127.0.0.1:${server.port}`
  assert.equal((await api('POST', '/api/repos', { name: 'demo', url: repoDir })).status, 200)
  assert.equal(
    (
      await api('PUT', '/api/repos/demo/secrets/API_KEY', {
        value: 'hunter2-secret',
      })
    ).status,
    200,
  )
})

after(async () => {
  await server?.close()
  rmSync(root, { recursive: true, force: true })
})

test('a push runs every top-level job file and records what the jobs reported', async () => {
  const triggered = await api('POST', '/api/repos/demo/runs', {
    branch: 'main',
  })
  assert.equal(triggered.status, 200)
  const run = await waitForRun(triggered.body.id)

  assert.equal(run.sha, git('rev-parse', 'HEAD'))
  assert.equal(run.message, 'first commit')
  assert.deepEqual(
    run.jobs.map((j: any) => [j.name, j.label, j.status, j.exitCode]),
    [
      ['alpine', 'Alpine', 'passed', 0],
      ['broken', 'Broken', 'failed', 3],
      ['checks', 'All the checks', 'passed', 0],
      ['custom', 'Custom', 'passed', 0],
      ['script', 'Script', 'failed', 4],
      ['size', 'Size', 'passed', 0],
    ],
  )
  assert.equal(run.status, 'failed')

  const checks = run.jobs.find((j: any) => j.name === 'checks')
  assert.equal(checks.config.memoryMb, 4096)
  assert.deepEqual(
    checks.steps.map((s: any) => [s.label, s.exitCode]),
    [
      ['Greet', 0],
      [null, 0],
      [null, 7],
    ],
  )

  assert.deepEqual(
    run.gauges.map((g: any) => [g.name, g.type, g.value, g.max, g.previous, g.state, g.icon, g.color]),
    [
      ['Bundle size', 'bytes', 6, 1000, null, null, 'scale', 'green'],
      ['Coverage', 'percent', 0.87, null, null, null, null, null],
      ['Deploy', 'status', null, null, null, 'pass', 'rocket', 'green'],
    ],
  )
  assert.deepEqual(
    run.gauges.map((g: any) => g.display),
    ['table', 'table', 'inline'],
  )
  const coverage = run.gauges.find((g: any) => g.name === 'Coverage')
  assert.deepEqual([coverage.label, coverage.description], ['87%', 'line coverage'])
  assert.deepEqual(run.annotations.map((a: any) => [a.kind, a.label, a.filename, a.line, a.href]).sort(), [
    ['attachment', 'From a script', null, null, null],
    ['attachment', 'Heads up', null, null, null],
    ['code', 'Lint', 'README.md', 1, null],
    ['link', 'Preview', null, null, 'https://example.com/preview'],
  ])

  const log = (await api('GET', `/api/jobs/${checks.id}/logs`)).body as string
  assert.match(log, /hello world from main/)
  assert.match(log, /NESTED IMPORT WORKS FOR DEMO/)
  assert.match(log, /run number 1/)
  assert.match(log, /token is \*\*\*/)
  assert.doesNotMatch(log, /hunter2/)

  const alpine = run.jobs.find((j: any) => j.name === 'alpine')
  const alpineLog = (await api('GET', `/api/jobs/${alpine.id}/logs`)).body as string
  assert.match(alpineLog, executor === 'docker' ? /^on alpine$/m : /^not alpine$/m)

  const script = run.jobs.find((j: any) => j.name === 'script')
  const scriptLog = (await api('GET', `/api/jobs/${script.id}/logs`)).body as string
  assert.match(scriptLog, /^script on main$/m)
  assert.doesNotMatch(scriptLog, /unreachable/)

  const custom = run.jobs.find((j: any) => j.name === 'custom')
  const customLog = (await api('GET', `/api/jobs/${custom.id}/logs`)).body as string
  assert.match(customLog, executor === 'docker' ? /built from dockerfile/ : /built from nothing/)

  const latest = await api('GET', '/api/repos/demo/branches/main')
  assert.equal(latest.body.id, run.id)
})

test('the store persists between runs, and a signed webhook triggers one', async () => {
  await api('POST', '/api/repos', {
    name: 'demo',
    url: repoDir,
    webhookSecret: 'shh',
  })
  const payload = JSON.stringify({
    ref: 'refs/heads/main',
    after: git('rev-parse', 'HEAD'),
  })

  const unsigned = await api('POST', '/hooks/push/demo', payload)
  assert.equal(unsigned.status, 401)

  const signature = `sha256=${createHmac('sha256', 'shh').update(payload).digest('hex')}`
  const hook = await api('POST', '/hooks/push/demo', payload, {
    'x-hub-signature-256': signature,
  })
  assert.equal(hook.status, 200)

  const run = await waitForRun(hook.body.runId)
  assert.equal(run.trigger, 'push')
  const checks = run.jobs.find((j: any) => j.name === 'checks')
  assert.match((await api('GET', `/api/jobs/${checks.id}/logs`)).body, /run number 2/)
  assert.equal(run.gauges.find((g: any) => g.name === 'Bundle size').previous, 6)
})

test('a new push to a branch cancels the run it replaces, and follow streams logs to the end', async () => {
  git('checkout', '--quiet', '-b', 'slow')
  writeFileSync(
    join(repoDir, '.ponton/checks.ts'),
    `import { run } from 'ponton';\nexport default async () => { console.log('started'); await run('sleep 60'); };\n`,
  )
  git('rm', '--quiet', '.ponton/broken.ts', '.ponton/script.ts')
  git('commit', '--quiet', '-am', 'slow job')

  const first = (await api('POST', '/api/repos/demo/runs', { branch: 'slow' })).body
  const jobId = first.jobs.find((j: any) => j.name === 'checks').id

  const stream = await fetch(`${base}/api/jobs/${jobId}/logs?follow`)
  const reader = stream.body!.pipeThrough(new TextDecoderStream()).getReader()
  let seen = ''
  while (!seen.includes('sleep 60')) {
    const { value, done } = await reader.read()
    assert.ok(!done, `job ended before it started sleeping:\n${seen}`)
    seen += value
  }

  const second = (await api('POST', '/api/repos/demo/runs', { branch: 'slow' })).body
  for (;;) {
    const { value, done } = await reader.read()
    seen += value ?? ''
    if (done) break
  }
  assert.match(seen, /event: end\ndata: \{"status":"canceled"/)
  assert.equal((await waitForRun(first.id)).status, 'canceled')

  const canceled = (await api('POST', `/api/runs/${second.id}/cancel`)).body
  assert.equal((await waitForRun(canceled.id)).status, 'canceled')
})

test('a commit without .ponton/ jobs is skipped, and unknown branches are a 404', async () => {
  git('checkout', '--quiet', '-b', 'empty')
  git('rm', '--quiet', '-r', '.ponton')
  git('commit', '--quiet', '-m', 'no ponton')
  const run = (await api('POST', '/api/repos/demo/runs', { branch: 'empty' })).body
  assert.equal(run.status, 'skipped')
  assert.equal((await api('POST', '/api/repos/demo/runs', { branch: 'nope' })).status, 404)
})
