import assert from 'node:assert/strict'
import { test } from 'node:test'
import { normalizeSize, resolveConfig } from '../src/server/config.ts'

const files = (map: Record<string, unknown>) => (file: string) =>
  file in map ? JSON.stringify(map[file]) : null

test('custom sizes snap to valid cores and clamp memory per core', () => {
  assert.deepEqual(normalizeSize({ cores: 3, memory_mb: 100 }), {
    cores: 2,
    memoryMb: 4096,
  })
  assert.deepEqual(normalizeSize({ cores: 2, memory_mb: 999999 }), {
    cores: 2,
    memoryMb: 16384,
  })
  assert.deepEqual(normalizeSize({ cores: 64, memory_mb: 40000 }), {
    cores: 16,
    memoryMb: 40000,
  })
  assert.throws(() => normalizeSize('huge'), /unknown size/)
})

test('job config merges over base and the extends chain, env key by key', () => {
  const config = resolveConfig(
    'build',
    files({
      'base.config.json': {
        env: { A: 'base', B: 'base' },
        image: 'base-image',
      },
      'big.config.json': { size: 'large', env: { B: 'big', C: 'big' } },
      'build.config.json': {
        extends: 'big.config.json',
        env: { C: 'build' },
        label: 'Build it',
      },
    }),
  )
  assert.equal(config.label, 'Build it')
  assert.equal(config.image, 'base-image')
  assert.equal(config.cores, 4)
  assert.deepEqual(config.env, { A: 'base', B: 'big', C: 'build' })
})

test('a job without config gets the defaults', () => {
  assert.deepEqual(resolveConfig('x', files({})), {
    label: undefined,
    image: undefined,
    dockerfile: undefined,
    cores: 1,
    memoryMb: 2048,
    env: {},
    timeout: 60,
  })
})

test('broken configs are rejected with a reason', () => {
  assert.throws(
    () =>
      resolveConfig(
        'a',
        files({ 'a.config.json': { extends: 'a.config.json' } }),
      ),
    /cycle/,
  )
  assert.throws(
    () =>
      resolveConfig(
        'a',
        files({ 'a.config.json': { extends: 'missing.json' } }),
      ),
    /does not exist/,
  )
  assert.throws(
    () =>
      resolveConfig('a', files({ 'a.config.json': { extends: '../x.json' } })),
    /directly in \.ponton/,
  )
  assert.throws(
    () => resolveConfig('a', (f) => (f === 'a.config.json' ? '{nope' : null)),
    /a\.config\.json/,
  )
  assert.throws(
    () =>
      resolveConfig(
        'a',
        files({ 'a.config.json': { dockerfile: '../Dockerfile' } }),
      ),
    /inside the repo/,
  )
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

test('a per-job file overrides config.json, and either can extend the other', () => {
  const config = resolveConfig(
    'build',
    files({
      'config.json': {
        presets: { big: { size: 'large' } },
        jobs: { build: { label: 'From config.json', timeout: 5 } },
      },
      'build.config.json': { extends: 'big', label: 'From build.config.json' },
    }),
  )
  assert.equal(config.label, 'From build.config.json')
  assert.equal(config.timeout, 5)
  assert.equal(config.cores, 4)
})

test('mistakes in config.json are rejected with a reason', () => {
  assert.throws(
    () => resolveConfig('a', files({ 'config.json': { label: 'top level' } })),
    /unknown key "label"/,
  )
  assert.throws(
    () =>
      resolveConfig(
        'a',
        files({ 'config.json': { jobs: { a: { extends: 'nope' } } } }),
      ),
    /not a preset or job/,
  )
  assert.throws(
    () =>
      resolveConfig(
        'a',
        files({
          'config.json': { jobs: { a: { extends: 'b' }, b: { extends: 'a' } } },
        }),
      ),
    /cycle/,
  )
  assert.throws(
    () =>
      resolveConfig('a', files({ 'config.json': { jobs: { a: 'large' } } })),
    /jobs\.a must be an object/,
  )
})
