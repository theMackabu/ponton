# Configuration

Optional per-job configuration lives in `.ponton/<job>.config.json` and merges over `.ponton/base.config.json`.

```json
{
  "extends": "big.config.json",
  "label": "Type checking",
  "size": "medium",
  "image": "node:24-alpine",
  "env": { "FOO": "bar" },
  "timeout": 30
}
```

| Field | Default | Description |
| --- | --- | --- |
| `extends` | — | Another JSON config file directly in `.ponton/` to inherit from. `env` objects are shallow-merged. |
| `label` | Derived from filename | Display name for the job. |
| `size` | `micro` | Named preset or `{ "cores": number, "memory_mb"?: number }`. |
| `image` | `node:24` | Any container image with a shell (glibc or Alpine/musl). Overridden by `dockerfile` if set. |
| `dockerfile` | — | Path inside the repo to a Dockerfile, built with the repo root as context and used instead of `image`. |
| `env` | `{}` | Static environment variables passed to the job. |
| `timeout` | `60` | Job timeout in minutes. |

## Sizes

| Preset | Cores | Memory |
| --- | --- | --- |
| `micro` | 1 | 2048 MB |
| `small` | 1 | 4096 MB |
| `medium` | 2 | 8192 MB |
| `large` | 4 | 16384 MB |

Custom `{ cores, memory_mb }` values snap `cores` to the nearest of `1`, `2`, `4`, `8`, or `16`, and clamp `memory_mb` to `2048`–`8192` MB per core.

## Environment and secrets

Repo secrets are injected into the job environment (overriding `config.env`) and masked in logs. Jobs also receive:

- `CI=true`
- `PONTON_REPO`, `PONTON_BRANCH`, `PONTON_SHA`
- `PONTON_RUN_ID`, `PONTON_JOB_ID`, `PONTON_JOB_NAME`

Secret names starting with `PONTON_` or equal to `CI` are reserved.

[Execution](execution.md) · [Writing jobs](jobs.md) · [Config resolver](../src/server/config.ts)
