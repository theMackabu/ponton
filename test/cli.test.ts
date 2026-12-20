import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const cli = fileURLToPath(new URL('../packages/ponton/cli.ts', import.meta.url))

test('ponton run refuses a job name that does not exist before running anything', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ponton-cli-'))
  try {
    mkdirSync(join(dir, '.ponton'))
    writeFileSync(join(dir, '.ponton', 'test.ts'), `console.log('ran test')\n`)
    writeFileSync(join(dir, '.ponton', 'typecheck.ts'), `console.log('ran typecheck')\n`)
    const run = (...names: string[]) =>
      spawnSync(process.execPath, [cli, 'run', ...names], {
        cwd: dir,
        encoding: 'utf8',
        env: { ...process.env, GITHUB_ACTIONS: '', PONTON_LOCAL_STORE: join(dir, 'store.json') },
      })

    const typo = run('test', 'typechek')
    assert.equal(typo.status, 1)
    assert.match(typo.stderr, /no job named "typechek" in \.ponton\/ \(found: test, typecheck\)/)
    assert.doesNotMatch(typo.stdout, /ran test/)

    const ok = run('test')
    assert.equal(ok.status, 0)
    assert.match(ok.stdout, /ran test/)
    assert.doesNotMatch(ok.stdout, /ran typecheck/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('ponton run leaves out manual jobs and jobs for other branches unless named, and passes inputs', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ponton-cli-'))
  try {
    mkdirSync(join(dir, '.ponton'))
    writeFileSync(join(dir, '.ponton', 'test.ts'), `console.log('ran test')\n`)
    writeFileSync(join(dir, '.ponton', 'elsewhere.ts'), `console.log('ran elsewhere')\n`)
    writeFileSync(
      join(dir, '.ponton', 'publish.ts'),
      `import { inputs } from 'ponton'\nconsole.log('publishing ' + inputs.version + ' dry=' + inputs['dry-run'])\n`,
    )
    writeFileSync(
      join(dir, '.ponton', 'config.json'),
      JSON.stringify({
        jobs: {
          elsewhere: { branches: ['some-other-branch'] },
          publish: { manual: true, inputs: { version: { required: true }, 'dry-run': { default: 'true' } } },
        },
      }),
    )
    const run = (...args: string[]) =>
      spawnSync(process.execPath, [cli, 'run', ...args], {
        cwd: dir,
        encoding: 'utf8',
        env: { ...process.env, GITHUB_ACTIONS: '', PONTON_INPUTS: '', PONTON_LOCAL_STORE: join(dir, 'store.json') },
      })

    const all = run()
    assert.equal(all.status, 0)
    assert.match(all.stdout, /ran test/)
    assert.doesNotMatch(all.stdout, /publishing|ran elsewhere/)
    assert.deepEqual(JSON.parse(run('--matrix').stdout), [{ job: 'test', label: 'Test' }])

    const missing = run('publish')
    assert.equal(missing.status, 1)
    assert.match(missing.stderr, /publish: missing required input "version"/)

    const named = run('publish', 'elsewhere', '--input', 'version=1.2.3')
    assert.equal(named.status, 1)
    assert.match(named.stderr, /elsewhere: unknown input "version"/)

    const published = run('publish', '--input', 'version=1.2.3', '--input', 'dry-run=false')
    assert.equal(published.status, 0)
    assert.match(published.stdout, /publishing 1\.2\.3 dry=false/)

    assert.match(run('elsewhere').stdout, /ran elsewhere/)
    assert.match(run('--input', 'version=1').stderr, /inputs need a job/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
