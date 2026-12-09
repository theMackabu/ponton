import type { LogEnd } from '../server/http/views.ts'
import { fail } from './args.ts'

export const URL_BASE = (process.env.PONTON_URL ?? 'http://127.0.0.1:7878').replace(/\/$/, '')
export const TOKEN = process.env.PONTON_TOKEN

export const enc = encodeURIComponent

export async function request(method: string, path: string, body?: unknown): Promise<Response> {
  let res: Response
  try {
    res = await fetch(URL_BASE + path, {
      method,
      headers: { 'content-type': 'application/json', ...(TOKEN ? { authorization: `Bearer ${TOKEN}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch {
    fail(`cannot reach the server at ${URL_BASE} (is \`ponton serve\` running?)`)
  }
  if (!res.ok) {
    const text = await res.text()
    let message = text
    try {
      message = (JSON.parse(text) as { error: string }).error
    } catch {}
    fail(`error: ${message}`)
  }
  return res
}

export async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  return (await request(method, path, body)).json() as Promise<T>
}

export async function followLogs(jobId: string): Promise<LogEnd | undefined> {
  const res = await request('GET', `/api/jobs/${jobId}/logs?follow`)
  let buffer = ''
  for await (const chunk of res.body!.pipeThrough(new TextDecoderStream())) {
    buffer += chunk
    let index: number
    while ((index = buffer.indexOf('\n\n')) >= 0) {
      const event = buffer.slice(0, index)
      buffer = buffer.slice(index + 2)
      const data = /^data: (.*)$/m.exec(event)?.[1]
      if (!data) continue
      if (event.startsWith('event: end')) return JSON.parse(data) as LogEnd
      console.log((JSON.parse(data) as { text: string }).text)
    }
  }
}
