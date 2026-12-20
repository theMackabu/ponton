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

`level` is `'notice'` (the default), `'warning'`, or `'error'`. It says how serious the annotation is; on GitHub Actions it decides whether a code annotation shows as a notice, warning, or error.

Also accepts `color` and `icon` (see [Colors and icons](#colors-and-icons)), which only affect how it is drawn.

## `new Gauge(name, props?)`

A named indicator on the run. `gauge.update(props)` merges the given fields into the gauge and reports it.

```ts
import { Gauge, Icons } from 'ponton'

new Gauge('Coverage').update({ value: 0.87 })
new Gauge('Warnings', { type: 'number', unit: 'warnings' }).update({ value: 12, color: 'yellow' })
new Gauge('Deploy', { type: 'status', icon: Icons.Rocket }).update({ state: 'pass' })

await new Gauge('Bundle size', { type: 'bytes' }).track({ value: 412_000, max: 500_000 })
```

| `type`     | `value` is                 | Shown as                                        |
| ---------- | -------------------------- | ----------------------------------------------- |
| `percent`  | A fraction from `0` to `1` | `87%` (the default type)                        |
| `number`   | Any number, with a `unit`  | `12 warnings`                                   |
| `bytes`    | A size in bytes            | `412 kB`                                        |
| `duration` | A time in milliseconds     | `850ms`, `12.3s`, `2m 05s`                      |
| `status`   | Not used; set `state`      | `pass`, `warn`, `fail`, `pending`, or `skipped` |

| Field                   | Description                                                                                            |
| ----------------------- | ------------------------------------------------------------------------------------------------------ |
| `value`, `unit`         | The reading, and a unit for `number` gauges.                                                           |
| `max`                   | A limit or target. With it, non-percent gauges show `value / max` and a bar.                           |
| `previous`              | An earlier reading. With it, the gauge shows the change, such as `(+20 kB)`.                           |
| `state`                 | The state of a `status` gauge.                                                                         |
| `display`               | `'table'` (the default) lists the gauge in the run's gauge table; `'inline'` draws it on its own line. |
| `label`, `description`  | Short text shown with the gauge, and a longer explanation.                                             |
| `href`, `color`, `icon` | A link, and how to draw it.                                                                            |

`gauge.track(props)` is `update` plus memory: it reads the gauge's last value from the [`store`](#store), reports it as `previous`, and saves the new value for the next run. Values are remembered per job and branch; a branch with no earlier value compares against the default branch.

Gauges belong to the job that reports them, so two jobs can each have a gauge with the same name without overwriting each other.

`annotate()` and `gauge.update()` do not need to be awaited; the runner flushes pending requests before the job exits. `gauge.track()` reads the store, so await it.

## Colors and icons

`color` takes one of `red`, `orange`, `yellow`, `green`, `blue`, `purple`, or `gray` (also exported as the `Colors` list).

`icon` takes a name from the exported `Icons` object:

|             |              |              |            |               |
| ----------- | ------------ | ------------ | ---------- | ------------- |
| ✅ `Check`  | ❌ `X`       | ⚠️ `Warning` | ℹ️ `Info`  | 🔗 `Link`     |
| 🚀 `Rocket` | 📦 `Package` | ⚖️ `Scale`   | ⏱️ `Clock` | 🐛 `Bug`      |
| 🔒 `Lock`   | 🛡️ `Shield`  | 📊 `Chart`   | 🧪 `Flask` | 💻 `Code`     |
| 🎨 `Brush`  | 👀 `Eye`     | 🌐 `Globe`   | 📄 `File`  | 🗄️ `Database` |
| 🌿 `Branch` | 🏷️ `Tag`     | 🔥 `Flame`   | ⚡ `Zap`   | ✨ `Sparkles` |

Both are stored as plain strings and returned by the API as given, so other values are accepted; the names above are the ones the CLI and the GitHub Actions summary know how to draw.

## `store`

Per-repo JSON key/value store persisted across runs:

- `await store.get<T>(key)`: returns the stored value or `null`.
- `await store.set(key, value)`: stores any JSON-serializable value.
- `await store.delete(key)`: removes a key.

## `context`

The job's `JobContext`: `{ id, name, repo, run: { id }, branch: { name, sha }, defaultBranch, inputs }`.

## `inputs`

The values the job was run with, as strings, keyed by the names declared under `inputs` in its [config](config.md#when-a-job-runs). Defaults are filled in, so a declared input with a default is always present.

```ts
import { inputs, run } from 'ponton'

const dryRun = inputs['dry-run'] !== 'false'
await run(`cargo publish${dryRun ? ' --dry-run' : ''}`, { label: `Publish ${inputs.version}` })
```

## `stop(code?)`

Ends the job immediately with the given exit code (default `0`, a pass). Commands still running are killed and pending annotations and gauge updates are sent first. It works by throwing, so code after it does not run; do not call it inside a `try` block that would catch it.

## `fail(message)`

Fails the job with a message. Unlike throwing an ordinary error, the log shows only the message, without a stack trace; use it for expected failures such as a check that did not pass. `Failure` is the error class it throws.

TypeScript types `JobContext`, `RunOptions`, `RunResult`, `Annotation`, `Level`, `GaugeProps`, `GaugeType`, `GaugeState`, `GaugeDisplay`, `Color`, and `Icon` are also exported from `'ponton'`.

[Writing jobs](jobs.md) · [Recipes](recipes.md) · [GitHub Actions](github-actions.md) · [SDK exports](../packages/sdk/index.ts) · [Step runner](../packages/sdk/run.ts)
