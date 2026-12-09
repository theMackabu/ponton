import { api, background, mode } from './client.ts'
import { githubAnnotate } from './github.ts'

export interface Annotation {
  label?: string
  description?: string
  href?: string
  filename?: string
  line?: number
  endLine?: number
  color?: string
  icon?: string
}

export function annotate(annotation: Annotation): Promise<void> {
  if (mode === 'server')
    return background('annotate', () =>
      api('POST', '/job/annotations', annotation),
    )
  if (mode === 'github') {
    githubAnnotate(annotation)
    return Promise.resolve()
  }
  const where = annotation.filename
    ? ` ${annotation.filename}${annotation.line ? `:${annotation.line}` : ''}`
    : ''
  const parts = [annotation.label, annotation.description, annotation.href]
    .filter(Boolean)
    .join(' — ')
  console.log(`[annotation]${where} ${parts}`)
  return Promise.resolve()
}
