import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { RepoView } from '../../server/http/views.ts'
import { fail, flags, need, USAGE } from '../args.ts'
import { api, enc, TOKEN, URL_BASE } from '../client.ts'
import { table } from '../output.ts'

export async function repo([action, name, url]: string[]) {
  if (action === 'add') {
    const location = existsSync(need(url, 'git-url-or-path')) ? resolve(url) : url
    await api('POST', '/api/repos', {
      name: need(name, 'name'),
      url: location,
      webhookSecret: flags['webhook-secret'],
    })
    console.log(`Added ${name} -> ${location}`)
  } else if (action === 'ls' || action === undefined) {
    const repos = await api<RepoView[]>('GET', '/api/repos')
    table(repos.map((r) => [r.name, r.url, r.hasWebhookSecret ? '(webhook secret set)' : '']))
  } else if (action === 'rm') {
    await api('DELETE', `/api/repos/${enc(need(name, 'name'))}`)
    console.log(`Removed ${name}`)
  } else fail(USAGE)
}

export async function secret([action, repoName, key, value]: string[]) {
  const base = `/api/repos/${enc(need(repoName, 'repo'))}/secrets`
  if (action === 'set') {
    const text = value ?? readFileSync(0, 'utf8').replace(/\r?\n$/, '')
    await api('PUT', `${base}/${enc(need(key, 'KEY'))}`, { value: text })
    console.log(`Set ${key}`)
  } else if (action === 'ls') {
    for (const name of await api<string[]>('GET', base)) console.log(name)
  } else if (action === 'rm') {
    await api('DELETE', `${base}/${enc(need(key, 'KEY'))}`)
    console.log(`Removed ${key}`)
  } else fail(USAGE)
}

export function hook([name]: string[]) {
  const auth = TOKEN ? ` -H "authorization: Bearer $PONTON_TOKEN"` : ''
  console.log(`#!/bin/sh
while read old new ref; do
  case "$ref" in refs/heads/*)
    curl -fsS -X POST "${URL_BASE}/hooks/push/${need(name, 'name')}"${auth} \\
      -H 'content-type: application/json' \\
      -d "{\\"ref\\":\\"$ref\\",\\"after\\":\\"$new\\"}" >/dev/null || echo "ponton: could not notify server" ;;
  esac
done`)
}
