import { execFile, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const exec = promisify(execFile)

const PACKAGES = fileURLToPath(new URL('..', import.meta.url))
const IMAGE_PACKAGES = ['runner', 'sdk', 'recipes']

const EXT = import.meta.url.endsWith('.ts') ? 'ts' : 'js'

export const RUNNER_ENTRY = join(PACKAGES, 'runner', `entry.${EXT}`)
export const CONTAINER_ENTRY = `/opt/ponton/packages/runner/entry.${EXT}`

type Log = (stream: 'stdout' | 'stderr', text: string) => void

export interface ImageSpec {
  id: number
  image: string
  dockerfile?: string
  codeDir: string
  onLine: Log
}

function hashPackages(): string {
  const hash = createHash('sha256')
  const entries = IMAGE_PACKAGES.flatMap((name) =>
    readdirSync(join(PACKAGES, name), { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => join(entry.parentPath, entry.name)),
  ).sort()
  for (const path of entries) hash.update(path.slice(PACKAGES.length)).update(readFileSync(path))
  return hash.digest('hex')
}

const runner = hashPackages()
const wrapping = new Map<string, Promise<void>>()

function docker(args: string[], onLine: Log): Promise<void> {
  const child = spawn('docker', args, { stdio: ['ignore', 'pipe', 'pipe'] })
  createInterface({ input: child.stdout }).on('line', (line) => onLine('stdout', line))
  createInterface({ input: child.stderr }).on('line', (line) => onLine('stderr', line))
  return new Promise((resolve, reject) => {
    child.on('error', reject)
    child.on('close', (code) =>
      code === 0 ? resolve() : reject(new Error(`docker ${args[0]} exited with code ${code}`)),
    )
  })
}

async function imageId(ref: string): Promise<string | null> {
  try {
    return (await exec('docker', ['image', 'inspect', '--format', '{{.Id}}', ref])).stdout.trim()
  } catch {
    return null
  }
}

async function wrap(base: string, tag: string, onLine: Log): Promise<void> {
  const musl = await exec('docker', ['run', '--rm', '--entrypoint', '/bin/sh', base, '-c', 'ls /lib/ld-musl-*']).then(
    () => true,
    () => false,
  )
  const user = (await exec('docker', ['image', 'inspect', '--format', '{{.Config.User}}', base])).stdout.trim()
  await docker(
    [
      'build',
      '--progress=plain',
      '--provenance=false',
      '-t',
      tag,
      '--build-arg',
      `BASE=${base}`,
      '--build-arg',
      `NODE=${musl ? 'node:26-alpine' : 'node:26-slim'}`,
      '--build-arg',
      `RUN_AS=${user || 'root'}`,
      '-f',
      join(PACKAGES, 'runner', 'Dockerfile'),
      PACKAGES,
    ],
    onLine,
  )
}

export async function prepareImage(spec: ImageSpec, instance: string): Promise<string> {
  let base = spec.image
  if (spec.dockerfile) {
    base = `ponton-base:${instance}-job-${spec.id}`
    await docker(
      [
        'build',
        '--progress=plain',
        '--provenance=false',
        '-t',
        base,
        '-f',
        join(spec.codeDir, spec.dockerfile),
        spec.codeDir,
      ],
      spec.onLine,
    )
  }
  try {
    let id = await imageId(base)
    if (!id) {
      await docker(['pull', base], spec.onLine)
      id = await imageId(base)
    }
    if (!id) throw new Error(`image ${base} not found`)

    const tag = `ponton-job:${createHash('sha256').update(runner).update(id).digest('hex').slice(0, 16)}`
    if (!(await imageId(tag))) {
      let build = wrapping.get(tag)
      if (!build) {
        build = wrap(base, tag, spec.onLine).finally(() => wrapping.delete(tag))
        wrapping.set(tag, build)
      }
      await build
    }
    return tag
  } finally {
    if (spec.dockerfile) await exec('docker', ['rmi', base]).catch(() => {})
  }
}
