import assert from 'node:assert/strict'
import { test } from 'node:test'

import { describeGauge, formatGauge } from '../src/job/sdk/format.ts'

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
