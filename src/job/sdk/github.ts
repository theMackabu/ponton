import { appendFileSync } from 'node:fs'
import type { Annotation } from './annotate.ts'
import type { GaugeProps } from './gauge.ts'

const notes: string[] = []
const gauges = new Map<string, GaugeProps>()

const data = (s: string) =>
  s.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A')
const property = (s: string) =>
  data(s).replace(/:/g, '%3A').replace(/,/g, '%2C')
const inline = (s: string) => s.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ')

export function command(
  name: string,
  properties: Record<string, string | number | undefined> = {},
  message = '',
) {
  const list = Object.entries(properties)
    .filter(([, value]) => value !== undefined && value !== '')
    .map(([key, value]) => `${key}=${property(String(value))}`)
    .join(',')
  console.log(`::${name}${list ? ` ${list}` : ''}::${data(message)}`)
}

function level(color?: string): 'error' | 'warning' | 'notice' {
  if (/red|error|danger/i.test(color ?? '')) return 'error'
  if (/yellow|orange|amber|warn/i.test(color ?? '')) return 'warning'
  return 'notice'
}

export function githubAnnotate(a: Annotation) {
  const message =
    [a.description, a.href].filter(Boolean).join(' ') || a.label || ''
  command(
    level(a.color),
    { file: a.filename, line: a.line, endLine: a.endLine, title: a.label },
    message,
  )
  if (a.filename) return
  const title = a.href
    ? `[${inline(a.label ?? a.href)}](${a.href})`
    : a.label
      ? `**${inline(a.label)}**`
      : ''
  notes.push(
    `- ${[title, a.description && inline(a.description)].filter(Boolean).join(' — ')}`,
  )
}

export function githubGauge(name: string, props: GaugeProps) {
  gauges.set(name, props)
}

export function writeSummary() {
  const file = process.env.GITHUB_STEP_SUMMARY
  if (!file || (!notes.length && !gauges.size)) return
  let out = `### ${process.env.PONTON_JOB_LABEL ?? process.env.PONTON_JOB_NAME ?? 'ponton'}\n\n`
  if (gauges.size) {
    out += '| Gauge | Value | |\n|---|---|---|\n'
    for (const [name, g] of gauges) {
      const filled =
        g.value === undefined
          ? 0
          : Math.round(Math.min(Math.max(g.value, 0), 1) * 10)
      const value =
        g.value === undefined
          ? ''
          : `\`${'█'.repeat(filled)}${'░'.repeat(10 - filled)}\` ${Math.round(g.value * 100)}%`
      const title = g.href ? `[${inline(name)}](${g.href})` : inline(name)
      out += `| ${title} | ${value} | ${[g.label, g.description]
        .filter(Boolean)
        .map((s) => inline(s!))
        .join(' — ')} |\n`
    }
    out += '\n'
  }
  if (notes.length) out += `${notes.join('\n')}\n\n`
  appendFileSync(file, out)
  notes.length = 0
  gauges.clear()
}
