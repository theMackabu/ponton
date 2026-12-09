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

The package manager is chosen by lockfile: `ant.lock` (ant, installed first if missing), `pnpm-lock.yaml`, `yarn.lock` (Yarn 1 or newer, told apart by the lockfile), `bun.lock` / `bun.lockb`, otherwise npm (`npm ci` with a `package-lock.json`, else `npm install`).

## Checks

Every check accepts `command` to replace the command it runs.

| Recipe                | Runs by default                    | Reports                                                                                                                                                        | Options                                                             |
| --------------------- | ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| `typescript(options)` | `tsc --noEmit --pretty false`      | A code annotation per type error and a `Type errors` count gauge.                                                                                              | `project`, `gauge` (name, or `false` for none)                      |
| `eslint(options)`     | `eslint --format json .`           | A code annotation per problem (errors red, warnings yellow) and a `Lint problems` count gauge.                                                                 | `paths`, `gauge`                                                    |
| `prettier(options)`   | `prettier --check .`               | A code annotation on each unformatted file and a `Formatting` status gauge.                                                                                    | `fix` (the command the annotation suggests), `gauge`                |
| `oxfmt(options)`      | `oxfmt --check`                    | A code annotation on each unformatted file and a `Formatting` status gauge.                                                                                    | `fix`, `gauge`                                                      |
| `nodeTest(options)`   | `node --test --test-reporter=spec` | A `Tests` pass-rate gauge and a `Test time` duration gauge that shows the change from the last run. With `coverage`, also a `Coverage` gauge of line coverage. | `files`, `coverage` (`true`, or a gauge name), `gauge`, `timeGauge` |
| `bundleSize(options)` | Measures files on disk             | A `Bundle size` bytes gauge with the change from the last run; fails when over `limit`.                                                                        | `path` (file, directory, or list), `limit` (bytes), `gauge`         |

`typescript`, `eslint`, `prettier`, and `oxfmt` run the tool through `exec()`, so it must be one of the repo's dependencies.

The parsers behind the checks are exported too (`parseTsc`, `parseEslint`, `parsePrettier`, `parseOxfmt`, `parseNodeTest`, `parseCoverage`) for jobs that run the tool in their own way.

## Examples

| File                                                                                                                              | What it shows                                                                                                    |
| --------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| [.ponton/typecheck.ts](../.ponton/typecheck.ts), [.ponton/format.ts](../.ponton/format.ts), [.ponton/test.ts](../.ponton/test.ts) | Two-line jobs built from one recipe each; the test job also reports coverage.                                    |
| [.ponton/docker.ts](../.ponton/docker.ts)                                                                                         | A status gauge that moves from pending to passed, failed, or skipped, and a tracked duration gauge.              |
| [.ponton/stats.ts](../.ponton/stats.ts)                                                                                           | Number and bytes gauges that track the repository's size from run to run, and link annotations.                  |
| [examples/checks.ts](examples/checks.ts)                                                                                          | Several recipes in one job, followed by a build, a bundle size limit, and an audit gauge.                        |
| [examples/preview.ts](examples/preview.ts)                                                                                        | A preview deploy: status and duration gauges, a link to the preview, and the store remembering the previous one. |

[SDK reference](sdk.md) · [Writing jobs](jobs.md) · [Recipe sources](../packages/recipes/index.ts)
