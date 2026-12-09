import { api, background, mode } from './client.ts';
import { githubGauge } from './github.ts';

export interface GaugeProps {
  value?: number;
  label?: string;
  description?: string;
  href?: string;
  color?: string;
  icon?: string;
}

export class Gauge {
  readonly name: string;
  private props: GaugeProps;

  constructor(name: string, props: GaugeProps = {}) {
    this.name = name;
    this.props = { ...props };
  }

  update(props: GaugeProps = {}): Promise<void> {
    this.props = { ...this.props, ...props };
    if (mode === 'github') {
      githubGauge(this.name, { ...this.props });
      return Promise.resolve();
    }
    if (mode === 'console') {
      const { value, label } = this.props;
      const pct = value === undefined ? '' : ` ${Math.round(value * 100)}%`;
      console.log(`[gauge] ${this.name}:${pct}${label ? ` ${label}` : ''}`);
      return Promise.resolve();
    }
    const snapshot = { ...this.props };
    return background('gauge update', () => api('PUT', `/job/gauges/${encodeURIComponent(this.name)}`, snapshot));
  }
}
