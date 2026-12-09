import { createHash, createHmac, timingSafeEqual } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { RepoRow } from '../db.ts'
import { HttpError } from '../util.ts'
import { hashToken } from '../vault.ts'
import { adminRoutes } from './admin.ts'
import { hookRoutes } from './hooks.ts'
import { jobRoutes } from './job.ts'
import type { Auth, Ctx, Deps, Route } from './router.ts'

const MAX_BODY = 5 * 1024 * 1024

function safeEqual(a: string, b: string): boolean {
  const hash = (s: string) => createHash('sha256').update(s).digest()
  return timingSafeEqual(hash(a), hash(b))
}

function bearer(req: IncomingMessage): string | null {
  const match = /^Bearer (.+)$/.exec(req.headers.authorization ?? '')
  return match ? match[1] : null
}

async function readBody(req: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > MAX_BODY) throw new HttpError(413, 'request body too large')
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}

function parseBody(raw: Buffer): Record<string, unknown> {
  if (!raw.length) return {}
  let body: unknown
  try {
    body = JSON.parse(raw.toString('utf8'))
  } catch {
    throw new HttpError(400, 'body must be JSON')
  }
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    throw new HttpError(400, 'body must be a JSON object')
  }
  return body as Record<string, unknown>
}

export function createApp(deps: Deps, opts: { token?: string }) {
  const { db, vault } = deps
  const routes: Route[] = [
    ['GET', /^\/health$/, 'none', () => ({ ok: true })],
    ...adminRoutes(deps),
    ...hookRoutes(deps),
    ...jobRoutes(deps),
  ]

  function authorize(auth: Auth, ctx: Ctx) {
    const token = bearer(ctx.req)
    const admin = () => {
      if (opts.token && !(token && safeEqual(token, opts.token))) throw new HttpError(401, 'missing or wrong token')
    }
    if (auth === 'admin') admin()
    if (auth === 'job') {
      const job = token
        ? db.get<Ctx['job']>(
            `SELECT jobs.*, runs.repo FROM jobs JOIN runs ON runs.id = jobs.runId
             WHERE jobs.token = ? AND jobs.status = 'running'`,
            hashToken(token),
          )
        : undefined
      if (!job) throw new HttpError(401, 'not a running job')
      ctx.job = job
    }
    if (auth === 'hook') {
      const repo = db.get<RepoRow>('SELECT * FROM repos WHERE name = ?', ctx.params[0])
      if (!repo?.webhookSecret) return admin()
      const expected = createHmac('sha256', vault.decrypt(repo.webhookSecret)).update(ctx.raw).digest('hex')
      const given = String(ctx.req.headers['x-hub-signature-256'] ?? ctx.req.headers['x-gitea-signature'] ?? '')
      if (!safeEqual(given.replace(/^sha256=/, ''), expected)) throw new HttpError(401, 'bad webhook signature')
    }
  }

  return async (req: IncomingMessage, res: ServerResponse) => {
    try {
      const url = new URL(req.url ?? '/', 'http://localhost')
      for (const [method, pattern, auth, handler] of routes) {
        const match = req.method === method && pattern.exec(url.pathname)
        if (!match) continue
        const raw = method === 'GET' ? Buffer.alloc(0) : await readBody(req)
        const ctx = { req, res, url, params: match.slice(1).map(decodeURIComponent), raw, body: parseBody(raw) } as Ctx
        authorize(auth, ctx)
        const result = await handler(ctx)
        if (!res.headersSent) {
          res.writeHead(200, { 'content-type': 'application/json' })
          res.end(JSON.stringify(result ?? null))
        }
        return
      }
      throw new HttpError(404, 'not found')
    } catch (err) {
      const status = err instanceof HttpError ? err.status : err instanceof URIError ? 400 : 500
      if (status === 500) console.error(err)
      if (res.headersSent) return void res.end()
      res.writeHead(status, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ error: (err as Error).message }))
    }
  }
}
