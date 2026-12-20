import type { RunRow } from '../../server/db.ts'
import type { RunView } from '../../server/http/views.ts'
import { flags, inputFlags, need } from '../args.ts'
import { api, enc, followLogs, request } from '../client.ts'
import { duration, printRun, table } from '../output.ts'

const finished = (status: string) => status !== 'queued' && status !== 'running'

export async function trigger([repo, branch = 'main']: string[]) {
  let run = await api<RunView>('POST', `/api/repos/${enc(need(repo, 'repo'))}/runs`, {
    branch,
    sha: flags.sha,
    jobs: flags.job,
    inputs: inputFlags(),
  })
  if (!flags.wait) return printRun(run)

  console.log(`Run ${run.id} started (${run.jobs.length} jobs)`)
  while (!finished(run.status)) {
    await new Promise((done) => setTimeout(done, 500))
    run = await api<RunView>('GET', `/api/runs/${run.id}`)
  }
  printRun(run)
  if (run.status === 'failed' || run.status === 'canceled') process.exit(1)
}

export async function runs([repo]: string[]) {
  const query = new URLSearchParams()
  if (repo) query.set('repo', repo)
  if (flags.branch) query.set('branch', flags.branch)
  const rows = await api<RunRow[]>('GET', `/api/runs?${query}`)
  table(
    rows.map((r) => [
      r.id,
      r.status,
      r.repo,
      r.branch,
      r.sha.slice(0, 10),
      duration(r.startedAt, r.finishedAt),
      r.message,
    ]),
  )
}

export async function status([runId]: string[]) {
  printRun(await api<RunView>('GET', `/api/runs/${need(runId, 'run-id')}`))
}

export async function branch([repo, name]: string[]) {
  printRun(await api<RunView>('GET', `/api/repos/${enc(need(repo, 'repo'))}/branches/${enc(need(name, 'branch'))}`))
}

export async function cancel([runId]: string[]) {
  printRun(await api<RunView>('POST', `/api/runs/${need(runId, 'run-id')}/cancel`))
}

export async function logs([jobId]: string[]) {
  need(jobId, 'job-id')
  if (!flags.follow) {
    process.stdout.write(await (await request('GET', `/api/jobs/${jobId}/logs`)).text())
    return
  }
  const end = await followLogs(jobId)
  if (end && end.status !== 'passed') process.exit(1)
}
