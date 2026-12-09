import { annotate, Gauge, Icons, run, stop } from 'ponton'
import { parseNodeTest } from 'ponton/recipes'

const status = new Gauge('Docker', { type: 'status', icon: Icons.Package })
const time = new Gauge('Docker suite time', { type: 'duration', icon: Icons.Clock })

const docker = await run('docker info --format "{{.ServerVersion}}"', { label: 'Find Docker', allowAnyCode: true })
if (docker.exitCode !== 0) {
  status.update({ state: 'skipped', color: 'gray', label: 'no daemon' })
  annotate({
    level: 'warning',
    color: 'yellow',
    icon: Icons.Warning,
    label: 'Docker tests skipped',
    description: 'No Docker daemon is reachable from this job.',
  })
  stop()
}

status.update({ state: 'pending', label: `Docker ${docker.stdout.trim()}` })
await run('docker pull --quiet node:26', { label: 'Pull image' })

const suite = await run('node --test --test-reporter=spec --test-timeout=120000 test/e2e.test.ts', {
  label: 'End-to-end in containers',
  env: { PONTON_TEST_EXECUTOR: 'docker' },
  allowAnyCode: true,
})

const { passed, total } = parseNodeTest(suite.stdout)
await time.track({ value: suite.durationMs })

if (suite.exitCode !== 0) {
  status.update({ state: 'fail', color: 'red', label: `${passed}/${total} passed` })
  throw new Error(`${total - passed} of ${total} container tests failed`)
}

status.update({ state: 'pass', color: 'green', label: `${passed}/${total} passed` })
