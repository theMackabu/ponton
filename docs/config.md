# Configuration

Configuration is optional and lives in one file, `.ponton/config.json`:

```json
{
  "defaults": { "env": { "FOO": "bar" }, "timeout": 30 },
  "presets": {
    "big": { "size": "large" }
  },
  "jobs": {
    "typecheck": { "label": "Type checking" },
    "build": { "extends": "big", "image": "node:26-alpine" }
  }
}
```

- `defaults` applies to every job.
- `jobs.<name>` applies to the job in `.ponton/<name>.ts`. Jobs that are not listed just get the defaults.
- `presets` are named settings that jobs pull in with `extends`.

A job can instead keep its settings in its own file, `.ponton/<job>.config.json`, which takes the same fields. That file still inherits `defaults` and can `extends` a preset. A job is configured in one place or the other: having both a `jobs.<name>` entry and a `<job>.config.json` is an error.

| Field        | Default               | Description                                                                                                                                         |
| ------------ | --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `extends`    | —                     | The name of a preset, or of another job, in `config.json` to inherit settings from. `env` objects are merged key by key.                            |
| `label`      | Derived from filename | Display name for the job.                                                                                                                           |
| `size`       | `micro`               | Named preset or `{ "cores": number, "memory_mb"?: number }`.                                                                                        |
| `image`      | `node:26`             | Any container image with a shell (glibc or Alpine/musl). Overridden by `dockerfile` if set.                                                         |
| `dockerfile` | —                     | Path inside the repo to a Dockerfile, built with the repo root as context and used instead of `image`.                                              |
| `env`        | `{}`                  | Static environment variables passed to the job.                                                                                                     |
| `timeout`    | `60`                  | Job timeout in minutes.                                                                                                                             |
| `manual`     | `false`               | When `true`, the job runs only when asked for by name. See [When a job runs](#when-a-job-runs).                                                     |
| `branches`   | All branches          | Branch names or patterns the job runs on for pushes, such as `["main", "release/*"]`. `*` matches within one path segment and `**` across segments. |
| `inputs`     | `{}`                  | Values the job accepts when run by name. Each entry may set `required`, `default`, and `description`.                                               |

## When a job runs

By default every job runs on every push to every branch. Two settings narrow that:

```json
{
  "jobs": {
    "deploy-docs": { "branches": ["main"] },
    "publish": {
      "manual": true,
      "inputs": {
        "version": { "required": true, "description": "Version to publish" },
        "dry-run": { "default": "true" }
      }
    }
  }
}
```

- `branches` limits which pushes run the job.
- `manual` takes the job out of pushes, out of a bare `ponton run`, and out of the action's `matrix`. It runs only when named.

Naming a job is always explicit, so it runs a manual job and ignores `branches`:

| Where          | How                                                             |
| -------------- | --------------------------------------------------------------- |
| Server         | `ponton trigger myapp main --job publish --input version=1.2.3` |
| Local          | `ponton run publish --input version=1.2.3`                      |
| GitHub Actions | `job: publish` with `inputs` on the action                      |

A job reads its inputs from the `inputs` export of `'ponton'`; each is also set as `PONTON_INPUT_<NAME>` in its environment. An input that is not declared, or a required one that is missing, is rejected before anything runs. On the server, a run started by naming jobs does not cancel the branch's push-triggered run, and pushes do not cancel it.

## Sizes

| Preset   | Cores | Memory   |
| -------- | ----- | -------- |
| `micro`  | 1     | 2048 MB  |
| `small`  | 1     | 4096 MB  |
| `medium` | 2     | 8192 MB  |
| `large`  | 4     | 16384 MB |

Custom `{ cores, memory_mb }` values snap `cores` to the nearest of `1`, `2`, `4`, `8`, or `16`, and clamp `memory_mb` to `2048`–`8192` MB per core.

## Environment and secrets

Repo secrets are injected into the job environment (overriding `config.env`) and masked in logs. Jobs also receive:

- `CI=true`
- `PONTON_REPO`, `PONTON_BRANCH`, `PONTON_SHA`
- `PONTON_RUN_ID`, `PONTON_JOB_ID`, `PONTON_JOB_NAME`

Secret names starting with `PONTON_` or equal to `CI` are reserved.

[Execution](execution.md) · [Writing jobs](jobs.md) · [Config resolver](../packages/server/config.ts)
