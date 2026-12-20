# Writing jobs

Create a TypeScript or JavaScript file in `.ponton/`:

```ts
// .ponton/checks.ts
import { run, annotate, context, Gauge, store } from 'ponton'

const bundle = new Gauge('Bundle size')

await run('npm ci')
await run('npx tsc --noEmit', { label: 'Typecheck' })

const { stdout } = await run('du -k dist | cut -f1', { pipe: false })
const kb = Number(stdout)
const prev = (await store.get<number>('bundle-kb')) ?? kb
const delta = kb - prev

await store.set('bundle-kb', kb)
bundle.update({
  value: Math.min(kb / 500, 1),
  label: `${kb} kB (${delta >= 0 ? '+' : ''}${delta})`,
})

annotate({
  label: 'Preview',
  href: `https://${context.branch.name}.preview.example.com`,
})
```

The file is the job: it runs from top to bottom with top-level `await`, and the job passes when it reaches the end.

## Discovery and lifecycle

- Every top-level `.ts`, `.mts`, `.js`, or `.mjs` file in `.ponton/` (excluding `.d.ts` / `.d.mts`) is a job. Files in subdirectories are ignored and can be imported as shared helpers.
- `import ... from 'ponton'` is resolved by the runner via Node module hooks, so target repositories do not need to install `ponton`.
- A job is the module's top-level code. It reads its context from the `context` export of `ponton`:

```ts
{
  id: number
  name: string
  repo: string
  run: {
    id: number
  }
  branch: {
    name: string
    sha: string
  }
  defaultBranch: string
}
```

- A job fails if it throws. `fail(message)` fails it with just that message and no stack trace. `stop(code)` ends the job immediately with that exit code (`stop()` ends it successfully), after pending annotations and gauges are sent.
- A job file has no exports. A file that default-exports a function is rejected with an error telling you to move its body to the top level.
- On the server, jobs in a run execute in parallel in separate checkouts. Pushing to a branch cancels any push-triggered run still in flight for that branch.
- A job can be limited to some branches, or marked `manual` so it runs only when named, and can take inputs. See [When a job runs](config.md#when-a-job-runs).

## Running locally

Run jobs against the current working tree without a server:

```sh
ponton run              # run every job that is not manual and applies to this branch
ponton run checks lint  # run specific jobs by name; an unknown name is an error
ponton run publish --input version=1.2.3  # run a manual job with inputs
ponton run --matrix     # print discovered jobs as JSON: [{ job, label }]
```

Local runs print gauges and annotations to stdout and persist `store` to a JSON file in the system temp directory (overridable via `PONTON_LOCAL_STORE`).

See the [examples](recipes.md#examples) for real jobs: the ones this repository runs on itself, and longer ones for checks and preview deploys.

[SDK reference](sdk.md) · [Configuration](config.md) · [Job runner](../packages/runner/entry.ts) · [CLI](../packages/ponton/cli.ts)
