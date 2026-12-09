export const GaugeTypes = ['percent', 'number', 'bytes', 'duration', 'status'] as const
export type GaugeType = (typeof GaugeTypes)[number]

export const GaugeDisplays = ['table', 'inline'] as const
export type GaugeDisplay = (typeof GaugeDisplays)[number]

export const GaugeStates = ['pass', 'warn', 'fail', 'pending', 'skipped'] as const
export type GaugeState = (typeof GaugeStates)[number]

export interface GaugeData {
  type?: GaugeType | null
  value?: number | null
  unit?: string | null
  max?: number | null
  previous?: number | null
  state?: GaugeState | null
}

const STATES: Record<GaugeState, string> = {
  pass: '✅ passed',
  warn: '⚠️ warning',
  fail: '❌ failed',
  pending: '⏳ pending',
  skipped: '⏭️ skipped',
}

const trim = (n: number, digits = 1) => String(Number(n.toFixed(digits)))

function bytes(n: number): string {
  const units = ['B', 'kB', 'MB', 'GB', 'TB']
  let size = Math.abs(n)
  let unit = 0
  while (size >= 1000 && unit < units.length - 1) {
    size /= 1000
    unit++
  }
  return `${trim(size, unit ? 1 : 0)} ${units[unit]}`
}

function duration(ms: number): string {
  const t = Math.abs(ms)
  if (t < 1000) return `${Math.round(t)}ms`
  if (t < 60_000) return `${trim(t / 1000)}s`
  const minutes = Math.floor(t / 60_000)
  const seconds = Math.round((t % 60_000) / 1000)
  if (minutes < 60) return `${minutes}m ${String(seconds).padStart(2, '0')}s`
  return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, '0')}m`
}

export function formatValue(type: GaugeType, value: number, unit?: string | null): string {
  if (type === 'percent') return `${trim(value * 100)}%`
  if (type === 'bytes') return bytes(value)
  if (type === 'duration') return duration(value)
  return `${value.toLocaleString('en')}${unit ? ` ${unit}` : ''}`
}

export interface FormattedGauge {
  value: string
  delta: string
  ratio: number | null
}

export function formatGauge(gauge: GaugeData): FormattedGauge {
  const type = gauge.type ?? 'percent'
  if (type === 'status') return { value: gauge.state ? STATES[gauge.state] : '', delta: '', ratio: null }

  const { value, previous, max } = gauge
  if (value === null || value === undefined) return { value: '', delta: '', ratio: null }

  let delta = ''
  if (previous !== null && previous !== undefined && previous !== value) {
    const sign = value > previous ? '+' : '-'
    delta = `${sign}${formatValue(type, Math.abs(value - previous), gauge.unit)}`
  }
  const ratio = type === 'percent' ? value : max ? value / max : null
  const limit = type !== 'percent' && max ? ` / ${formatValue(type, max, gauge.unit)}` : ''
  return {
    value: `${formatValue(type, value, gauge.unit)}${limit}`,
    delta,
    ratio: ratio === null ? null : Math.min(Math.max(ratio, 0), 1),
  }
}

export function describeGauge(gauge: GaugeData): string {
  const { value, delta } = formatGauge(gauge)
  return delta ? `${value} (${delta})` : value
}
