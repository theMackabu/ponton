# Recipes

Ready-made jobs, imported from `'ponton/recipes'`. Each one runs a tool, turns its output into annotations and gauges, and throws if the check fails. Like `'ponton'` itself, the import is resolved by the runner, so a repository does not install anything extra.

A whole job can be two lines:

```ts
// .ponton/typecheck.ts
import { install, typescript } from 'ponton/recipes'

await install()
await typescript()
```

Recipes are plain async functions, so several can share one job, and each returns what it found:

```ts
import { run } from 'ponton'
import { bundleSize, eslint, install, nodeTest } from 'ponton/recipes'

await install()
await eslint()
await nodeTest()
await run('npm run build')
await bundleSize({ path: 'dist', limit: 500_000 })
```

## Package manager

| Export             | What it does                                                                                                 |
| ------------------ | ------------------------------------------------------------------------------------------------------------ |
| `install()`        | Installs dependencies from the lockfile with the repo's package manager.                                     |
| `exec(command)`    | Returns the command line that runs a dependency's binary, such as `npx --no-install tsc` or `pnpm exec tsc`. |
| `packageManager()` | Returns `{ name, install, exec, setup? }` for the detected package manager.                                  |

The package manager is chosen by lockfile: `ant.lock` (ant, installed first if missing), `pnpm-lock.yaml`, `yarn.lock`, `bun.lock` / `bun.lockb`, otherwise npm (`npm ci` with a `package-lock.json`, else `npm install`).

## Checks

Every check accepts `command` to replace the command it runs.

| Recipe                | Runs by default                    | Reports                                                                                             | Options                                                     |
| --------------------- | ---------------------------------- | --------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| `typescript(options)` | `tsc --noEmit --pretty false`      | A code annotation per type error and a `Type errors` count gauge.                                   | `project`, `gauge` (name, or `false` for none)              |
| `eslint(options)`     | `eslint --format json .`           | A code annotation per problem (errors red, warnings yellow) and a `Lint problems` count gauge.      | `paths`, `gauge`                                            |
| `prettier(options)`   | `prettier --check .`               | A code annotation on each unformatted file.                                                         | `fix` (the command the annotation suggests)                 |
| `oxfmt(options)`      | `oxfmt --check`                    | A code annotation on each unformatted file.                                                         | `fix`                                                       |
| `nodeTest(options)`   | `node --test --test-reporter=spec` | A `Tests` pass-rate gauge and a `Test time` duration gauge that shows the change from the last run. | `files`, `gauge`, `timeGauge`                               |
| `bundleSize(options)` | Measures files on disk             | A `Bundle size` bytes gauge with the change from the last run; fails when over `limit`.             | `path` (file, directory, or list), `limit` (bytes), `gauge` |

`typescript`, `eslint`, `prettier`, and `oxfmt` run the tool through `exec()`, so it must be one of the repo's dependencies.

The parsers behind the checks are exported too (`parseTsc`, `parseEslint`, `parsePrettier`, `parseOxfmt`, `parseNodeTest`) for jobs that run the tool in their own way.

See [.ponton/typecheck.ts](../.ponton/typecheck.ts), [.ponton/format.ts](../.ponton/format.ts), and [.ponton/test.ts](../.ponton/test.ts) for the recipes this repository uses on itself.

[SDK reference](sdk.md) · [Writing jobs](jobs.md) · [Recipe sources](../src/job/recipes/index.ts)
