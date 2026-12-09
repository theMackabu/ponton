import { Gauge, Icons, run } from '../sdk/index.ts'
import { plain } from './pm.ts'

export interface TestCounts {
  total: number
  passed: number
  failed: number
  skipped: number
}

export function parseNodeTest(output: string): TestCounts {
  const count = (name: string) => Number(new RegExp(`^(?:ℹ|#) ${name} (\\d+)$`, 'm').exec(plain(output))?.[1] ?? 0)
  return { total: count('tests'), passed: count('pass'), failed: count('fail'), skipped: count('skipped') }
}

export interface NodeTestOptions {
  command?: string
  files?: string
  gauge?: string | false
  timeGauge?: string | false
}

export async function nodeTest(options: NodeTestOptions = {}): Promise<TestCounts> {
  const command = options.command ?? `node --test --test-reporter=spec ${options.files ?? ''}`.trim()
  const { exitCode, stdout, durationMs } = await run(command, { label: 'Test', allowAnyCode: true })

  const counts = parseNodeTest(stdout)
  const ran = counts.total - counts.skipped
  if (options.gauge !== false) {
    new Gauge(options.gauge ?? 'Tests', { type: 'percent', icon: Icons.Flask }).update({
      value: ran ? counts.passed / ran : 0,
      label: `${counts.passed}/${ran} passed`,
      color: exitCode === 0 ? 'green' : 'red',
    })
  }
  if (options.timeGauge !== false) {
    await new Gauge(options.timeGauge ?? 'Test time', { type: 'duration', icon: Icons.Clock }).track({
      value: durationMs,
    })
  }
  if (exitCode !== 0) throw new Error(`${counts.failed || 'Some'} of ${ran} tests failed`)
  return counts
}
