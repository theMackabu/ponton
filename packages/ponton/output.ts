import { describeGauge } from '../sdk/format.ts'
import { glyph } from '../sdk/style.ts'
import type { RunView } from '../server/http/views.ts'

type Cell = string | number | null | undefined

export function table(rows: Cell[][]) {
  const widths: number[] = []
  for (const row of rows) {
    row.forEach((cell, i) => (widths[i] = Math.max(widths[i] ?? 0, String(cell ?? '').length)))
  }
  for (const row of rows) {
    console.log(
      row
        .map((cell, i) => String(cell ?? '').padEnd(widths[i]))
        .join('  ')
        .trimEnd(),
    )
  }
}

export function duration(from: string | null, to: string | null): string {
  if (!from) return ''
  const seconds = Math.round((new Date(to ?? Date.now()).getTime() - new Date(from).getTime()) / 1000)
  return seconds >= 60 ? `${Math.floor(seconds / 60)}m${seconds % 60}s` : `${seconds}s`
}

export function printRun(run: RunView) {
  console.log(`Run ${run.id}  ${run.status}  ${run.repo} ${run.branch} @ ${run.sha.slice(0, 10)}  ${run.message ?? ''}`)
  if (!run.jobs.length) console.log('\nNo job files in .ponton/ at this commit.')
  else {
    console.log('\nJobs')
    table(
      run.jobs.map((job) => [
        `  ${job.id}`,
        job.label,
        job.status,
        job.exitCode ? `exit ${job.exitCode}` : '',
        duration(job.startedAt, job.finishedAt),
        job.error ?? '',
      ]),
    )
  }
  if (run.gauges.length) {
    console.log('\nGauges')
    table(
      run.gauges.map((gauge) => [
        `  ${[glyph(gauge.icon), gauge.name].filter(Boolean).join(' ')}`,
        describeGauge(gauge),
        gauge.label ?? '',
        gauge.href ?? '',
      ]),
    )
  }
  if (run.annotations.length) {
    console.log('\nAnnotations')
    table(
      run.annotations.map((a) => [
        `  ${a.kind}`,
        a.level === 'notice' ? '' : a.level,
        a.filename ? `${a.filename}${a.line ? `:${a.line}` : ''}` : (a.href ?? ''),
        [glyph(a.icon), a.label, a.description].filter(Boolean).join(' — '),
      ]),
    )
  }
}
