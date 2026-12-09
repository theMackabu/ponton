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
