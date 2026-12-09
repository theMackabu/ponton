import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Db, JobRow } from '../db.ts'
import type { Scheduler } from '../scheduler.ts'
import { HttpError } from '../util.ts'
import type { Vault } from '../vault.ts'

export interface Deps {
  db: Db
  scheduler: Scheduler
  vault: Vault
}

export interface Ctx {
  req: IncomingMessage
  res: ServerResponse
  url: URL
  params: string[]
  raw: Buffer
  body: Record<string, unknown>
  job: JobRow & { repo: string }
}

export type Auth = 'none' | 'admin' | 'job' | 'hook'
export type Route = [method: string, pattern: RegExp, auth: Auth, handler: (ctx: Ctx) => unknown]

export function optString(value: unknown, name: string): string | null {
  if (value === undefined || value === null) return null
  if (typeof value !== 'string') throw new HttpError(400, `"${name}" must be a string`)
  return value
}

export function optNumber(value: unknown, name: string): number | null {
  if (value === undefined || value === null) return null
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new HttpError(400, `"${name}" must be a number`)
  return value
}

export function optInt(value: unknown, name: string): number | null {
  if (value === undefined || value === null) return null
  if (typeof value !== 'number' || !Number.isInteger(value)) throw new HttpError(400, `"${name}" must be an integer`)
  return value
}

export function oneOf<T extends string>(value: unknown, name: string, allowed: readonly T[], fallback: T): T {
  if (value === undefined || value === null) return fallback
  if (!allowed.includes(value as T)) throw new HttpError(400, `"${name}" must be one of ${allowed.join(', ')}`)
  return value as T
}
