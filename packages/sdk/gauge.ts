import { backend } from './backend.ts'
import { context } from './context.ts'
import type { GaugeDisplay, GaugeState, GaugeType } from './format.ts'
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
    return backend.gauge(this.name, { ...this.props })
  }

  async track(props: GaugeProps = {}): Promise<void> {
    const key = (branch: string) => `gauge:${context.name ?? 'local'}:${this.name}@${branch}`
    const branch = context.branch?.name ?? 'local'
    const previous =
      (await store.get<number>(key(branch))) ??
      (context.defaultBranch ? await store.get<number>(key(context.defaultBranch)) : null)

    const value = props.value ?? this.props.value
    if (typeof value === 'number') await store.set(key(branch), value)
    await this.update({ ...props, previous: typeof previous === 'number' ? previous : undefined })
  }
}
