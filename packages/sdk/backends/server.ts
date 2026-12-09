import type { Backend } from '../backend.ts'

export function serverBackend(url: string, token: string): Backend {
  const pending = new Set<Promise<void>>()
  let last: Promise<void> = Promise.resolve()

  async function api<T = unknown>(method: string, path: string, body?: unknown): Promise<T> {
    const res = await fetch(url + path, {
      method,
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    if (!res.ok) throw new Error(`${method} ${path} -> ${res.status} ${await res.text()}`)
    return (await res.json()) as T
  }

  function report(what: string, send: () => Promise<unknown>): Promise<void> {
    const queued = last.then(send).then(
      () => {},
      (err) => console.error(`[ponton] ${what} failed: ${err instanceof Error ? err.message : err}`),
    )
    last = queued
    pending.add(queued)
    void queued.then(() => pending.delete(queued))
    return queued
  }

  const key = (name: string) => `/job/store/${encodeURIComponent(name)}`

  return {
    beginStep(command, label) {
      console.log(label ? `\n▸ ${label}\n$ ${command}` : `\n$ ${command}`)
    },
    endStep(step) {
      report('step report', () => api('POST', '/job/steps', step))
    },
    annotate(annotation) {
      return report('annotate', () => api('POST', '/job/annotations', annotation))
    },
    gauge(name, props) {
      return report('gauge update', () => api('PUT', `/job/gauges/${encodeURIComponent(name)}`, props))
    },
    store: {
      async get<T>(name: string) {
        return (await api<{ value: T | null }>('GET', key(name))).value
      },
      async set(name, value) {
        await api('PUT', key(name), { value })
      },
      async delete(name) {
        await api('DELETE', key(name))
      },
    },
    async flush() {
      while (pending.size) await Promise.all([...pending])
    },
  }
}
