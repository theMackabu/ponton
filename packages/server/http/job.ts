import { GaugeDisplays, GaugeStates, GaugeTypes, type GaugeState } from '../../sdk/format.ts'
import { Levels } from '../../sdk/levels.ts'
import { HttpError, now } from '../util.ts'
import { oneOf, optInt, optNumber, optString, type Deps, type Route } from './router.ts'

export function jobRoutes({ db }: Deps): Route[] {
  return [
    [
      'POST',
      /^\/job\/annotations$/,
      'job',
      ({ job, body }) => {
        const label = optString(body.label, 'label')
        const description = optString(body.description, 'description')
        const href = optString(body.href, 'href')
        const filename = optString(body.filename, 'filename')
        if (!label && !description && !href) {
          throw new HttpError(400, 'an annotation needs a label, description or href')
        }
        const kind = filename ? 'code' : href ? 'link' : 'attachment'
        const level = oneOf(body.level, 'level', Levels, 'notice')
        const id = db.run(
          `INSERT INTO annotations (runId, jobId, kind, level, label, description, href, filename, line, endLine, color, icon, createdAt)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          job.runId,
          job.id,
          kind,
          level,
          label,
          description,
          href,
          filename,
          optInt(body.line, 'line'),
          optInt(body.endLine, 'endLine'),
          optString(body.color, 'color'),
          optString(body.icon, 'icon'),
          now(),
        )
        return { id, kind, level }
      },
    ],
    [
      'PUT',
      /^\/job\/gauges\/([^/]+)$/,
      'job',
      ({ job, params, body }) => {
        const type = oneOf(body.type, 'type', GaugeTypes, 'percent')
        const display = oneOf(body.display, 'display', GaugeDisplays, 'table')
        const value = optNumber(body.value, 'value')
        if (type === 'percent' && value !== null && !(value >= 0 && value <= 1)) {
          throw new HttpError(400, '"value" must be between 0 and 1 for a percent gauge')
        }
        const state = optString(body.state, 'state')
        if (state !== null && !GaugeStates.includes(state as GaugeState)) {
          throw new HttpError(400, `"state" must be one of ${GaugeStates.join(', ')}`)
        }
        if (type === 'status' && state === null) throw new HttpError(400, 'a status gauge needs a "state"')
        db.run(
          `INSERT INTO gauges (runId, name, jobId, type, value, unit, max, previous, state, display, label, description, href, color, icon, updatedAt)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT (runId, name) DO UPDATE SET jobId = excluded.jobId, type = excluded.type, value = excluded.value,
             unit = excluded.unit, max = excluded.max, previous = excluded.previous, state = excluded.state,
             display = excluded.display, label = excluded.label, description = excluded.description, href = excluded.href,
             color = excluded.color, icon = excluded.icon, updatedAt = excluded.updatedAt`,
          job.runId,
          params[0],
          job.id,
          type,
          value,
          optString(body.unit, 'unit'),
          optNumber(body.max, 'max'),
          optNumber(body.previous, 'previous'),
          state,
          display,
          optString(body.label, 'label'),
          optString(body.description, 'description'),
          optString(body.href, 'href'),
          optString(body.color, 'color'),
          optString(body.icon, 'icon'),
          now(),
        )
        return { name: params[0] }
      },
    ],
    [
      'POST',
      /^\/job\/steps$/,
      'job',
      ({ job, body }) => {
        if (typeof body.command !== 'string') throw new HttpError(400, '"command" must be a string')
        db.run(
          'INSERT INTO steps (jobId, label, command, exitCode, durationMs, startedAt) VALUES (?, ?, ?, ?, ?, ?)',
          job.id,
          optString(body.label, 'label'),
          body.command,
          optInt(body.exitCode, 'exitCode') ?? 0,
          optInt(body.durationMs, 'durationMs') ?? 0,
          optString(body.startedAt, 'startedAt') ?? now(),
        )
        return { ok: true }
      },
    ],
    [
      'GET',
      /^\/job\/store\/(.+)$/,
      'job',
      ({ job, params }) => {
        const row = db.get<{ value: string }>('SELECT value FROM store WHERE repo = ? AND key = ?', job.repo, params[0])
        return { value: row ? JSON.parse(row.value) : null }
      },
    ],
    [
      'PUT',
      /^\/job\/store\/(.+)$/,
      'job',
      ({ job, params, body }) => {
        if (body.value === undefined) throw new HttpError(400, '"value" is required')
        db.run(
          `INSERT INTO store (repo, key, value, updatedAt) VALUES (?, ?, ?, ?)
           ON CONFLICT (repo, key) DO UPDATE SET value = excluded.value, updatedAt = excluded.updatedAt`,
          job.repo,
          params[0],
          JSON.stringify(body.value),
          now(),
        )
        return { ok: true }
      },
    ],
    [
      'DELETE',
      /^\/job\/store\/(.+)$/,
      'job',
      ({ job, params }) => {
        db.run('DELETE FROM store WHERE repo = ? AND key = ?', job.repo, params[0])
        return { ok: true }
      },
    ],
  ]
}
