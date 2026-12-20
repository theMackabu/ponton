import assert from 'node:assert/strict'
import { test } from 'node:test'

import { matchesBranch, normalizeSize, resolveConfig, resolveInputs } from '../packages/server/config.ts'

const files = (map: Record<string, unknown>) => (file: string) => (file in map ? JSON.stringify(map[file]) : null)

test('custom sizes snap to valid cores and clamp memory per core', () => {
  assert.deepEqual(normalizeSize({ cores: 3, memory_mb: 100 }), { cores: 2, memoryMb: 4096 })
  assert.deepEqual(normalizeSize({ cores: 2, memory_mb: 999999 }), { cores: 2, memoryMb: 16384 })
  assert.deepEqual(normalizeSize({ cores: 64, memory_mb: 40000 }), { cores: 16, memoryMb: 40000 })
  assert.throws(() => normalizeSize('huge'), /unknown size/)
})

test('a job without config gets the defaults', () => {
  assert.deepEqual(resolveConfig('x', files({})), {
    label: undefined,
    manual: false,
    branches: undefined,
    inputs: {},
    image: undefined,
    dockerfile: undefined,
    cores: 1,
    memoryMb: 2048,
    env: {},
    timeout: 60,
  })
})

test('config.json holds defaults, presets and per-job settings in one file', () => {
  const read = files({
    'config.json': {
      defaults: { env: { A: 'default', B: 'default' }, timeout: 10 },
      presets: { big: { size: 'large', env: { B: 'big' } } },
      jobs: {
        build: { extends: 'big', label: 'Build it' },
        deploy: { extends: 'build', label: 'Deploy it', env: { A: 'deploy' } },
      },
    },
  })
  const build = resolveConfig('build', read)
  assert.equal(build.label, 'Build it')
  assert.equal(build.cores, 4)
  assert.equal(build.timeout, 10)
  assert.deepEqual(build.env, { A: 'default', B: 'big' })

  const deploy = resolveConfig('deploy', read)
  assert.equal(deploy.label, 'Deploy it')
  assert.equal(deploy.cores, 4)
  assert.deepEqual(deploy.env, { A: 'deploy', B: 'big' })

  assert.equal(resolveConfig('unlisted', read).timeout, 10)
})

test('a job can keep its settings in its own file and still use defaults and presets', () => {
  const config = resolveConfig(
    'build',
    files({
      'config.json': { defaults: { timeout: 5 }, presets: { big: { size: 'large' } } },
      'build.config.json': { extends: 'big', label: 'From its own file' },
    }),
  )
  assert.equal(config.label, 'From its own file')
  assert.equal(config.timeout, 5)
  assert.equal(config.cores, 4)
})

test('a job can extend a preset that shares its name', () => {
  const presets = { lint: { size: 'large', timeout: 5 } }
  const fromFile = resolveConfig('lint', files({ 'config.json': { presets }, 'lint.config.json': { extends: 'lint' } }))
  assert.deepEqual([fromFile.cores, fromFile.timeout], [4, 5])

  const fromShared = resolveConfig('lint', files({ 'config.json': { presets, jobs: { lint: { extends: 'lint' } } } }))
  assert.deepEqual([fromShared.cores, fromShared.timeout], [4, 5])

  assert.throws(
    () =>
      resolveConfig(
        'lint',
        files({ 'config.json': { presets: { lint: { extends: 'lint' } } }, 'lint.config.json': { extends: 'lint' } }),
      ),
    /cycle: lint\.config\.json -> presets\.lint -> presets\.lint/,
  )
})

test('a job configured in both places is rejected', () => {
  const read = files({ 'config.json': { jobs: { build: { label: 'a' } } }, 'build.config.json': { label: 'b' } })
  assert.throws(() => resolveConfig('build', read), /configured in both config\.json and build\.config\.json/)
})

test('mistakes in config are rejected with a reason', () => {
  assert.throws(() => resolveConfig('a', files({ 'config.json': { label: 'top level' } })), /unknown key "label"/)
  assert.throws(
    () => resolveConfig('a', files({ 'config.json': { jobs: { a: { extends: 'nope' } } } })),
    /not a preset or job/,
  )
  assert.throws(
    () => resolveConfig('a', files({ 'config.json': { jobs: { a: { extends: 'b' }, b: { extends: 'a' } } } })),
    /cycle/,
  )
  assert.throws(
    () => resolveConfig('a', files({ 'config.json': { jobs: { a: 'large' } } })),
    /jobs\.a must be an object/,
  )
  assert.throws(() => resolveConfig('a', (f) => (f === 'a.config.json' ? '{nope' : null)), /a\.config\.json/)
  assert.throws(
    () => resolveConfig('a', files({ 'a.config.json': { dockerfile: '../Dockerfile' } })),
    /inside the repo/,
  )
})

test('branch patterns match whole names, with * inside a segment and ** across them', () => {
  assert.equal(matchesBranch(undefined, 'anything'), true)
  assert.equal(matchesBranch(['main'], 'main'), true)
  assert.equal(matchesBranch(['main'], 'main-2'), false)
  assert.equal(matchesBranch(['release/*'], 'release/1.2'), true)
  assert.equal(matchesBranch(['release/*'], 'release/1.2/hotfix'), false)
  assert.equal(matchesBranch(['release/**'], 'release/1.2/hotfix'), true)
  assert.equal(matchesBranch(['main', 'v*.x'], 'v2.x'), true)
  assert.equal(matchesBranch(['v1.x'], 'v1ax'), false)
  assert.equal(matchesBranch([], 'main'), false)
})

test('inputs take defaults, require what is required, and reject what is not declared', () => {
  const config = resolveConfig(
    'publish',
    files({
      'config.json': {
        jobs: {
          publish: {
            manual: true,
            branches: ['main'],
            inputs: { version: { required: true, description: 'what to publish' }, 'dry-run': { default: 'true' } },
          },
        },
      },
    }),
  )
  assert.equal(config.manual, true)
  assert.deepEqual(config.branches, ['main'])

  assert.deepEqual(resolveInputs(config, { version: '1.2.3' }), { version: '1.2.3', 'dry-run': 'true' })
  assert.deepEqual(resolveInputs(config, { version: '1.2.3', 'dry-run': 'false' }), {
    version: '1.2.3',
    'dry-run': 'false',
  })
  assert.throws(() => resolveInputs(config, {}), /missing required input "version"/)
  assert.throws(
    () => resolveInputs(config, { version: '1', verison: '2' }),
    /unknown input "verison" \(expected version, dry-run\)/,
  )
  assert.throws(() => resolveInputs(resolveConfig('plain', files({})), { x: '1' }), /this job takes none/)
})

test('malformed manual, branches and inputs settings are rejected', () => {
  const bad = (job: object) => () => resolveConfig('a', files({ 'config.json': { jobs: { a: job } } }))
  assert.throws(bad({ manual: 'yes' }), /"manual" must be true or false/)
  assert.throws(bad({ branches: 'main' }), /"branches" must be a list/)
  assert.throws(bad({ inputs: { 'bad name': {} } }), /invalid input name/)
  assert.throws(bad({ inputs: { version: 'required' } }), /inputs\.version must be an object/)
  assert.throws(bad({ inputs: { version: { default: 1 } } }), /inputs\.version\.default must be a string/)
})
