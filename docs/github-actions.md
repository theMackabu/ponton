# GitHub Actions

The repository root is a composite GitHub Action that runs `.ponton/` jobs directly on a GitHub runner without a Ponton server.

```yaml
steps:
  - uses: actions/checkout@v7
  - uses: OWNER/ponton@main
    env:
      VERCEL_TOKEN: ${{ secrets.VERCEL_TOKEN }}
```

By default, every job file runs sequentially on one runner. See [examples/github-workflow.yml](examples/github-workflow.yml) to fan jobs out in parallel across separate runners using the `matrix` output as a matrix.

## Inputs and outputs

| Input          | Default | Description                                                                                                             |
| -------------- | ------- | ----------------------------------------------------------------------------------------------------------------------- |
| `job`          | `""`    | Name of one job to run (filename without extension). Empty runs every job that is not manual and applies to the branch. |
| `inputs`       | `""`    | Inputs for the job named by `job`, one `KEY=VALUE` per line.                                                            |
| `list-only`    | `false` | Set only the `matrix` output without running any jobs.                                                                  |
| `store`        | `true`  | Persist `store` between workflow runs with `actions/cache`.                                                             |
| `node-version` | `26`    | Node.js version to install via `actions/setup-node` (must be 24+).                                                      |

The action sets one output, `matrix`: a JSON array of `{ job, label }` objects for a matrix `include`, so each matrix job can be named by its label. Manual jobs and jobs that do not apply to the branch are left out.

A manual job, such as a release, is run from its own workflow by naming it. [examples/release-workflow.yml](examples/release-workflow.yml) does this from `workflow_dispatch`, passing the workflow's inputs through: GitHub keeps the trigger, permissions, and secrets, and the job file holds the logic.

## SDK and config behavior

- `run()` wraps each command's output in a `::group::` / `::endgroup::` collapsible block.
- `annotate()` with `filename` emits an inline diff annotation, shown as a notice, warning, or error according to its `level`. Links and attachments emit notices and are appended to the job summary.
- `Gauge` updates render in `$GITHUB_STEP_SUMMARY` as a table: icon, name, color, a bar when the gauge has a ratio (percent gauges, and any gauge with a `max`), value, and change from the previous value, with a Details column when a gauge has a `label` or `description`. A gauge with `display: 'inline'` is drawn on its own line under the table instead.
- `store` is backed by a JSON file restored and saved with `actions/cache`, scoped per job in a matrix with branch and default-branch fallback.
- Secrets come from step `env`. Job config `env` and `label` apply; `size`, `image`, `dockerfile`, and `timeout` are ignored because GitHub controls the runner.

[SDK reference](sdk.md) · [Action definition](../action.yml) · [Matrix workflow](examples/github-workflow.yml) · [Self-test workflow](../.github/workflows/ponton.yml) · [GitHub adapter](../packages/sdk/backends/github.ts)
