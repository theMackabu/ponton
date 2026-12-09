import { annotate, run } from 'ponton';

export default async () => {
  const docker = await run('docker info --format "{{.ServerVersion}}"', { label: 'Find Docker', allowAnyCode: true });
  if (docker.exitCode !== 0) {
    annotate({ color: 'yellow', label: 'Docker tests skipped', description: 'No Docker daemon is reachable from this job.' });
    return;
  }
  await run('docker pull --quiet node:26', { label: 'Pull image' });
  await run('node --test --test-reporter=spec --test-timeout=120000 test/e2e.test.ts', {
    label: 'End-to-end in containers',
    env: { PONTON_TEST_EXECUTOR: 'docker' },
  });
};
