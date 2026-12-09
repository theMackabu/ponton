import { optString, type Deps, type Route } from './router.ts'

export function hookRoutes({ scheduler }: Deps): Route[] {
  return [
    [
      'POST',
      /^\/hooks\/push\/([^/]+)$/,
      'hook',
      async ({ params, body }) => {
        let branch = body.branch
        if (typeof body.ref === 'string') {
          if (!body.ref.startsWith('refs/heads/')) return { ignored: 'not a branch' }
          branch = body.ref.slice('refs/heads/'.length)
        }
        const sha = optString(body.after ?? body.sha, 'sha') ?? undefined
        if (body.deleted === true || (sha && /^0+$/.test(sha))) return { ignored: 'branch deleted' }
        const run = await scheduler.trigger(params[0], { branch: branch as string, sha, trigger: 'push' })
        return { runId: run.id, status: run.status }
      },
    ],
  ]
}
