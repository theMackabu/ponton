import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { run } from '../sdk/index.ts'

export interface PackageManager {
  name: 'ant' | 'pnpm' | 'yarn' | 'bun' | 'npm'
  setup?: string
  install: string
  exec: (command: string) => string
}

export function packageManager(cwd = process.cwd()): PackageManager {
  const has = (file: string) => existsSync(join(cwd, file))
  if (has('ant.lock')) {
    const ant = `${process.env.HOME}/.ant/bin/ant`
    return {
      name: 'ant',
      setup: `test -x ${ant} || curl -fsSL https://antjs.org/install | bash`,
      install: `${ant} install --frozen-lockfile`,
      exec: (command) => `${ant} exec ${command}`,
    }
  }
  if (has('pnpm-lock.yaml')) {
    return { name: 'pnpm', install: 'pnpm install --frozen-lockfile', exec: (command) => `pnpm exec ${command}` }
  }
  if (has('yarn.lock')) {
    const classic = readFileSync(join(cwd, 'yarn.lock'), 'utf8').includes('# yarn lockfile v1')
    return {
      name: 'yarn',
      install: classic ? 'yarn install --frozen-lockfile' : 'yarn install --immutable',
      exec: (command) => `yarn run ${command}`,
    }
  }
  if (has('bun.lock') || has('bun.lockb')) {
    return { name: 'bun', install: 'bun install --frozen-lockfile', exec: (command) => `bunx ${command}` }
  }
  return {
    name: 'npm',
    install: has('package-lock.json') ? 'npm ci' : 'npm install',
    exec: (command) => `npx --no-install ${command}`,
  }
}

export async function install(): Promise<PackageManager> {
  const pm = packageManager()
  if (pm.setup) await run(pm.setup, { label: `Find ${pm.name}` })
  await run(pm.install, { label: 'Install dependencies' })
  return pm
}

export function exec(command: string): string {
  return packageManager().exec(command)
}

export const plain = (text: string) => text.replace(/\x1b\[[0-9;]*m/g, '')
