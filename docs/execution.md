# Execution

When a run is triggered, the scheduler syncs the repo's bare git mirror, resolves the target commit, cancels any active runs on the same branch, and reads `.ponton/` directly from git to enqueue one job per file. Commits without any `.ponton/` job files produce a `skipped` run. Invalid job configs fail only that job rather than blocking the rest of the run.

## Checkouts and concurrency

Jobs are dispatched up to `--concurrency`. Each job gets an isolated checkout under `<data>/work/job-<id>/code` (mounted at `/code` inside Docker) and an environment file with `0600` permissions that is deleted when the job exits. Secret values of 4 or more characters are replaced with `***` in captured stdout and stderr.

## Docker executor

The default executor runs each job in a container with `--rm`, `--init`, `--cpus` (capped at host CPUs), `--memory`, and `--add-host host.docker.internal:host-gateway`. Containers are named `ponton-<instance>-job-<id>`, where the instance is derived from the server's data directory, so servers with different data directories can share one Docker daemon. A server removes only its own stale containers at startup.

Before running a container, Ponton prepares a wrapped image (`ponton-job:<hash>`) from the job's base image or repo `dockerfile`:

1. If `dockerfile` is set in job config, `docker build` builds it with the repo root as build context into a temporary `ponton-base:job-<id>` image (removed after wrapping).
2. Otherwise, the configured `image` (default `node:26`) is used and pulled if not present locally.
3. Ponton detects whether the base image is glibc or musl/Alpine, copies the matching Node 26 binary (`node:26-slim` or `node:26-alpine`) into `/opt/ponton/bin/node`, installs `bash` and `libstdc++` on Alpine, copies the runner and SDK into `/opt/ponton/job/`, and preserves the base image's `USER`.
4. The wrapped image is cached as `ponton-job:<hash>` (keyed by the runner files and base image ID), so subsequent jobs on the same base skip rebuilding. Images that no run has used within the retention period are removed automatically (see [retention](server.md#storage-and-recovery)).

Base images do not need Node preinstalled; any image with a shell works (`bash` is required by `run()`, and installed automatically on Alpine).

## Host executor

Passing `--executor host` runs jobs directly on the server machine with the server's own Node binary, passing only a minimal set of host environment variables (`PATH`, `HOME`, `USER`, `SHELL`, `LANG`, `TMPDIR`, `TERM`) plus job config, secrets, and `PONTON_*` variables. Config `image`, `dockerfile`, and `size` do not apply.

## Timeouts and cancellation

Each job enforces its configured `timeout` (default 60 minutes). On timeout or cancellation, the Docker executor removes the container with `docker rm -f`, and the host executor sends `SIGTERM` to the job's process group followed by `SIGKILL` after 5 seconds.

[Configuration](config.md) · [Server and CLI](server.md) · [Scheduler](../packages/server/scheduler.ts) · [Executor](../packages/server/executor.ts) · [Image builder](../packages/server/image.ts) · [Wrapper Dockerfile](../packages/runner/Dockerfile)
