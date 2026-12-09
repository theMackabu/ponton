export interface JobConfig {
  label?: string;
  image?: string;
  dockerfile?: string;
  cores: number;
  memoryMb: number;
  env: Record<string, string>;
  timeout: number;
}

export const JOB_FILE = /\.(ts|mts|js|mjs)$/;

const SIZES: Record<string, { cores: number; memoryMb: number }> = {
  micro: { cores: 1, memoryMb: 2048 },
  small: { cores: 1, memoryMb: 4096 },
  medium: { cores: 2, memoryMb: 8192 },
  large: { cores: 4, memoryMb: 16384 },
};
const CORES = [1, 2, 4, 8, 16];
const MIN_MB_PER_CORE = 2048;
const MAX_MB_PER_CORE = 8192;
const DEFAULT_TIMEOUT = 60;

export function normalizeSize(size: unknown): { cores: number; memoryMb: number } {
  if (size === undefined || size === null) return SIZES.micro;
  if (typeof size === 'string') {
    const named = SIZES[size];
    if (!named) throw new Error(`unknown size "${size}" (expected ${Object.keys(SIZES).join(', ')})`);
    return named;
  }
  if (typeof size !== 'object') throw new Error('size must be a name or { cores, memory_mb }');
  const { cores: rawCores = 1, memory_mb: rawMemory } = size as { cores?: unknown; memory_mb?: unknown };
  if (typeof rawCores !== 'number' || !Number.isFinite(rawCores)) throw new Error('size.cores must be a number');
  const cores = CORES.reduce((best, c) => (Math.abs(c - rawCores) < Math.abs(best - rawCores) ? c : best));
  const memory = rawMemory ?? cores * MIN_MB_PER_CORE;
  if (typeof memory !== 'number' || !Number.isFinite(memory)) throw new Error('size.memory_mb must be a number');
  const memoryMb = Math.round(Math.min(Math.max(memory, cores * MIN_MB_PER_CORE), cores * MAX_MB_PER_CORE));
  return { cores, memoryMb };
}

type Raw = Record<string, unknown>;

function merge(base: Raw, over: Raw): Raw {
  return { ...base, ...over, env: { ...(base.env as object), ...(over.env as object) } };
}

function load(file: string, read: (file: string) => string | null, seen: string[]): Raw {
  if (file.includes('/') || file.includes('\\')) throw new Error(`"${file}": config files must sit directly in .ponton/`);
  if (seen.includes(file)) throw new Error(`config "extends" cycle: ${[...seen, file].join(' -> ')}`);
  const text = read(file);
  if (text === null) {
    if (seen.length) throw new Error(`${seen.at(-1)} extends ${file}, which does not exist`);
    return {};
  }
  let raw: Raw;
  try {
    raw = JSON.parse(text);
  } catch (err) {
    throw new Error(`${file}: ${(err as Error).message}`);
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new Error(`${file}: must be a JSON object`);
  const { extends: parent, ...own } = raw;
  if (parent === undefined) return own;
  if (typeof parent !== 'string') throw new Error(`${file}: "extends" must be a filename`);
  return merge(load(parent, read, [...seen, file]), own);
}

export function resolveConfig(job: string, read: (file: string) => string | null): JobConfig {
  const raw = merge(load('base.config.json', read, []), load(`${job}.config.json`, read, []));

  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw.env as object)) {
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) throw new Error(`invalid env name "${key}"`);
    env[key] = String(value);
  }
  for (const key of ['label', 'image', 'dockerfile'] as const) {
    if (raw[key] !== undefined && typeof raw[key] !== 'string') throw new Error(`"${key}" must be a string`);
  }
  if (typeof raw.dockerfile === 'string' && (raw.dockerfile.startsWith('/') || raw.dockerfile.split(/[\\/]/).includes('..'))) {
    throw new Error('"dockerfile" must be a path inside the repo');
  }
  const timeout = raw.timeout ?? DEFAULT_TIMEOUT;
  if (typeof timeout !== 'number' || !(timeout > 0)) throw new Error('"timeout" must be a positive number of minutes');

  return {
    label: raw.label as string | undefined,
    image: raw.image as string | undefined,
    dockerfile: raw.dockerfile as string | undefined,
    ...normalizeSize(raw.size),
    env,
    timeout,
  };
}

export function jobName(file: string): { name: string; label: string } {
  const name = file.replace(JOB_FILE, '');
  const words = name.replace(/[-_]+/g, ' ').trim();
  return { name, label: words.charAt(0).toUpperCase() + words.slice(1) };
}
