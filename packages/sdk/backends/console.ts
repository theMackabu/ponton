import type { Backend } from '../backend.ts'
import { describeGauge } from '../format.ts'
import { fileStore } from './file-store.ts'

export function consoleBackend(): Backend {
  return {
    beginStep(command, label) {
      console.log(label ? `\n▸ ${label}\n$ ${command}` : `\n$ ${command}`)
    },
    endStep() {},
    async annotate(a) {
      const where = a.filename ? ` ${a.filename}${a.line ? `:${a.line}` : ''}` : ''
      const level = a.level && a.level !== 'notice' ? ` ${a.level}:` : ''
      const text = [a.label, a.description, a.href].filter(Boolean).join(' — ')
      console.log(`[annotation]${where}${level} ${text}`)
    },
    async gauge(name, props) {
      console.log(`[gauge] ${name}: ${describeGauge(props)}${props.label ? ` ${props.label}` : ''}`)
    },
    store: fileStore(),
    async flush() {},
  }
}
