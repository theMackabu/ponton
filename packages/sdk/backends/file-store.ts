import { readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { StoreBackend } from '../backend.ts'

export function fileStore(): StoreBackend {
  const path = process.env.PONTON_LOCAL_STORE ?? join(tmpdir(), 'ponton-local-store.json')
  const read = (): Record<string, unknown> => {
    try {
      return JSON.parse(readFileSync(path, 'utf8'))
    } catch {
      return {}
    }
  }
  return {
    async get<T>(key: string) {
      return (read()[key] as T) ?? null
    },
    async set(key, value) {
      writeFileSync(path, JSON.stringify({ ...read(), [key]: value }))
    },
    async delete(key) {
      const data = read()
      delete data[key]
      writeFileSync(path, JSON.stringify(data))
    },
  }
}
