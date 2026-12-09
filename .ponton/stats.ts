import { readdirSync, readFileSync } from 'node:fs'

import { annotate, context, Gauge, Icons } from 'ponton'
import { bundleSize } from 'ponton/recipes'

const files = (dir: string) =>
  readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => `${entry.parentPath}/${entry.name}`)

const lines = (paths: string[]) =>
  paths.reduce((total, path) => total + readFileSync(path, 'utf8').split('\n').length, 0)

const source = files('packages').filter((path) => path.endsWith('.ts'))
const tests = files('test').filter((path) => path.endsWith('.ts'))
const pkg = JSON.parse(readFileSync('package.json', 'utf8'))

await bundleSize({ path: 'packages', gauge: 'Source size' })
await new Gauge('Source lines', { type: 'number', unit: 'lines', icon: Icons.Code }).track({ value: lines(source) })
await new Gauge('Test lines', { type: 'number', unit: 'lines', icon: Icons.Flask }).track({ value: lines(tests) })

const ratio = lines(tests) / lines(source)
new Gauge('Test to source ratio', {
  display: 'inline',
  icon: Icons.Chart,
  description: 'test lines per source line',
}).update({
  value: Math.min(ratio, 1),
  color: ratio >= 0.15 ? 'green' : 'yellow',
})

const dependencies = Object.keys(pkg.dependencies ?? {}).length
new Gauge('Runtime dependencies', { type: 'number', icon: Icons.Package }).update({
  value: dependencies,
  color: dependencies ? 'yellow' : 'green',
  description: 'ponton is meant to run with none',
})

if (process.env.GITHUB_SERVER_URL) {
  const base = `${process.env.GITHUB_SERVER_URL}/${context.repo}`
  annotate({
    icon: Icons.Branch,
    label: `Commit ${context.branch.sha.slice(0, 10)}`,
    href: `${base}/commit/${context.branch.sha}`,
  })
  annotate({ icon: Icons.Link, label: 'This workflow run', href: `${base}/actions/runs/${context.run.id}` })
}
