import { backend } from './backend.ts'

export const store = {
  get<T = unknown>(key: string): Promise<T | null> {
    return backend.store.get<T>(key)
  },
  set(key: string, value: unknown): Promise<void> {
    return backend.store.set(key, value)
  },
  delete(key: string): Promise<void> {
    return backend.store.delete(key)
  },
}
