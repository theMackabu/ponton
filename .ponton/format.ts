import { annotate, run } from 'ponton'
import { ant, install } from './util/ant.ts'

await install()
const { exitCode, output } = await run(`${ant} exec oxfmt --check`, {
  label: 'Check formatting',
  allowAnyCode: true,
})

const plain = output.replace(/\x1b\[[0-9;]*m/g, '')
const files = [...plain.matchAll(/^(\S+) \(\d+ms\)$/gm)].map(([, file]) => file)
for (const filename of files) {
  annotate({
    color: 'red',
    label: 'Not formatted',
    description: 'Run `ant run format` and commit the result.',
    filename,
    line: 1,
  })
}
if (exitCode !== 0) {
  throw new Error(`${files.length || 'Some'} files are not formatted`)
}
