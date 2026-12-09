import { availableParallelism, homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { fail, flags } from '../args.ts'
import { TOKEN } from '../client.ts'

export async function serve() {
  const { startServer } = await import('../../server/index.ts')
  const executor = flags.executor ?? process.env.PONTON_EXECUTOR ?? 'docker'
  if (executor !== 'docker' && executor !== 'host') fail('--executor must be docker or host')
  const retentionDays = Number(flags.retention ?? process.env.PONTON_RETENTION ?? 30)
  if (!Number.isFinite(retentionDays) || retentionDays < 0)
    fail('--retention must be a number of days (0 keeps everything)')

  const host = flags.host ?? '127.0.0.1'
  const server = await startServer({
    port: Number(flags.port ?? process.env.PORT ?? 7878),
    host,
    dataDir: resolve(flags.data ?? process.env.PONTON_DATA ?? join(homedir(), '.ponton')),
    executor,
    concurrency: Number(flags.concurrency ?? availableParallelism()),
    defaultImage: flags.image ?? process.env.PONTON_IMAGE ?? 'node:26',
    retentionDays,
    token: TOKEN,
    jobApiUrl: process.env.PONTON_JOB_API_URL,
  }).catch((err: Error) => fail(err.message))

  const where = server.executor === 'docker' ? 'in Docker' : 'on this host'
  console.log(`ponton listening on http://${host}:${server.port} (jobs run ${where})`)
  if (!TOKEN) console.log('PONTON_TOKEN is not set: the API is open to anything that can reach this address.')

  let closing = false
  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.on(signal, async () => {
      if (closing) process.exit(1)
      closing = true
      console.log('\nStopping running jobs...')
      await server.close()
      process.exit(0)
    })
  }
}
