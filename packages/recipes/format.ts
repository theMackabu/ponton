import { annotate, fail, Gauge, Icons, run } from '../sdk/index.ts'
import { exec, plain } from './pm.ts'

export function parsePrettier(output: string): string[] {
  return [...plain(output).matchAll(/^\[warn\] (.+)$/gm)]
    .map(([, file]) => file)
    .filter((file) => !/^Code style issues|^Forgot to run Prettier/i.test(file))
}

export function parseOxfmt(output: string): string[] {
  return [...plain(output).matchAll(/^(\S+) \(\d+ms\)$/gm)].map(([, file]) => file)
}

export interface FormatOptions {
  command?: string
  fix?: string
  gauge?: string | false
}

async function check(
  command: string,
  parse: (output: string) => string[],
  fix: string,
  gauge: string | false = 'Formatting',
): Promise<string[]> {
  const { exitCode, output } = await run(command, { label: 'Check formatting', allowAnyCode: true })
  const files = parse(output)
  for (const filename of files) {
    annotate({
      level: 'error',
      color: 'red',
      icon: Icons.Brush,
      label: 'Not formatted',
      description: `Run \`${fix}\` and commit the result.`,
      filename,
      line: 1,
    })
  }
  if (gauge !== false) {
    new Gauge(gauge, { type: 'status', icon: Icons.Brush }).update({
      state: exitCode === 0 ? 'pass' : 'fail',
      label: exitCode === 0 ? undefined : `${files.length || 'some'} files`,
      color: exitCode === 0 ? 'green' : 'red',
    })
  }
  if (exitCode !== 0) fail(`${files.length || 'Some'} files are not formatted`)
  return files
}

export function prettier(options: FormatOptions = {}): Promise<string[]> {
  return check(
    options.command ?? exec('prettier --check .'),
    parsePrettier,
    options.fix ?? 'prettier --write .',
    options.gauge,
  )
}

export function oxfmt(options: FormatOptions = {}): Promise<string[]> {
  return check(options.command ?? exec('oxfmt --check'), parseOxfmt, options.fix ?? 'oxfmt', options.gauge)
}
