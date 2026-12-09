# Development

Ponton has no runtime dependencies and no build step. Node 24+ runs the TypeScript source directly via native type stripping. Dev dependencies (`@types/node`, `typescript`, `oxfmt`) are managed with [ant](https://antjs.org) (`ant.lock`).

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

## Migrations

The database schema lives in `src/migrations/NNNN_name.sql`. Add a new numbered SQL file to change the schema; the server applies any unseen migrations in order inside a transaction on startup.

## Dogfooding

Ponton tests itself with Ponton: `.ponton/` contains its own jobs (`test.ts`, `typecheck.ts`, `format.ts`, `docker.ts`, and `stats.ts`), and [.github/workflows/ponton.yml](../.github/workflows/ponton.yml) runs them on GitHub Actions using the composite action in this repo.

## Layout

| Path              | Role                                                                                         |
| ----------------- | -------------------------------------------------------------------------------------------- |
| `src/cli.ts`      | CLI entry point for server, API client, and `ponton run`                                     |
| `src/server/`     | HTTP server, SQLite wrapper, scheduler, git mirror, Docker/host executors, and image builder |
| `src/job/`        | Container wrapper Dockerfile, job entry loader, `'ponton'` SDK, and `'ponton/recipes'`       |
| `src/migrations/` | Ordered SQLite schema migrations applied automatically on startup                            |
| `.ponton/`        | Ponton's own CI jobs                                                                         |
| `test/`           | Unit tests for config resolution and end-to-end server/job tests                             |

[All docs](index.md) · [Unit tests](../test/config.test.ts) · [E2E tests](../test/e2e.test.ts) · [Initial migration](../src/migrations/0001_init.sql) · [Self-test workflow](../.github/workflows/ponton.yml)
