import { backend } from './backend.ts'
import type { Level } from './levels.ts'
import type { Color, Icon } from './style.ts'

export { Levels, type Level } from './levels.ts'
export interface Annotation {
  level?: Level
  label?: string
  description?: string
  href?: string
  filename?: string
  line?: number
  endLine?: number
  color?: Color
  icon?: Icon
}

export function annotate(annotation: Annotation): Promise<void> {
  return backend.annotate(annotation)
}
