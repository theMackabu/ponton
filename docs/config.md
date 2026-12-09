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

A job can also keep its settings next to it in `.ponton/<job>.config.json`, with shared settings in `.ponton/base.config.json`. Both styles can be mixed. Settings are merged in this order, later ones winning: `base.config.json`, `defaults`, `jobs.<name>`, `<job>.config.json`. `env` objects are merged key by key.

| Field        | Default               | Description                                                                                                                                         |
| ------------ | --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `extends`    | —                     | Settings to inherit: the name of a preset or another job in `config.json`, or a JSON config file directly in `.ponton/` (a name ending in `.json`). |
| `label`      | Derived from filename | Display name for the job.                                                                                                                           |
| `size`       | `micro`               | Named preset or `{ "cores": number, "memory_mb"?: number }`.                                                                                        |
| `image`      | `node:26`             | Any container image with a shell (glibc or Alpine/musl). Overridden by `dockerfile` if set.                                                         |
| `dockerfile` | —                     | Path inside the repo to a Dockerfile, built with the repo root as context and used instead of `image`.                                              |
| `env`        | `{}`                  | Static environment variables passed to the job.                                                                                                     |
| `timeout`    | `60`                  | Job timeout in minutes.                                                                                                                             |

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
