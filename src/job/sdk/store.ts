import { readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { api, mode } from './client.ts'

const localStorePath =
  process.env.PONTON_LOCAL_STORE ?? join(tmpdir(), 'ponton-local-store.json')

function readLocal(): Record<string, unknown> {
  try {
    return JSON.parse(readFileSync(localStorePath, 'utf8'))
  } catch {
    return {}
  }
}

export const store = {
  async get<T = unknown>(key: string): Promise<T | null> {
    if (mode !== 'server') return (readLocal()[key] as T) ?? null
    return (
      await api<{ value: T | null }>(
        'GET',
        `/job/store/${encodeURIComponent(key)}`,
      )
    ).value
  },
  async set(key: string, value: unknown): Promise<void> {
    if (mode !== 'server') {
      writeFileSync(
        localStorePath,
        JSON.stringify({ ...readLocal(), [key]: value }),
      )
      return
    }
    await api('PUT', `/job/store/${encodeURIComponent(key)}`, { value })
  },
  async delete(key: string): Promise<void> {
    if (mode !== 'server') {
      const data = readLocal()
      delete data[key]
      writeFileSync(localStorePath, JSON.stringify(data))
      return
    }
    await api('DELETE', `/job/store/${encodeURIComponent(key)}`)
  },
}
