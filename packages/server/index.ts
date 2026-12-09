import { mkdirSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { Db } from './db.ts'
import { dockerExecutor, hostExecutor } from './executor.ts'
import { createApp } from './http/app.ts'
import { lockDataDir } from './lock.ts'
import { Scheduler } from './scheduler.ts'
import { Vault } from './vault.ts'

const PRUNE_INTERVAL = 60 * 60 * 1000

export interface ServerOptions {
  port: number
  host: string
  dataDir: string
  executor: 'docker' | 'host'
  concurrency: number
  defaultImage: string
  retentionDays: number
  token?: string
  jobApiUrl?: string
}

function encryptStored(db: Db, vault: Vault) {
  const secrets = db.all<{ repo: string; key: string; value: string }>('SELECT repo, key, value FROM secrets')
  for (const { repo, key, value } of secrets) {
    if (vault.isEncrypted(value)) continue
    db.run('UPDATE secrets SET value = ? WHERE repo = ? AND key = ?', vault.encrypt(value), repo, key)
  }
  const repos = db.all<{ name: string; webhookSecret: string }>(
    'SELECT name, webhookSecret FROM repos WHERE webhookSecret IS NOT NULL',
  )
  for (const { name, webhookSecret } of repos) {
    if (vault.isEncrypted(webhookSecret)) continue
    db.run('UPDATE repos SET webhookSecret = ? WHERE name = ?', vault.encrypt(webhookSecret), name)
  }
}

export async function startServer(opts: ServerOptions) {
  mkdirSync(opts.dataDir, { recursive: true })
  const unlock = lockDataDir(opts.dataDir)
  try {
    return await start(opts, unlock)
  } catch (err) {
    unlock()
    throw err
  }
}

async function start(opts: ServerOptions, unlock: () => void) {
  const executor = opts.executor === 'docker' ? await dockerExecutor() : hostExecutor()
  const db = new Db(join(opts.dataDir, 'ponton.db'))
  const vault = new Vault(opts.dataDir)
  encryptStored(db, vault)

  let port = opts.port
  const scheduler = new Scheduler(db, executor, vault, {
    dataDir: opts.dataDir,
    concurrency: opts.concurrency,
    defaultImage: opts.defaultImage,
    jobApiUrl: () => opts.jobApiUrl ?? `http://${executor.apiHost}:${port}`,
  })
  scheduler.recover()
  await scheduler.clearWorkDir()

  const prune = () => scheduler.prune(opts.retentionDays).catch((err) => console.error('prune failed:', err))
  await prune()
  const pruning = setInterval(prune, PRUNE_INTERVAL)
  pruning.unref()

  const server = createServer(createApp({ db, scheduler, vault }, { token: opts.token }))
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(opts.port, opts.host, resolve)
  })
  port = (server.address() as AddressInfo).port

  return {
    port,
    executor: executor.kind,
    prune: (days: number) => scheduler.prune(days),
    async close() {
      clearInterval(pruning)
      server.close()
      server.closeAllConnections()
      await scheduler.shutdown()
      db.close()
      unlock()
    },
  }
}
