import type { Annotation } from './annotate.ts'
import { consoleBackend } from './backends/console.ts'
import { githubBackend } from './backends/github.ts'
import { serverBackend } from './backends/server.ts'
import type { GaugeProps } from './gauge.ts'

export interface Step {
  label: string | null
  command: string
  exitCode: number
  durationMs: number
  startedAt: string
}

export interface StoreBackend {
  get<T>(key: string): Promise<T | null>
  set(key: string, value: unknown): Promise<void>
  delete(key: string): Promise<void>
}

export interface Backend {
  beginStep(command: string, label?: string): void
  endStep(step: Step): void
  annotate(annotation: Annotation): Promise<void>
  gauge(name: string, props: GaugeProps): Promise<void>
  store: StoreBackend
  flush(): Promise<void>
}

function pick(): Backend {
  const { PONTON_API_URL, PONTON_JOB_TOKEN, GITHUB_ACTIONS } = process.env
  if (PONTON_API_URL && PONTON_JOB_TOKEN) return serverBackend(PONTON_API_URL, PONTON_JOB_TOKEN)
  if (GITHUB_ACTIONS === 'true') return githubBackend()
  return consoleBackend()
}

export const backend = pick()
