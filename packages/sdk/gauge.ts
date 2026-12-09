import { api, background, mode } from './client.ts'
import { describeGauge, type GaugeDisplay, type GaugeState, type GaugeType } from './format.ts'
import { githubGauge } from './github.ts'
import { store } from './store.ts'
import type { Color, Icon } from './style.ts'

export interface GaugeProps {
  type?: GaugeType
  value?: number
  unit?: string
  max?: number
  previous?: number
  state?: GaugeState
  display?: GaugeDisplay
  label?: string
  description?: string
  href?: string
  color?: Color
  icon?: Icon
}

export class Gauge {
  readonly name: string
  private props: GaugeProps

  constructor(name: string, props: GaugeProps = {}) {
    this.name = name
    this.props = { ...props }
  }

  update(props: GaugeProps = {}): Promise<void> {
    this.props = { ...this.props, ...props }
    if (mode === 'github') {
      githubGauge(this.name, { ...this.props })
      return Promise.resolve()
    }
    if (mode === 'console') {
      const { label } = this.props
      console.log(`[gauge] ${this.name}: ${describeGauge(this.props)}${label ? ` ${label}` : ''}`)
      return Promise.resolve()
    }
    const snapshot = { ...this.props }
    return background('gauge update', () => api('PUT', `/job/gauges/${encodeURIComponent(this.name)}`, snapshot))
  }

  async track(props: GaugeProps = {}): Promise<void> {
    const key = `gauge:${this.name}`
    const previous = await store.get<number>(key)
    const value = props.value ?? this.props.value
    if (typeof value === 'number') await store.set(key, value)
    await this.update({ ...props, previous: typeof previous === 'number' ? previous : undefined })
  }
}
