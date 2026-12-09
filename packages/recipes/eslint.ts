import { relative } from 'node:path'
import { annotate, fail, Gauge, Icons, run } from '../sdk/index.ts'
import { exec } from './pm.ts'

export interface LintProblem {
  filename: string
  line: number
  endLine?: number
  rule: string
  message: string
  severity: 'error' | 'warning'
}

export function parseEslint(json: string, cwd = process.cwd()): LintProblem[] {
  const results = JSON.parse(json) as {
    filePath: string
    messages: { ruleId: string | null; severity: number; message: string; line?: number; endLine?: number }[]
  }[]
  return results.flatMap((file) =>
    file.messages.map((m) => ({
      filename: relative(cwd, file.filePath),
      line: m.line ?? 1,
      endLine: m.endLine,
      rule: m.ruleId ?? 'eslint',
      message: m.message,
      severity: m.severity === 2 ? ('error' as const) : ('warning' as const),
    })),
  )
}

export interface EslintOptions {
  command?: string
  paths?: string
  gauge?: string | false
}

export async function eslint(options: EslintOptions = {}): Promise<LintProblem[]> {
  const command = options.command ?? exec(`eslint --format json ${options.paths ?? '.'}`)
  const { exitCode, stdout, stderr } = await run(command, { label: 'Lint', allowAnyCode: true, pipe: false })

  let problems: LintProblem[]
  try {
    problems = parseEslint(stdout)
  } catch {
    console.error(stdout + stderr)
    throw new Error(`eslint exited with code ${exitCode} and did not print JSON`)
  }
  for (const p of problems) {
    console.log(`${p.filename}:${p.line}  ${p.severity}  ${p.message}  ${p.rule}`)
    annotate({
      level: p.severity,
      color: p.severity === 'error' ? 'red' : 'yellow',
      icon: Icons.Bug,
      label: p.rule,
      description: p.message,
      filename: p.filename,
      line: p.line,
      endLine: p.endLine,
    })
  }
  const errors = problems.filter((p) => p.severity === 'error').length
  if (options.gauge !== false) {
    new Gauge(options.gauge ?? 'Lint problems', { type: 'number', icon: Icons.Bug }).update({
      value: problems.length,
      color: errors ? 'red' : problems.length ? 'yellow' : 'green',
    })
  }
  if (exitCode !== 0) fail(`${errors || 'Some'} lint errors`)
  return problems
}
