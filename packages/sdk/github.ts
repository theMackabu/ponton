import { appendFileSync } from 'node:fs'
import type { Annotation } from './annotate.ts'
import { formatGauge } from './format.ts'
import type { GaugeProps } from './gauge.ts'
import { dot, glyph, severity } from './style.ts'

const notes: string[] = []
const gauges = new Map<string, GaugeProps>()

const data = (s: string) => s.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A')
const property = (s: string) => data(s).replace(/:/g, '%3A').replace(/,/g, '%2C')
const inline = (s: string) => s.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ')

export function command(name: string, properties: Record<string, string | number | undefined> = {}, message = '') {
  const list = Object.entries(properties)
    .filter(([, value]) => value !== undefined && value !== '')
    .map(([key, value]) => `${key}=${property(String(value))}`)
    .join(',')
  console.log(`::${name}${list ? ` ${list}` : ''}::${data(message)}`)
}

export function githubAnnotate(a: Annotation) {
  const message = [a.description, a.href].filter(Boolean).join(' ') || a.label || ''
  command(severity(a.color), { file: a.filename, line: a.line, endLine: a.endLine, title: a.label }, message)
  if (a.filename) return
  const title = a.href ? `[${inline(a.label ?? a.href)}](${a.href})` : a.label ? `**${inline(a.label)}**` : ''
  const text = [title, a.description && inline(a.description)].filter(Boolean).join(' — ')
  notes.push(`- ${[glyph(a.icon) || dot(a.color), text].filter(Boolean).join(' ')}`)
}

export function githubGauge(name: string, props: GaugeProps) {
  gauges.set(name, props)
}

export function writeSummary() {
  const file = process.env.GITHUB_STEP_SUMMARY
  if (!file || (!notes.length && !gauges.size)) return
  let out = `### ${process.env.PONTON_JOB_LABEL ?? process.env.PONTON_JOB_NAME ?? 'ponton'}\n\n`
  if (gauges.size) {
    const rows = [...gauges].map(([name, g]) => {
      const { value, delta, ratio } = formatGauge(g)
      const filled = ratio === null ? 0 : Math.round(ratio * 10)
      const bar = ratio === null ? '' : `\`${'█'.repeat(filled)}${'░'.repeat(10 - filled)}\``
      const color = g.type === 'status' ? '' : dot(g.color)
      return {
        inline: g.display === 'inline',
        icon: glyph(g.icon),
        name: inline(name),
        href: g.href,
        value: [color, bar, value, delta && `(${delta})`].filter(Boolean).join(' '),
        details: [g.label, g.description].filter(Boolean).map((s) => inline(s!)),
      }
    })

    const table = rows.filter((row) => !row.inline)
    if (table.length) {
      const details = table.some((row) => row.details.length)
      out += details ? '| Gauge | Value | Details |\n|---|---|---|\n' : '| Gauge | Value |\n|---|---|\n'
      for (const row of table) {
        const title = row.href ? `[${row.name}](${row.href})` : row.name
        const gauge = [row.icon, title].filter(Boolean).join(' ')
        out += `| ${gauge} | ${row.value} |${details ? ` ${row.details.join(' — ')} |` : ''}\n`
      }
      out += '\n'
    }

    const lines = rows
      .filter((row) => row.inline)
      .map((row) => {
        const title = row.href ? `[**${row.name}**](${row.href})` : `**${row.name}**`
        return [[row.icon, title, row.value].filter(Boolean).join(' '), ...row.details].join(' · ')
      })
    if (lines.length) out += `${lines.join('  \n')}\n\n`
  }
  if (notes.length) out += `${notes.join('\n')}\n\n`
  appendFileSync(file, out)
  notes.length = 0
  gauges.clear()
}
