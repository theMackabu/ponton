import { parseArgs } from 'node:util'

export const USAGE = `ponton — a small push-triggered CI server

Server
  ponton serve [--port 7878] [--host 127.0.0.1] [--data ~/.ponton]
           [--executor docker|host] [--concurrency N] [--image node:26]
           [--retention 30]

Repos
  ponton repo add <name> <git-url-or-path> [--webhook-secret S]
  ponton repo ls
  ponton repo rm <name>
  ponton hook <name>                     print a post-receive hook for a bare repo
  ponton secret set <repo> <KEY> [value] value is read from stdin if omitted
  ponton secret ls <repo>
  ponton secret rm <repo> <KEY>

Runs
  ponton trigger <repo> [branch] [--sha S] [--wait]
  ponton runs [repo] [--branch B]
  ponton status <run-id>
  ponton branch <repo> <branch>          latest run on a branch
  ponton logs <job-id> [-f]
  ponton cancel <run-id>

Local
  ponton run [job...]                    run .ponton/ jobs here, without a server
  ponton run --matrix                    print [{ job, label }] as JSON

Environment: PONTON_URL (default http://127.0.0.1:7878), PONTON_TOKEN`

export const { values: flags, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    port: { type: 'string' },
    host: { type: 'string' },
    data: { type: 'string' },
    executor: { type: 'string' },
    concurrency: { type: 'string' },
    image: { type: 'string' },
    retention: { type: 'string' },
    'webhook-secret': { type: 'string' },
    sha: { type: 'string' },
    branch: { type: 'string' },
    wait: { type: 'boolean' },
    follow: { type: 'boolean', short: 'f' },
    matrix: { type: 'boolean' },
    help: { type: 'boolean', short: 'h' },
  },
})

export function fail(message: string): never {
  console.error(message)
  process.exit(1)
}

export function need(value: string | undefined, name: string): string {
  return value ?? fail(`missing <${name}>\n\n${USAGE}`)
}
