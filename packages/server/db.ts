import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync, type StatementSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import type { GaugeDisplay, GaugeState, GaugeType } from '../sdk/format.ts'
import type { Level } from '../sdk/levels.ts'

const MIGRATIONS = fileURLToPath(new URL('./migrations', import.meta.url))

export type Status = 'queued' | 'running' | 'passed' | 'failed' | 'canceled' | 'skipped'

export interface RepoRow {
  name: string
  url: string
  webhookSecret: string | null
  createdAt: string
}

export interface RunRow {
  id: number
  repo: string
  branch: string
  sha: string
  message: string | null
  status: Status
  trigger: string
  createdAt: string
  startedAt: string | null
  finishedAt: string | null
}

export interface JobRow {
  id: number
  runId: number
  name: string
  label: string
  file: string
  status: Status
  exitCode: number | null
  error: string | null
  config: string
  inputs: string
  token: string
  startedAt: string | null
  finishedAt: string | null
}

export interface StepRow {
  label: string | null
  command: string
  exitCode: number
  durationMs: number
  startedAt: string
}

export interface GaugeRow {
  runId: number
  name: string
  jobId: number
  type: GaugeType
  value: number | null
  unit: string | null
  max: number | null
  previous: number | null
  state: GaugeState | null
  display: GaugeDisplay
  label: string | null
  description: string | null
  href: string | null
  color: string | null
  icon: string | null
  updatedAt: string
}

export interface AnnotationRow {
  id: number
  runId: number
  jobId: number
  kind: 'code' | 'link' | 'attachment'
  level: Level
  label: string | null
  description: string | null
  href: string | null
  filename: string | null
  line: number | null
  endLine: number | null
  color: string | null
  icon: string | null
  createdAt: string
}

type Param = string | number | null

export class Db {
  private sql: DatabaseSync
  private statements = new Map<string, StatementSync>()

  constructor(path: string) {
    this.sql = new DatabaseSync(path)
    this.sql.exec('PRAGMA journal_mode = WAL')
    this.migrate()
  }

  private migrate() {
    this.sql.exec('CREATE TABLE IF NOT EXISTS migrations (name TEXT PRIMARY KEY, appliedAt TEXT NOT NULL)')
    const applied = new Set(
      this.sql
        .prepare('SELECT name FROM migrations')
        .all()
        .map((row) => row.name),
    )
    const files = readdirSync(MIGRATIONS)
      .filter((f) => /^\d{4}_.+\.sql$/.test(f))
      .sort()
    for (const file of files) {
      if (applied.has(file)) continue
      this.sql.exec('BEGIN')
      try {
        this.sql.exec(readFileSync(join(MIGRATIONS, file), 'utf8'))
        this.sql.prepare('INSERT INTO migrations (name, appliedAt) VALUES (?, ?)').run(file, new Date().toISOString())
        this.sql.exec('COMMIT')
      } catch (err) {
        this.sql.exec('ROLLBACK')
        throw new Error(`migration ${file} failed: ${(err as Error).message}`)
      }
    }
  }

  private prepare(query: string): StatementSync {
    let statement = this.statements.get(query)
    if (!statement) this.statements.set(query, (statement = this.sql.prepare(query)))
    return statement
  }

  all<T>(query: string, ...params: Param[]): T[] {
    return this.prepare(query).all(...params) as T[]
  }

  get<T>(query: string, ...params: Param[]): T | undefined {
    return this.prepare(query).get(...params) as T | undefined
  }

  run(query: string, ...params: Param[]): number {
    return Number(this.prepare(query).run(...params).lastInsertRowid)
  }

  transaction(fn: () => void) {
    this.sql.exec('BEGIN')
    try {
      fn()
      this.sql.exec('COMMIT')
    } catch (err) {
      this.sql.exec('ROLLBACK')
      throw err
    }
  }

  close() {
    this.statements.clear()
    this.sql.close()
  }
}
