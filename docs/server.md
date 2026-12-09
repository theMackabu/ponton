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

| Flag            | Env var           | Default     | Description                                              |
| --------------- | ----------------- | ----------- | -------------------------------------------------------- |
| `--port`        | `PORT`            | `7878`      | HTTP listen port.                                        |
| `--host`        | —                 | `127.0.0.1` | Bind address.                                            |
| `--data`        | `PONTON_DATA`     | `~/.ponton` | Directory for SQLite DB, git mirrors, and job checkouts. |
| `--executor`    | `PONTON_EXECUTOR` | `docker`    | `docker` or `host`.                                      |
| `--concurrency` | —                 | CPU count   | Maximum number of jobs running at once.                  |
| `--image`       | `PONTON_IMAGE`    | `node:26`   | Default base image for Docker jobs.                      |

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

State lives in `<data>/ponton.db` (SQLite in WAL mode) alongside bare git mirrors in `<data>/mirrors/`. Secrets are stored unencrypted in the database. Any runs still `queued` or `running` when the server stops are marked `failed` on the next startup.

[HTTP API](api.md) · [Execution](execution.md) · [CLI](../packages/ponton/cli.ts) · [Server](../packages/server/index.ts) · [Database](../packages/server/db.ts)
