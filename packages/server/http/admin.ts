import { rm } from 'node:fs/promises'
import type { RunRow } from '../db.ts'
import type { LogLine } from '../scheduler.ts'
import { HttpError, now } from '../util.ts'
import { optString, type Deps, type Route } from './router.ts'
import { views, type BranchView, type LogEnd, type RepoView } from './views.ts'

function jobNames(value: unknown): string[] | undefined {
  if (value === undefined || value === null) return undefined
  if (!Array.isArray(value) || !value.every((name) => typeof name === 'string')) {
    throw new HttpError(400, '"jobs" must be a list of job names')
  }
  return value
}

function inputValues(value: unknown): Record<string, string> | undefined {
  if (value === undefined || value === null) return undefined
  const entries = typeof value === 'object' && !Array.isArray(value) ? Object.entries(value) : null
  if (!entries || !entries.every(([, v]) => typeof v === 'string')) {
    throw new HttpError(400, '"inputs" must be an object of strings')
  }
  return Object.fromEntries(entries) as Record<string, string>
}

export function adminRoutes({ db, scheduler, vault }: Deps): Route[] {
  const view = views(db)

  const repos: Route[] = [
    [
      'GET',
      /^\/api\/repos$/,
      'admin',
      () =>
        db.all<RepoView>(
          'SELECT name, url, createdAt, webhookSecret IS NOT NULL AS hasWebhookSecret FROM repos ORDER BY name',
        ),
    ],
    [
      'POST',
      /^\/api\/repos$/,
      'admin',
      ({ body }) => {
        const { name, url } = body
        if (typeof name !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(name)) {
          throw new HttpError(400, '"name" must be letters, digits, dots, dashes or underscores')
        }
        if (typeof url !== 'string' || !url || url.startsWith('-')) {
          throw new HttpError(400, '"url" must be a git URL or path')
        }
        const webhookSecret = optString(body.webhookSecret, 'webhookSecret')
        db.run(
          `INSERT INTO repos (name, url, webhookSecret, createdAt) VALUES (?, ?, ?, ?)
           ON CONFLICT (name) DO UPDATE SET url = excluded.url, webhookSecret = excluded.webhookSecret`,
          name,
          url,
          webhookSecret === null ? null : vault.encrypt(webhookSecret),
          now(),
        )
        return { name, url }
      },
    ],
    [
      'DELETE',
      /^\/api\/repos\/([^/]+)$/,
      'admin',
      async ({ params }) => {
        const { name } = view.getRepo(params[0])
        db.run('DELETE FROM repos WHERE name = ?', name)
        db.run('DELETE FROM secrets WHERE repo = ?', name)
        db.run('DELETE FROM store WHERE repo = ?', name)
        await rm(scheduler.mirrorPath(name), { recursive: true, force: true })
        return { deleted: name }
      },
    ],
  ]

  const secrets: Route[] = [
    [
      'GET',
      /^\/api\/repos\/([^/]+)\/secrets$/,
      'admin',
      ({ params }) =>
        db
          .all<{ key: string }>('SELECT key FROM secrets WHERE repo = ? ORDER BY key', view.getRepo(params[0]).name)
          .map((secret) => secret.key),
    ],
    [
      'PUT',
      /^\/api\/repos\/([^/]+)\/secrets\/([^/]+)$/,
      'admin',
      ({ params, body }) => {
        const [name, key] = [view.getRepo(params[0]).name, params[1]]
        if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) {
          throw new HttpError(400, 'secret names must be valid environment variable names')
        }
        if (key.startsWith('PONTON_') || key === 'CI') {
          throw new HttpError(400, 'names starting with PONTON_ are reserved')
        }
        if (typeof body.value !== 'string') throw new HttpError(400, '"value" must be a string')
        db.run(
          'INSERT INTO secrets (repo, key, value) VALUES (?, ?, ?) ON CONFLICT (repo, key) DO UPDATE SET value = excluded.value',
          name,
          key,
          vault.encrypt(body.value),
        )
        return { key }
      },
    ],
    [
      'DELETE',
      /^\/api\/repos\/([^/]+)\/secrets\/([^/]+)$/,
      'admin',
      ({ params }) => {
        db.run('DELETE FROM secrets WHERE repo = ? AND key = ?', view.getRepo(params[0]).name, params[1])
        return { deleted: params[1] }
      },
    ],
  ]

  const runs: Route[] = [
    [
      'GET',
      /^\/api\/repos\/([^/]+)\/branches$/,
      'admin',
      ({ params }) =>
        db.all<BranchView>(
          `SELECT branch, id AS runId, sha, status, message, createdAt, finishedAt FROM runs
           WHERE id IN (SELECT MAX(id) FROM runs WHERE repo = ? GROUP BY branch) ORDER BY id DESC`,
          view.getRepo(params[0]).name,
        ),
    ],
    [
      'GET',
      /^\/api\/repos\/([^/]+)\/branches\/(.+)$/,
      'admin',
      ({ params }) => {
        const run = db.get<RunRow>(
          'SELECT * FROM runs WHERE repo = ? AND branch = ? ORDER BY id DESC LIMIT 1',
          view.getRepo(params[0]).name,
          params[1],
        )
        if (!run) throw new HttpError(404, `no runs for branch "${params[1]}"`)
        return view.run(run)
      },
    ],
    [
      'POST',
      /^\/api\/repos\/([^/]+)\/runs$/,
      'admin',
      async ({ params, body }) =>
        view.run(
          await scheduler.trigger(params[0], {
            branch: body.branch as string,
            sha: optString(body.sha, 'sha') ?? undefined,
            trigger: 'api',
            jobs: jobNames(body.jobs),
            inputs: inputValues(body.inputs),
          }),
        ),
    ],
    [
      'GET',
      /^\/api\/runs$/,
      'admin',
      ({ url }) => {
        const limit = Math.min(Math.max(Number(url.searchParams.get('limit')) || 30, 1), 500)
        return db.all<RunRow>(
          'SELECT * FROM runs WHERE (?1 IS NULL OR repo = ?1) AND (?2 IS NULL OR branch = ?2) ORDER BY id DESC LIMIT ?3',
          url.searchParams.get('repo'),
          url.searchParams.get('branch'),
          limit,
        )
      },
    ],
    ['GET', /^\/api\/runs\/(\d+)$/, 'admin', ({ params }) => view.run(view.getRun(params[0]))],
    [
      'POST',
      /^\/api\/runs\/(\d+)\/cancel$/,
      'admin',
      ({ params }) => {
        scheduler.cancelRun(view.getRun(params[0]).id)
        return view.run(view.getRun(params[0]))
      },
    ],
  ]

  const jobs: Route[] = [
    ['GET', /^\/api\/jobs\/(\d+)$/, 'admin', ({ params }) => view.job(view.getJob(params[0]))],
    [
      'GET',
      /^\/api\/jobs\/(\d+)\/logs$/,
      'admin',
      ({ params, url, req, res }) => {
        const id = view.getJob(params[0]).id
        const state = () => db.get<LogEnd>('SELECT status, exitCode FROM jobs WHERE id = ?', id)!
        const after = Number(url.searchParams.get('after')) || 0
        const lines = db.all<LogLine>(
          'SELECT seq, ts, stream, text FROM logs WHERE jobId = ? AND seq > ? ORDER BY seq',
          id,
          after,
        )

        if (!url.searchParams.has('follow')) {
          if (url.searchParams.get('format') === 'json') return lines
          res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' })
          res.end(lines.map((line) => `${line.text}\n`).join(''))
          return
        }

        res.writeHead(200, {
          'content-type': 'text/event-stream',
          'cache-control': 'no-cache',
          connection: 'keep-alive',
        })
        const send = ({ seq, ts, stream, text }: LogLine) =>
          res.write(`id: ${seq}\ndata: ${JSON.stringify({ seq, ts, stream, text })}\n\n`)
        const stop = () => {
          scheduler.events.off(`log:${id}`, send)
          scheduler.events.off(`end:${id}`, end)
        }
        const end = () => {
          res.end(`event: end\ndata: ${JSON.stringify(state())}\n\n`)
          stop()
        }
        lines.forEach(send)
        const { status } = state()
        if (status !== 'queued' && status !== 'running') return end()
        scheduler.events.on(`log:${id}`, send)
        scheduler.events.on(`end:${id}`, end)
        req.on('close', stop)
      },
    ],
  ]

  return [...repos, ...secrets, ...runs, ...jobs]
}
