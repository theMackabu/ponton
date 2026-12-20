# Server and CLI

Start the server and register a repository:

```sh
ponton serve                                   # http://127.0.0.1:7878, data in ~/.ponton
ponton repo add myapp git@github.com:me/myapp.git
ponton secret set myapp VERCEL_TOKEN           # reads value from stdin
ponton trigger myapp main --wait
ponton logs 1 -f
```

## Server flags

| Flag            | Env var            | Default     | Description                                                             |
| --------------- | ------------------ | ----------- | ----------------------------------------------------------------------- |
| `--port`        | `PORT`             | `7878`      | HTTP listen port.                                                       |
| `--host`        | —                  | `127.0.0.1` | Bind address.                                                           |
| `--data`        | `PONTON_DATA`      | `~/.ponton` | Directory for SQLite DB, git mirrors, and job checkouts.                |
| `--executor`    | `PONTON_EXECUTOR`  | `docker`    | `docker` or `host`.                                                     |
| `--concurrency` | —                  | CPU count   | Maximum number of jobs running at once.                                 |
| `--image`       | `PONTON_IMAGE`     | `node:26`   | Default base image for Docker jobs.                                     |
| `--retention`   | `PONTON_RETENTION` | `30`        | Days to keep finished runs and unused job images. `0` keeps everything. |

## Authentication and networking

- `PONTON_TOKEN`: requires `Authorization: Bearer <token>` on `/api/*` (and unsigned webhook calls), and sends it from the CLI. Without it, the API is open to anything that can reach the listen address.
- `PONTON_URL`: server URL for CLI commands (default `http://127.0.0.1:7878`).
- `PONTON_JOB_API_URL`: callback URL containers use to reach the server. On macOS (Docker Desktop / OrbStack), `--host 127.0.0.1` works via `host.docker.internal`. On Linux, containers connect over the Docker bridge, so bind `--host 0.0.0.0` (with `PONTON_TOKEN` set) or set `PONTON_JOB_API_URL`.

## CLI commands

Run `ponton --help` for full usage.

```sh
ponton repo add <name> <git-url-or-path> [--webhook-secret S]
ponton repo ls
ponton repo rm <name>

ponton secret set <repo> <KEY> [value]
ponton secret ls <repo>
ponton secret rm <repo> <KEY>

ponton trigger <repo> [branch] [--sha S] [--wait]
ponton trigger <repo> [branch] --job NAME [--input KEY=VALUE]...   # only the named jobs, with inputs
ponton runs [repo] [--branch B]
ponton status <run-id>
ponton branch <repo> <branch>
ponton logs <job-id> [-f]
ponton cancel <run-id>
```

## Push triggers

- **GitHub, Gitea, Forgejo:** Add a JSON push webhook to `POST /hooks/push/<repo>`. Pass `--webhook-secret` to `ponton repo add` to verify `x-hub-signature-256` or `x-gitea-signature`.
- **Self-hosted bare repo:** Generate a `post-receive` hook:

```sh
ponton hook myapp > /path/to/myapp.git/hooks/post-receive
chmod +x /path/to/myapp.git/hooks/post-receive
```

- **Custom:** `POST /hooks/push/<repo>` with `{ "branch": "main", "sha": "..." }`.

## Storage and recovery

State lives in `<data>/ponton.db` (SQLite in WAL mode) alongside bare git mirrors in `<data>/mirrors/`. Any runs still `queued` or `running` when the server stops are marked `failed` on the next startup.

**Secrets** and webhook secrets are encrypted at rest with AES-256-GCM. The key is read from `PONTON_SECRET_KEY` if set; otherwise the server generates one on first start and keeps it in `<data>/secret.key`, readable only by its owner. Back that file up with the database: without the key, stored secrets cannot be read. Job tokens are stored only as hashes.

**Retention.** Runs that finished more than `--retention` days ago are deleted along with their jobs, logs, steps, gauges, and annotations, and job images that no run has used in that time are removed from Docker. Pruning happens at startup and then hourly. `--retention 0` keeps everything.

**Work directories.** Each job's checkout is removed when the job ends, including files a container created as root, and anything left by a crashed server is cleared at startup.

[HTTP API](api.md) · [Execution](execution.md) · [CLI](../packages/ponton/cli.ts) · [Server](../packages/server/index.ts) · [Database](../packages/server/db.ts)
