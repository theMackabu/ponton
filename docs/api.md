# HTTP API

All JSON endpoints accept and return `application/json` (5 MB max request body). When `PONTON_TOKEN` is set on the server, `/api/*` routes require `Authorization: Bearer <token>`.

## Endpoints

| Endpoint                                | Description                                                                                                                                                                              |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /health`                           | Health check (`{ "ok": true }`). Unauthenticated.                                                                                                                                        |
| `GET /api/repos`                        | List registered repos and whether a webhook secret is set.                                                                                                                               |
| `POST /api/repos`                       | Register or update a repo (`{ name, url, webhookSecret? }`).                                                                                                                             |
| `DELETE /api/repos/:repo`               | Delete a repo along with its secrets, store entries, and git mirror.                                                                                                                     |
| `GET /api/repos/:repo/secrets`          | List secret key names (values are never returned).                                                                                                                                       |
| `PUT /api/repos/:repo/secrets/:key`     | Set a secret (`{ value }`).                                                                                                                                                              |
| `DELETE /api/repos/:repo/secrets/:key`  | Delete a secret.                                                                                                                                                                         |
| `POST /api/repos/:repo/runs`            | Trigger a run (`{ branch, sha? }`).                                                                                                                                                      |
| `GET /api/repos/:repo/branches`         | Latest run summary per branch.                                                                                                                                                           |
| `GET /api/repos/:repo/branches/:branch` | Full view of the latest run on a branch.                                                                                                                                                 |
| `GET /api/runs?repo=&branch=&limit=`    | List runs (default limit 30, max 500).                                                                                                                                                   |
| `GET /api/runs/:id`                     | Full run view including `jobs` (with `steps`), `gauges` (`type`, `value`, `unit`, `max`, `previous`, `state`, and display fields), and `annotations` (each with a `kind` and a `level`). |
| `POST /api/runs/:id/cancel`             | Cancel queued and running jobs in a run.                                                                                                                                                 |
| `GET /api/jobs/:id`                     | Single job with its resolved config and steps.                                                                                                                                           |
| `GET /api/jobs/:id/logs`                | Job logs (plain text, JSON, or SSE stream).                                                                                                                                              |
| `POST /hooks/push/:repo`                | Push webhook receiver.                                                                                                                                                                   |

## Streaming logs

`GET /api/jobs/:id/logs` supports three output modes and an optional `?after=<seq>` offset:

- Default: `text/plain` with one line per log entry.
- `?format=json`: JSON array of `{ seq, ts, stream, text }`.
- `?follow`: `text/event-stream` (SSE) that replays existing lines, streams live lines as they arrive, and finishes with an `event: end` frame containing `{ status, exitCode }`.

## Push webhooks

`POST /hooks/push/:repo` accepts either GitHub/Gitea/Forgejo push payloads (`{ ref: "refs/heads/<branch>", after: "<sha>", deleted?: boolean }`) or `{ branch, sha? }`. Non-branch refs and branch deletions return `{ ignored: ... }`.

If the repo has a `webhookSecret`, requests are authenticated via HMAC-SHA256 against `x-hub-signature-256` or `x-gitea-signature`. Otherwise, webhook calls fall back to admin `Bearer` auth when `PONTON_TOKEN` is set.

[Server and CLI](server.md) · [HTTP router](../packages/server/http/app.ts)
