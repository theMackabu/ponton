import { backend } from './backend.ts'

export { killChildren } from './run.ts'
export { StopSignal } from './stop.ts'

export function flush(): Promise<void> {
  return backend.flush()
}
