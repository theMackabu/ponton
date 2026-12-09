import { Gauge, run, store } from 'ponton'

const tests = new Gauge('Tests', {
  description: 'unit and end-to-end on the host executor',
})

const started = Date.now()

const { exitCode, stdout } = await run('node --test --test-reporter=spec test/*.test.ts', {
  label: 'Test',
  allowAnyCode: true,
})

const seconds = (Date.now() - started) / 1000
const count = (name: string) => Number(new RegExp(`^ℹ ${name} (\\d+)$`, 'm').exec(stdout)?.[1] ?? 0)

const passed = count('pass')
const total = count('tests')

const previous = await store.get<number>('test-seconds')
await store.set('test-seconds', seconds)

const signed = new Intl.NumberFormat('en', {
  signDisplay: 'exceptZero',
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
})

const label = [`${passed}/${total} in ${seconds.toFixed(1)}s`]
if (previous !== null) label.push(`${signed.format(seconds - previous)}s`)

tests.update({
  value: total ? passed / total : 0,
  label: label.join(', '),
  color: passed === total ? 'green' : 'red',
})

if (exitCode !== 0) throw new Error(`${total - passed} of ${total} tests failed`)
