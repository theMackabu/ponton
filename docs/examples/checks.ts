import { annotate, Gauge, Icons, run } from 'ponton'
import { bundleSize, eslint, install, nodeTest, typescript } from 'ponton/recipes'

await install()
await typescript()
await eslint()
await nodeTest({ coverage: true })

await run('npm run build', { label: 'Build' })
await bundleSize({ path: 'dist', limit: 500_000 })

const audit = await run('npm audit --json', { label: 'Audit', pipe: false, allowAnyCode: true })
const { high = 0, critical = 0 } = JSON.parse(audit.stdout).metadata?.vulnerabilities ?? {}

new Gauge('Vulnerabilities', { type: 'number', icon: Icons.Shield }).update({
  value: high + critical,
  label: 'high or critical',
  color: critical ? 'red' : high ? 'yellow' : 'green',
})
if (critical) {
  annotate({
    level: 'error',
    color: 'red',
    icon: Icons.Shield,
    label: `${critical} critical vulnerabilities`,
    description: 'Run `npm audit` for the list.',
  })
}
