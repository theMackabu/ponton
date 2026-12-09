# Development

Ponton has no runtime dependencies, and no build step when run from a checkout. Node 24+ runs the TypeScript source directly via native type stripping. Dev dependencies (`@types/node`, `typescript`, `oxfmt`) are managed with [ant](https://antjs.org) (`ant.lock`).

## Checks

```sh
ant install
ant run test                                              # unit + e2e suite on the host executor
PONTON_TEST_EXECUTOR=docker node --test test/e2e.test.ts  # e2e suite in Docker containers
ant run typecheck                                         # tsc --noEmit
ant run format                                            # format everything with oxfmt
ant run format:check                                      # report unformatted files
```

Formatting follows [.oxfmtrc.json](../.oxfmtrc.json), which is the Vite repository's config with a wider line: no semicolons, single quotes, 120 columns, and sorted imports.

## Building and publishing

The repository runs straight from the TypeScript source, but Node will not strip types from files inside `node_modules`, so the published package is compiled JavaScript.

```sh
ant run build      # compile packages/ to dist/ and copy the Dockerfile, migrations, and package manifests
npm pack --dry-run # list exactly what would be published
npm publish        # runs the build first (prepack), then publishes dist/, README.md, and LICENSE.txt
```

`package.json` points `bin` and `exports` at `dist/`, with type declarations for `'ponton'` and `'ponton/recipes'`, and `files` limits the package to `dist/`. Inside the repository, `tsconfig.json` maps those two imports back to the source, so typechecking and tests never need a build. Code that locates its own files (the job runner, the image builder) picks `.ts` or `.js` to match how it was loaded.

## Migrations

The database schema lives in `packages/server/migrations/NNNN_name.sql`. Add a new numbered SQL file to change the schema; the server applies any unseen migrations in order inside a transaction on startup.

## Dogfooding

Ponton tests itself with Ponton: `.ponton/` contains its own jobs (`test.ts`, `typecheck.ts`, `format.ts`, `docker.ts`, and `stats.ts`), and [.github/workflows/ponton.yml](../.github/workflows/ponton.yml) runs them on GitHub Actions using the composite action in this repo.

## Layout

| Path                | Role                                                                                                                                                    |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/ponton/`  | The `ponton` CLI: `cli.ts` dispatches to `commands/`, with the API client and output helpers beside it                                                  |
| `packages/server/`  | Scheduler, SQLite wrapper, git mirror, Docker/host executors, image builder, secrets vault, `http/` (admin, webhook, and job routes), and `migrations/` |
| `packages/sdk/`     | What jobs import as `'ponton'`; `backends/` holds the server, GitHub Actions, and console implementations                                               |
| `packages/recipes/` | What jobs import as `'ponton/recipes'`                                                                                                                  |
| `packages/runner/`  | The job entry loader and the Dockerfile that wraps job images with it, the SDK, and the recipes                                                         |
| `.ponton/`          | Ponton's own CI jobs                                                                                                                                    |
| `test/`             | Unit tests for config resolution, gauge formatting, and recipe parsers, and end-to-end server/job tests                                                 |

The packages import each other by relative path, and the root `package.json` holds the only dependencies, so there is still no build or link step.

[All docs](index.md) · [Unit tests](../test/config.test.ts) · [E2E tests](../test/e2e.test.ts) · [Initial migration](../packages/server/migrations/0001_init.sql) · [Self-test workflow](../.github/workflows/ponton.yml)
