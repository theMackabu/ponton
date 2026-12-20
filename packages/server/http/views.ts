import type { JobConfig } from '../config.ts'
import type { AnnotationRow, Db, GaugeRow, JobRow, RepoRow, RunRow, Status, StepRow } from '../db.ts'
import { HttpError } from '../util.ts'

const JOB_COLUMNS = 'id, runId, name, label, file, status, exitCode, error, config, inputs, startedAt, finishedAt'

export interface JobView extends Omit<JobRow, 'token' | 'config' | 'inputs'> {
  config: Partial<JobConfig>
  inputs: Record<string, string>
  steps: StepRow[]
}

export interface RunView extends RunRow {
  jobs: JobView[]
  gauges: GaugeRow[]
  annotations: AnnotationRow[]
}

export interface RepoView {
  name: string
  url: string
  createdAt: string
  hasWebhookSecret: number
}

export interface BranchView {
  branch: string
  runId: number
  sha: string
  status: Status
  message: string | null
  createdAt: string
  finishedAt: string | null
}

export interface LogEnd {
  status: Status
  exitCode: number | null
}

export function views(db: Db) {
  const job = (row: Omit<JobRow, 'token'>): JobView => ({
    ...row,
    config: JSON.parse(row.config),
    inputs: JSON.parse(row.inputs),
    steps: db.all<StepRow>(
      'SELECT label, command, exitCode, durationMs, startedAt FROM steps WHERE jobId = ? ORDER BY id',
      row.id,
    ),
  })

  return {
    job,
    run: (row: RunRow): RunView => ({
      ...row,
      jobs: db.all<JobRow>(`SELECT ${JOB_COLUMNS} FROM jobs WHERE runId = ? ORDER BY id`, row.id).map(job),
      gauges: db.all<GaugeRow>('SELECT * FROM gauges WHERE runId = ? ORDER BY name, jobId', row.id),
      annotations: db.all<AnnotationRow>('SELECT * FROM annotations WHERE runId = ? ORDER BY id', row.id),
    }),
    getJob(id: string): Omit<JobRow, 'token'> {
      const row = db.get<JobRow>(`SELECT ${JOB_COLUMNS} FROM jobs WHERE id = ?`, Number(id))
      if (!row) throw new HttpError(404, `unknown job ${id}`)
      return row
    },
    getRun(id: string): RunRow {
      const row = db.get<RunRow>('SELECT * FROM runs WHERE id = ?', Number(id))
      if (!row) throw new HttpError(404, `unknown run ${id}`)
      return row
    },
    getRepo(name: string): RepoRow {
      const row = db.get<RepoRow>('SELECT * FROM repos WHERE name = ?', name)
      if (!row) throw new HttpError(404, `unknown repo "${name}"`)
      return row
    },
  }
}
