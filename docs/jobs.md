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
}
```

- A job fails if it throws. `stop(code)` ends the job immediately with that exit code (`stop()` ends it successfully), after pending annotations and gauges are sent.
- A file may instead default-export a function, or an array of functions that run sequentially. Each receives the context as its argument, and returning a non-zero number fails the job with that exit code.
- On the server, jobs in a run execute in parallel in separate checkouts. Pushing to a branch cancels any run still in flight for that branch.

## Running locally

Run jobs against the current working tree without a server:

```sh
ponton run              # run all jobs sequentially
ponton run checks lint  # run specific jobs by name
ponton run --list       # print discovered job names as JSON
```

Local runs print gauges and annotations to stdout and persist `store` to a JSON file in the system temp directory (overridable via `PONTON_LOCAL_STORE`).

See [.ponton/test.ts](../.ponton/test.ts), [.ponton/typecheck.ts](../.ponton/typecheck.ts), [.ponton/format.ts](../.ponton/format.ts), and [.ponton/docker.ts](../.ponton/docker.ts) for real examples from this repository; all three are built from [recipes](recipes.md).

[SDK reference](sdk.md) · [Configuration](config.md) · [Job runner](../src/job/entry.ts) · [CLI](../src/cli.ts)
