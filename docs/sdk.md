# SDK reference

Jobs import helpers from `'ponton'`. All exports adapt automatically to the active environment: server (HTTP callbacks), local CLI (console output and temp file store), or GitHub Actions (workflow commands, job summary, and Actions cache).

## `run(command, options?)`

Executes `bash -c <command>` in a detached process group and records it as a step. Resolves to `{ exitCode, stdout, stderr, output, durationMs }`, or throws `RunError` (with `.result`) on timeout or unexpected exit code.

| Option         | Default | Description                                       |
| -------------- | ------- | ------------------------------------------------- |
| `label`        | —       | Step label shown in logs and API responses.       |
| `cwd`          | Job cwd | Working directory for the command.                |
| `env`          | `{}`    | Additional environment variables.                 |
| `clearEnv`     | `false` | Omit inherited `process.env` when `true`.         |
| `expectedCode` | `0`     | Expected exit code.                               |
| `allowAnyCode` | `false` | Resolve without throwing regardless of exit code. |
| `pipe`         | `true`  | Stream stdout and stderr to the job log.          |
| `timeout`      | —       | Command timeout in milliseconds.                  |

## `annotate(annotation)`

Attaches metadata to the run. At least one of `label`, `description`, or `href` is required.

- With `filename` (and optional `line`, `endLine`): recorded as a `code` annotation.
- With `href` (no `filename`): recorded as a `link`.
- With neither: recorded as an `attachment`.

Also accepts `color` and `icon`.

## `new Gauge(name, props?)`

Tracks a named indicator on the run. Call `gauge.update(props)` to merge and report updated fields: `value` (`0`–`1`), `label`, `description`, `href`, `color`, and `icon`.

`annotate()` and `gauge.update()` do not need to be awaited; the runner flushes pending requests before the job exits.

## `store`

Per-repo JSON key/value store persisted across runs (also exported as `Store`):

- `await store.get<T>(key)`: returns the stored value or `null`.
- `await store.set(key, value)`: stores any JSON-serializable value.
- `await store.delete(key)`: removes a key.

## `context`

The job's `JobContext`: `{ id, name, repo, run: { id }, branch: { name, sha } }`.

## `stop(code?)`

Ends the job immediately with the given exit code (default `0`, a pass). Commands still running are killed and pending annotations and gauge updates are sent first. It works by throwing, so code after it does not run; do not call it inside a `try` block that would catch it.

TypeScript types `Job`, `Task`, `JobContext`, `RunOptions`, `RunResult`, `Annotation`, and `GaugeProps` are also exported from `'ponton'`.

[Writing jobs](jobs.md) · [GitHub Actions](github-actions.md) · [SDK exports](../src/job/sdk/index.ts) · [Step runner](../src/job/sdk/run.ts)
