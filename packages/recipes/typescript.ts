import { annotate, fail, Gauge, Icons, run } from '../sdk/index.ts'
import { exec, plain } from './pm.ts'

export interface TypeError {
  filename: string
  line: number
  code: string
  message: string
}

export function parseTsc(output: string): TypeError[] {
  return [...plain(output).matchAll(/^(.+?)\((\d+),\d+\): error (TS\d+): (.+)$/gm)].map(
    ([, filename, line, code, message]) => ({ filename, line: Number(line), code, message }),
  )
}

export interface TypescriptOptions {
  command?: string
  project?: string
  gauge?: string | false
}

export async function typescript(options: TypescriptOptions = {}): Promise<TypeError[]> {
  const project = options.project ? ` -p ${options.project}` : ''
  const command = options.command ?? exec(`tsc --noEmit --pretty false${project}`)
  const { exitCode, output } = await run(command, { label: 'Typecheck', allowAnyCode: true })

  const errors = parseTsc(output)
  for (const { filename, line, code, message } of errors) {
    annotate({ level: 'error', color: 'red', icon: Icons.Code, label: code, description: message, filename, line })
  }
  if (options.gauge !== false) {
    new Gauge(options.gauge ?? 'Type errors', { type: 'number', icon: Icons.Code }).update({
      value: errors.length,
      color: errors.length ? 'red' : 'green',
    })
  }
  if (exitCode !== 0) fail(`${errors.length || 'Some'} type errors`)
  return errors
}
