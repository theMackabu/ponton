import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  parseCoverage,
  parseEslint,
  parseNodeTest,
  parseOxfmt,
  parsePrettier,
  parseTsc,
} from '../packages/recipes/index.ts'
import { describeGauge, formatGauge } from '../packages/sdk/format.ts'

test('gauges render their value by type', () => {
  assert.equal(describeGauge({ value: 0.873 }), '87.3%')
  assert.equal(describeGauge({ type: 'number', value: 1234, unit: 'warnings' }), '1,234 warnings')
  assert.equal(describeGauge({ type: 'bytes', value: 512 }), '512 B')
  assert.equal(describeGauge({ type: 'bytes', value: 1_530_000 }), '1.5 MB')
  assert.equal(describeGauge({ type: 'duration', value: 850 }), '850ms')
  assert.equal(describeGauge({ type: 'duration', value: 12_340 }), '12.3s')
  assert.equal(describeGauge({ type: 'duration', value: 125_000 }), '2m 05s')
  assert.equal(describeGauge({ type: 'status', state: 'fail' }), '❌ failed')
  assert.equal(describeGauge({ type: 'number' }), '')
})

test('gauges show the change from the previous value and a ratio against max', () => {
  assert.equal(describeGauge({ type: 'bytes', value: 120_000, previous: 100_000 }), '120 kB (+20 kB)')
  assert.equal(describeGauge({ type: 'duration', value: 900, previous: 1500 }), '900ms (-600ms)')
  assert.equal(describeGauge({ value: 0.5, previous: 0.5 }), '50%')
  assert.deepEqual(formatGauge({ type: 'bytes', value: 250_000, max: 500_000 }), {
    value: '250 kB / 500 kB',
    delta: '',
    ratio: 0.5,
  })
  assert.equal(formatGauge({ type: 'number', value: 30, max: 10 }).ratio, 1)
  assert.equal(formatGauge({ type: 'number', value: 30 }).ratio, null)
})

test('tsc output becomes one problem per error line', () => {
  const output = [
    "src/a.ts(3,7): error TS2322: Type 'string' is not assignable to type 'number'.",
    '  some continuation line',
    "\x1b[31msrc/dir/b.tsx(120,1): error TS1005: ';' expected.\x1b[0m",
    'Found 2 errors.',
  ].join('\n')
  assert.deepEqual(parseTsc(output), [
    { filename: 'src/a.ts', line: 3, code: 'TS2322', message: "Type 'string' is not assignable to type 'number'." },
    { filename: 'src/dir/b.tsx', line: 120, code: 'TS1005', message: "';' expected." },
  ])
})

test('eslint json becomes problems with repo-relative paths', () => {
  const json = JSON.stringify([
    {
      filePath: '/repo/src/a.js',
      messages: [
        { ruleId: 'no-unused-vars', severity: 2, message: "'x' is defined but never used.", line: 4, endLine: 4 },
        { ruleId: null, severity: 1, message: 'File ignored.' },
      ],
    },
    { filePath: '/repo/src/clean.js', messages: [] },
  ])
  assert.deepEqual(parseEslint(json, '/repo'), [
    {
      filename: 'src/a.js',
      line: 4,
      endLine: 4,
      rule: 'no-unused-vars',
      message: "'x' is defined but never used.",
      severity: 'error',
    },
    {
      filename: 'src/a.js',
      line: 1,
      endLine: undefined,
      rule: 'eslint',
      message: 'File ignored.',
      severity: 'warning',
    },
  ])
})

test('formatter output becomes the list of unformatted files', () => {
  const prettier = [
    'Checking formatting...',
    '[warn] src/a.ts',
    '[warn] docs/b.md',
    '[warn] Code style issues found in 2 files. Run Prettier with --write to fix.',
  ].join('\n')
  assert.deepEqual(parsePrettier(prettier), ['src/a.ts', 'docs/b.md'])

  const oxfmt = [
    'Checking formatting...',
    '',
    '\x1b[38;2;244;191;117;1msrc/zz.ts\x1b[0m (0ms)',
    '',
    'Format issues found in above 1 files.',
  ].join('\n')
  assert.deepEqual(parseOxfmt(oxfmt), ['src/zz.ts'])
})

test('node test summaries are counted in spec and tap form', () => {
  assert.deepEqual(parseNodeTest('ℹ tests 12\nℹ suites 0\nℹ pass 10\nℹ fail 1\nℹ skipped 1\n'), {
    total: 12,
    passed: 10,
    failed: 1,
    skipped: 1,
  })
  assert.deepEqual(parseNodeTest('# tests 3\n# pass 3\n# fail 0\n# skipped 0\n'), {
    total: 3,
    passed: 3,
    failed: 0,
    skipped: 0,
  })
})

test('the coverage summary line becomes line, branch and function fractions', () => {
  const output = [
    'ℹ start of coverage report',
    'ℹ file        | line % | branch % | funcs % | uncovered lines',
    'ℹ src/a.ts    |  50.00 |   100.00 |   50.00 | 3-9',
    'ℹ all files   |  97.77 |    87.50 |   93.33 |',
  ].join('\n')
  assert.deepEqual(parseCoverage(output), { lines: 0.9777, branches: 0.875, functions: 0.9333 })
  assert.equal(parseCoverage('ℹ tests 3'), null)
})
