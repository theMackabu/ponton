# ponton

Scriptable, push-triggered CI server with zero runtime dependencies. Jobs are TypeScript files in `.ponton/`; the server runs them on every push and exposes logs, steps, gauges, and annotations over an HTTP API. No UI. Inspired by Pierre CI.

## Install

Requires Node.js 24+, git, and Docker (optional when using `--executor host`).

Because ponton runs directly from TypeScript source via Node's native type stripping, link it from a checkout rather than installing it into `node_modules`:

```sh
npm link
```

Or invoke it directly with `node src/cli.ts`.

## Quick Start

Create a job in `.ponton/checks.ts`:

```ts
import { run, annotate, Gauge, store } from 'ponton';

const bundle = new Gauge('Bundle size');

export default async ({ branch }) => {
  await run('npm ci');
  await run('npx tsc --noEmit', { label: 'Typecheck' });

  const { stdout } = await run('du -k dist | cut -f1', { pipe: false });
  const kb = Number(stdout);
  const prev = (await store.get<number>('bundle-kb')) ?? kb;
  const delta = kb - prev;

  await store.set('bundle-kb', kb);
  bundle.update({
    value: Math.min(kb / 500, 1),
    label: `${kb} kB (${delta >= 0 ? '+' : ''}${delta})`,
  });

  annotate({ label: 'Preview', href: `https://${branch.name}.preview.example.com` });
};
```

Run it locally against your working tree (no server required):

```sh
ponton run
```

Or start the server and trigger a run:

```sh
ponton serve                                   # http://127.0.0.1:7878, data in ~/.ponton
ponton repo add myapp git@github.com:me/myapp.git
ponton secret set myapp VERCEL_TOKEN           # reads value from stdin
ponton trigger myapp main --wait
ponton logs 1 -f
```

## Jobs

- Every top-level `.ts`, `.mts`, `.js`, or `.mjs` file in `.ponton/` is a job. Files in subdirectories are ignored and can be imported as helpers.
- Jobs in a run execute in parallel, each in its own checkout (`/code` in Docker).
- A job default-exports a function, or an array of functions that run sequentially. Each receives `{ id, name, repo, run: { id }, branch: { name, sha } }`.
- A job fails if it throws or returns a non-zero number (used as its exit code).
- Pushing to a branch cancels any run still in flight for that branch.
- `import ... from 'ponton'` is resolved by the runner, so target repos do not need to install `ponton`.

### SDK

#### `run(command, options?)`

Runs `bash -c <command>` as a step and returns `{ exitCode, stdout, stderr, output, durationMs }`. Throws `RunError` on an unexpected exit code.

Options: `label`, `cwd`, `env`, `clearEnv`, `expectedCode`, `allowAnyCode`, `pipe`, `timeout` (ms).

#### `annotate(annotation)`

Attaches metadata to the run:

- With `filename` (and optional `line`, `endLine`): code annotation.
- With `href`: link.
- With neither: attachment.

Also accepts `label`, `description`, `color`, and `icon`.

#### `new Gauge(name, props?)` / `gauge.update(props)`

Reports a named indicator on the run with `value` (`0`–`1`), `label`, `description`, `href`, `color`, and `icon`.

#### `store.get(key)` / `store.set(key, value)` / `store.delete(key)`

Per-repo JSON key/value store persisted across runs.

`annotate()` and `gauge.update()` do not need to be awaited; the runner flushes pending calls before the job exits.

### Configuration

Optional per-job config lives in `.ponton/<job>.config.json` and merges over `.ponton/base.config.json`:

```json
{
  "extends": "big.config.json",
  "label": "Type checking",
  "size": "medium",
  "image": "node@sha256:...",
  "env": { "FOO": "bar" },
  "timeout": 30
}
```

| Field | Default | Description |
| --- | --- | --- |
| `extends` | — | Another config file in `.ponton/` to inherit from. |
| `label` | Filename | Display name for the job. |
| `size` | `micro` | `micro` (1 core, 2048 MB), `small` (1, 4096 MB), `medium` (2, 8192 MB), `large` (4, 16384 MB), or `{ "cores": 2, "memory_mb": 4096 }`. Cores snap to 1, 2, 4, 8, or 16; memory is clamped to 2048–8192 MB per core. |
| `image` | `node:24` | Any image with a shell. The server layers its Node runner on top; on Alpine it also installs `bash` and `libstdc++`. |
| `dockerfile` | — | Path to a Dockerfile in the repo, built with the repo root as context and used instead of `image`. |
| `env` | `{}` | Static environment variables passed to the job. |
| `timeout` | `60` | Job timeout in minutes. |

### Environment & Secrets

Per-repo secrets are injected as environment variables and masked in logs. Jobs also receive `CI`, `PONTON_REPO`, `PONTON_BRANCH`, `PONTON_SHA`, `PONTON_RUN_ID`, `PONTON_JOB_ID`, and `PONTON_JOB_NAME`.

## Server & CLI

Run `ponton --help` for the full command list.

`ponton serve` flags:

- `--port` (default `7878`), `--host` (default `127.0.0.1`), `--data` (default `~/.ponton`)
- `--concurrency` (default CPU count), `--image` (default `node:24`)
- `--executor host` to run jobs directly on the host instead of Docker

Environment variables:

- `PONTON_TOKEN`: requires `Authorization: Bearer <token>` on the API and attaches it to CLI requests.
- `PONTON_URL`: server URL for the CLI (default `http://127.0.0.1:7878`).
- `PONTON_JOB_API_URL`: callback URL jobs use to reach the server. On macOS (Docker Desktop / OrbStack), the default `--host 127.0.0.1` works; on Linux, containers reach the host via the Docker bridge, so pass `--host 0.0.0.0` (with `PONTON_TOKEN` set) or set `PONTON_JOB_API_URL`.

### Local Runs

`ponton run [job...]` executes `.ponton/` jobs sequentially against the current working tree without a server. Gauges and annotations print to stdout, and `store` persists to a file in the system temp directory.

### Push Triggers

- **GitHub / Gitea / Forgejo:** Add a JSON push webhook pointing to `POST /hooks/push/<repo>`. Register the repo with `--webhook-secret` to verify signatures.
- **Self-hosted bare repo:** Generate a `post-receive` hook with `ponton hook <repo> > hooks/post-receive && chmod +x hooks/post-receive`.
- **Custom:** `POST /hooks/push/<repo>` with `{ "branch": "main", "sha": "..." }`.

### Notes

- Secrets are stored unencrypted in `~/.ponton/ponton.db`.
- Runs still in flight when the server stops are marked failed on the next startup.
- In Docker mode each job image is wrapped once by `src/job/Dockerfile`, which adds Node and the runner on top of it. The results are kept as `ponton-job:<hash>` images; `docker image prune -a` clears old ones.

## HTTP API

| Endpoint | Description |
| --- | --- |
| `GET /api/repos`, `POST /api/repos`, `DELETE /api/repos/:repo` | List, register (`{ name, url, webhookSecret? }`), or delete repos |
| `GET /api/repos/:repo/secrets`, `PUT /api/repos/:repo/secrets/:key`, `DELETE /api/repos/:repo/secrets/:key` | Manage secrets (`{ value }`); values are never returned |
| `POST /api/repos/:repo/runs` | Trigger a run (`{ branch, sha? }`) |
| `GET /api/repos/:repo/branches`, `GET /api/repos/:repo/branches/:branch` | Latest run per branch, or full details for one branch |
| `GET /api/runs?repo=&branch=&limit=`, `GET /api/runs/:id` | List runs, or get a run with its jobs, steps, gauges, and annotations |
| `POST /api/runs/:id/cancel` | Cancel a run |
| `GET /api/jobs/:id`, `GET /api/jobs/:id/logs` | Job details; logs as plain text, `?format=json`, or `?follow` (SSE) |

## GitHub Actions

This repo is also a composite GitHub Action that runs `.ponton/` jobs directly on a GitHub runner with no server:

```yaml
steps:
  - uses: actions/checkout@v4
  - uses: OWNER/ponton@main
    env:
      VERCEL_TOKEN: ${{ secrets.VERCEL_TOKEN }}
```

By default, all jobs run sequentially on a single runner. See [examples/github-workflow.yml](examples/github-workflow.yml) to run each job file in parallel using the `jobs` output as a matrix.

| Input | Default | Description |
| --- | --- | --- |
| `job` | `""` | Single job name to run (filename without extension). Runs all jobs when empty. |
| `list-only` | `false` | Only populate the `jobs` output (JSON array of job names). |
| `store` | `true` | Persist `store` via the Actions cache. |
| `node-version` | `24` | Node.js version to install (must be 24+). |

How SDK features map to GitHub Actions:

- `run()` wraps each command in a collapsible log group.
- `annotate()` with `filename` emits an inline diff annotation (`red` = error, `yellow`/`orange` = warning, otherwise notice); links and attachments appear as notices and in the job summary.
- `Gauge` values render as a table in the job summary.
- `store` persists via the Actions cache (scoped per job in a matrix, with branch/default-branch cache fallback).
- Secrets come from step `env`. Config `env` and `label` apply; `size`, `image`, and `timeout` are ignored.

## Development

Dependencies are managed with [ant](https://antjs.org) (`ant.lock`).

```sh
ant install
ant run test                                              # unit + end-to-end on the host executor
PONTON_TEST_EXECUTOR=docker node --test test/e2e.test.ts  # the same end-to-end suite in containers
ant run typecheck
```

The database schema lives in `src/migrations/NNNN_name.sql`. Add a new numbered file to change
it; the server applies any it has not seen, in order, on startup.

ponton tests itself with ponton: `.ponton/` holds its own jobs, and
`.github/workflows/ponton.yml` runs them on GitHub Actions through the action in this repo.
