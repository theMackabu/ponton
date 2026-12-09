import { writeSummary } from './github.ts'

const API = process.env.PONTON_API_URL
const TOKEN = process.env.PONTON_JOB_TOKEN

export const mode: 'server' | 'github' | 'console' =
  API && TOKEN
    ? 'server'
    : process.env.GITHUB_ACTIONS === 'true'
      ? 'github'
      : 'console'

const pending = new Set<Promise<void>>()
let lastReport: Promise<void> = Promise.resolve()

export async function api<T = unknown>(
  method: string,
  path: string,
  body?: unknown,
): Promise<T> {
  const res = await fetch(API + path, {
    method,
    headers: {
      authorization: `Bearer ${TOKEN}`,
      'content-type': 'application/json',
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  if (!res.ok)
    throw new Error(`${method} ${path} -> ${res.status} ${await res.text()}`)
  return (await res.json()) as T
}

export function background(
  what: string,
  send: () => Promise<unknown>,
): Promise<void> {
  const q = lastReport.then(send).then(
    () => {},
    (e) =>
      console.error(
        `[ponton] ${what} failed: ${e instanceof Error ? e.message : e}`,
      ),
  )
  lastReport = q
  pending.add(q)
  void q.then(() => pending.delete(q))
  return q
}

export async function flush(): Promise<void> {
  while (pending.size) await Promise.all([...pending])
  if (mode === 'github') writeSummary()
}
