import { readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { formatValue } from '../sdk/format.ts'
import { Gauge, Icons } from '../sdk/index.ts'

export function sizeOf(path: string): number {
  const stat = statSync(path)
  if (!stat.isDirectory()) return stat.size
  return readdirSync(path).reduce((total, entry) => total + sizeOf(join(path, entry)), 0)
}

export interface BundleSizeOptions {
  path: string | string[]
  limit?: number
  gauge?: string
}

export async function bundleSize(options: BundleSizeOptions): Promise<number> {
  const paths = Array.isArray(options.path) ? options.path : [options.path]
  const bytes = paths.reduce((total, path) => total + sizeOf(path), 0)
  const over = options.limit !== undefined && bytes > options.limit

  await new Gauge(options.gauge ?? 'Bundle size', { type: 'bytes', icon: Icons.Scale }).track({
    value: bytes,
    max: options.limit,
    color: over ? 'red' : 'green',
  })
  console.log(`${paths.join(', ')}: ${formatValue('bytes', bytes)}`)
  if (over) {
    throw new Error(`bundle is ${formatValue('bytes', bytes)}, over the ${formatValue('bytes', options.limit!)} limit`)
  }
  return bytes
}
