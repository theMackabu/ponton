import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync, type StatementSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'

const MIGRATIONS = fileURLToPath(new URL('../migrations', import.meta.url))

export type Status =
  | 'queued'
  | 'running'
  | 'passed'
  | 'failed'
  | 'canceled'
  | 'skipped'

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
  token: string
  startedAt: string | null
  finishedAt: string | null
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
    this.sql.exec(
      'CREATE TABLE IF NOT EXISTS migrations (name TEXT PRIMARY KEY, appliedAt TEXT NOT NULL)',
    )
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
        this.sql
          .prepare('INSERT INTO migrations (name, appliedAt) VALUES (?, ?)')
          .run(file, new Date().toISOString())
        this.sql.exec('COMMIT')
      } catch (err) {
        this.sql.exec('ROLLBACK')
        throw new Error(`migration ${file} failed: ${(err as Error).message}`)
      }
    }
  }

  private prepare(query: string): StatementSync {
    let statement = this.statements.get(query)
    if (!statement)
      this.statements.set(query, (statement = this.sql.prepare(query)))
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

  close() {
    this.statements.clear()
    this.sql.close()
  }
}
