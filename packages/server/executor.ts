import { execFile, spawn, type ChildProcess } from 'node:child_process'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { promisify } from 'node:util'
import { prepareImage, RUNNER_ENTRY } from './image.ts'

const exec = promisify(execFile)
const NODE_FLAGS = ['--disable-warning=ExperimentalWarning']

export interface JobSpec {
  id: number
  file: string
  codeDir: string
  envFile: string
  image: string
  dockerfile?: string
  cores: number
  memoryMb: number
  onLine: (stream: 'stdout' | 'stderr', text: string) => void
}

export interface JobProcess {
  done: Promise<number>
  kill(): void
}

export interface Executor {
  kind: 'docker' | 'host'
  apiHost: string
  prepare?(spec: JobSpec): Promise<string>
  removeImage?(tag: string): Promise<boolean>
  removeFiles?(dir: string, image: string): Promise<void>
  start(spec: JobSpec): JobProcess
}

function watch(child: ChildProcess, onLine: JobSpec['onLine']): Promise<number> {
  createInterface({ input: child.stdout! }).on('line', (line) => onLine('stdout', line))
  createInterface({ input: child.stderr! }).on('line', (line) => onLine('stderr', line))
  return new Promise((resolve) => {
    child.on('error', (err) => {
      onLine('stderr', `failed to start: ${err.message}`)
      resolve(127)
    })
    child.on('close', (code) => resolve(code ?? 137))
  })
}

export async function dockerExecutor(instance: string): Promise<Executor> {
  const prefix = `ponton-${instance}-job-`
  let info: string
  try {
    info = (await exec('docker', ['info', '--format', '{{.NCPU}}'])).stdout.trim()
  } catch (err) {
    const detail = ((err as { stderr?: string }).stderr || (err as Error).message).trim().split('\n').at(-1)
    throw new Error(
      `Docker is not available (${detail}). Start Docker, or run jobs on this machine with --executor host.`,
    )
  }
  const ncpu = Number(info)

  const stale = (await exec('docker', ['ps', '-aq', '--filter', `name=^${prefix}`])).stdout.split('\n').filter(Boolean)
  if (stale.length) await exec('docker', ['rm', '-f', ...stale]).catch(() => {})

  return {
    kind: 'docker',
    apiHost: 'host.docker.internal',
    prepare: (spec) => prepareImage(spec, instance),
    async removeImage(tag) {
      try {
        await exec('docker', ['rmi', tag])
        return true
      } catch (err) {
        return /no such image/i.test((err as { stderr?: string }).stderr ?? '')
      }
    },
    async removeFiles(dir, image) {
      await exec('docker', [
        'run',
        '--rm',
        '--user',
        'root',
        '--entrypoint',
        '/bin/sh',
        '-v',
        `${dir}:/work`,
        image,
        '-c',
        'find /work -mindepth 1 -delete',
      ]).catch(() => {})
    },
    start(spec) {
      const name = `${prefix}${spec.id}`
      const child = spawn(
        'docker',
        [
          'run',
          '--rm',
          '--init',
          '--name',
          name,
          '--cpus',
          String(Math.min(spec.cores, ncpu)),
          '--memory',
          `${spec.memoryMb}m`,
          '--add-host',
          'host.docker.internal:host-gateway',
          '-v',
          `${spec.codeDir}:/code`,
          '-v',
          `${spec.envFile}:/run/ponton-env.json:ro`,
          '-e',
          'PONTON_ENV_FILE=/run/ponton-env.json',
          '-w',
          '/code',
          '--entrypoint',
          '/opt/ponton/bin/node',
          spec.image,
          ...NODE_FLAGS,
          '/opt/ponton/packages/runner/entry.ts',
          `/code/${spec.file}`,
        ],
        { stdio: ['ignore', 'pipe', 'pipe'] },
      )
      const remove = () => exec('docker', ['rm', '-f', name]).catch(() => {})
      let gone = false
      let killing = false
      return {
        done: watch(child, spec.onLine).finally(() => (gone = true)),
        kill() {
          if (killing) return
          killing = true
          const tick = () => void remove().then(() => gone || setTimeout(tick, 500))
          tick()
        },
      }
    },
  }
}

export function hostExecutor(): Executor {
  const env: Record<string, string> = {}
  for (const key of ['PATH', 'HOME', 'USER', 'SHELL', 'LANG', 'TMPDIR', 'TERM']) {
    if (process.env[key]) env[key] = process.env[key]
  }
  return {
    kind: 'host',
    apiHost: '127.0.0.1',
    start(spec) {
      const child = spawn(process.execPath, [...NODE_FLAGS, RUNNER_ENTRY, join(spec.codeDir, spec.file)], {
        cwd: spec.codeDir,
        env: { ...env, PONTON_ENV_FILE: spec.envFile },
        stdio: ['ignore', 'pipe', 'pipe'],
        detached: true,
      })
      const signal = (sig: NodeJS.Signals) => {
        try {
          if (child.pid) process.kill(-child.pid, sig)
        } catch {}
      }
      let force: NodeJS.Timeout | undefined
      const done = watch(child, spec.onLine).finally(() => clearTimeout(force))
      return {
        done,
        kill() {
          signal('SIGTERM')
          force ??= setTimeout(() => signal('SIGKILL'), 5000)
        },
      }
    },
  }
}
