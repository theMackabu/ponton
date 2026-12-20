export interface InputSpec {
  description?: string
  default?: string
  required: boolean
}

export interface JobConfig {
  label?: string
  manual: boolean
  branches?: string[]
  inputs: Record<string, InputSpec>
  image?: string
  dockerfile?: string
  cores: number
  memoryMb: number
  env: Record<string, string>
  timeout: number
}

export const JOB_FILE = /\.(ts|mts|js|mjs)$/

const SIZES: Record<string, { cores: number; memoryMb: number }> = {
  micro: { cores: 1, memoryMb: 2048 },
  small: { cores: 1, memoryMb: 4096 },
  medium: { cores: 2, memoryMb: 8192 },
  large: { cores: 4, memoryMb: 16384 },
}
const CORES = [1, 2, 4, 8, 16]
const MIN_MB_PER_CORE = 2048
const MAX_MB_PER_CORE = 8192
const DEFAULT_TIMEOUT = 60

export function normalizeSize(size: unknown): {
  cores: number
  memoryMb: number
} {
  if (size === undefined || size === null) return SIZES.micro
  if (typeof size === 'string') {
    const named = SIZES[size]
    if (!named) throw new Error(`unknown size "${size}" (expected ${Object.keys(SIZES).join(', ')})`)
    return named
  }
  if (typeof size !== 'object') throw new Error('size must be a name or { cores, memory_mb }')
  const { cores: rawCores = 1, memory_mb: rawMemory } = size as {
    cores?: unknown
    memory_mb?: unknown
  }
  if (typeof rawCores !== 'number' || !Number.isFinite(rawCores)) throw new Error('size.cores must be a number')
  const cores = CORES.reduce((best, c) => (Math.abs(c - rawCores) < Math.abs(best - rawCores) ? c : best))
  const memory = rawMemory ?? cores * MIN_MB_PER_CORE
  if (typeof memory !== 'number' || !Number.isFinite(memory)) throw new Error('size.memory_mb must be a number')
  const memoryMb = Math.round(Math.min(Math.max(memory, cores * MIN_MB_PER_CORE), cores * MAX_MB_PER_CORE))
  return { cores, memoryMb }
}

type Raw = Record<string, unknown>

function merge(base: Raw, over: Raw): Raw {
  return {
    ...base,
    ...over,
    env: { ...(base.env as object), ...(over.env as object) },
  }
}

type Read = (file: string) => string | null

interface Shared {
  defaults: Raw
  presets: Record<string, Raw>
  jobs: Record<string, Raw>
}

const SHARED_FILE = 'config.json'

function isObject(value: unknown): value is Raw {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function parse(file: string, text: string): Raw {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch (err) {
    throw new Error(`${file}: ${(err as Error).message}`)
  }
  if (!isObject(raw)) throw new Error(`${file}: must be a JSON object`)
  return raw
}

function loadShared(read: Read): Shared {
  const text = read(SHARED_FILE)
  const raw = text === null ? {} : parse(SHARED_FILE, text)
  const unknown = Object.keys(raw).filter((key) => !['defaults', 'presets', 'jobs'].includes(key))
  if (unknown.length) throw new Error(`${SHARED_FILE}: unknown key "${unknown[0]}" (expected defaults, presets, jobs)`)
  const section = (key: string): Raw => {
    const value = raw[key] ?? {}
    if (!isObject(value)) throw new Error(`${SHARED_FILE}: "${key}" must be an object`)
    return value
  }
  const entries = (key: string): Record<string, Raw> => {
    const value = section(key)
    for (const [name, entry] of Object.entries(value)) {
      if (!isObject(entry)) throw new Error(`${SHARED_FILE}: ${key}.${name} must be an object`)
    }
    return value as Record<string, Raw>
  }
  return {
    defaults: section('defaults'),
    presets: entries('presets'),
    jobs: entries('jobs'),
  }
}

function expand(raw: Raw, origin: string, shared: Shared, seen: string[]): Raw {
  const { extends: parent, ...own } = raw
  if (parent === undefined) return own
  if (typeof parent !== 'string') throw new Error(`${origin}: "extends" must name a preset or job in ${SHARED_FILE}`)

  const source = parent in shared.presets ? 'presets' : parent in shared.jobs ? 'jobs' : null
  if (!source) throw new Error(`${origin} extends "${parent}", which is not a preset or job in ${SHARED_FILE}`)
  const target = `${source}.${parent}`
  const chain = [...seen, origin]
  if (chain.includes(target)) throw new Error(`config "extends" cycle: ${[...chain, target].join(' -> ')}`)
  return merge(expand(shared[source][parent], target, shared, chain), own)
}

export function resolveConfig(job: string, read: Read): JobConfig {
  const shared = loadShared(read)
  const file = `${job}.config.json`
  const text = read(file)
  if (text !== null && shared.jobs[job]) {
    throw new Error(`"${job}" is configured in both ${SHARED_FILE} and ${file}; use one`)
  }
  const own = text === null ? (shared.jobs[job] ?? {}) : parse(file, text)
  const origin = text === null ? `jobs.${job}` : file
  const layers = [expand(shared.defaults, 'defaults', shared, []), expand(own, origin, shared, [])]
  const raw = layers.reduce(merge)

  const env: Record<string, string> = {}
  for (const [key, value] of Object.entries(raw.env as object)) {
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) throw new Error(`invalid env name "${key}"`)
    env[key] = String(value)
  }
  for (const key of ['label', 'image', 'dockerfile'] as const) {
    if (raw[key] !== undefined && typeof raw[key] !== 'string') throw new Error(`"${key}" must be a string`)
  }
  if (
    typeof raw.dockerfile === 'string' &&
    (raw.dockerfile.startsWith('/') || raw.dockerfile.split(/[\\/]/).includes('..'))
  ) {
    throw new Error('"dockerfile" must be a path inside the repo')
  }
  if (raw.manual !== undefined && typeof raw.manual !== 'boolean') throw new Error('"manual" must be true or false')
  const branches = raw.branches
  if (branches !== undefined && !(Array.isArray(branches) && branches.every((b) => typeof b === 'string' && b))) {
    throw new Error('"branches" must be a list of branch names or patterns')
  }

  const inputs: Record<string, InputSpec> = {}
  if (raw.inputs !== undefined && !isObject(raw.inputs)) throw new Error('"inputs" must be an object')
  for (const [name, spec] of Object.entries(raw.inputs ?? {})) {
    if (!/^[A-Za-z][A-Za-z0-9_-]*$/.test(name)) throw new Error(`invalid input name "${name}"`)
    if (!isObject(spec)) throw new Error(`inputs.${name} must be an object`)
    for (const key of ['description', 'default'] as const) {
      if (spec[key] !== undefined && typeof spec[key] !== 'string')
        throw new Error(`inputs.${name}.${key} must be a string`)
    }
    if (spec.required !== undefined && typeof spec.required !== 'boolean') {
      throw new Error(`inputs.${name}.required must be true or false`)
    }
    inputs[name] = {
      description: spec.description as string | undefined,
      default: spec.default as string | undefined,
      required: spec.required === true,
    }
  }

  const timeout = raw.timeout ?? DEFAULT_TIMEOUT
  if (typeof timeout !== 'number' || !(timeout > 0)) throw new Error('"timeout" must be a positive number of minutes')

  return {
    label: raw.label as string | undefined,
    manual: raw.manual === true,
    branches: branches as string[] | undefined,
    inputs,
    image: raw.image as string | undefined,
    dockerfile: raw.dockerfile as string | undefined,
    ...normalizeSize(raw.size),
    env,
    timeout,
  }
}

export function matchesBranch(patterns: string[] | undefined, branch: string): boolean {
  if (!patterns) return true
  return patterns.some((pattern) => {
    const source = pattern
      .split(/(\*\*|\*)/)
      .map((part) => (part === '**' ? '.*' : part === '*' ? '[^/]*' : part.replace(/[.+?^${}()|[\]\\]/g, '\\$&')))
      .join('')
    return new RegExp(`^${source}$`).test(branch)
  })
}

export function resolveInputs(config: JobConfig, given: Record<string, string>): Record<string, string> {
  const unknown = Object.keys(given).filter((name) => !(name in config.inputs))
  if (unknown.length) {
    const known = Object.keys(config.inputs)
    throw new Error(
      `unknown input "${unknown[0]}" (${known.length ? `expected ${known.join(', ')}` : 'this job takes none'})`,
    )
  }
  const values: Record<string, string> = {}
  for (const [name, spec] of Object.entries(config.inputs)) {
    const value = given[name] ?? spec.default
    if (value !== undefined) values[name] = value
    else if (spec.required) throw new Error(`missing required input "${name}"`)
  }
  return values
}

export function jobName(file: string): { name: string; label: string } {
  const name = file.replace(JOB_FILE, '')
  const words = name.replace(/[-_]+/g, ' ').trim()
  return { name, label: words.charAt(0).toUpperCase() + words.slice(1) }
}
