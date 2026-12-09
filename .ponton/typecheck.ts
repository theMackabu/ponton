import { annotate, run } from 'ponton'
import { ant, install } from './util/ant.ts'

await install()

const { exitCode, output } = await run(`${ant} exec tsc --noEmit --pretty false`, {
  label: 'Typecheck',
  allowAnyCode: true,
})

const errors = [...output.matchAll(/^(.+?)\((\d+),\d+\): error (TS\d+): (.+)$/gm)]

for (const [, filename, line, code, message] of errors) {
  annotate({
    color: 'red',
    label: code,
    description: message,
    filename,
    line: Number(line),
  })
}

if (exitCode !== 0) throw new Error(`${errors.length || 'Some'} type errors`)
