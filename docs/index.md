# Ponton docs

To follow a push from trigger to exit, start with [push triggers](server.md#push-triggers), then follow [job discovery](jobs.md), [image preparation and execution](execution.md), and the [job runner](../packages/runner/entry.ts).

| Where to start                      | What it covers                                                             |
| ----------------------------------- | -------------------------------------------------------------------------- |
| [Writing jobs](jobs.md)             | `.ponton/` file discovery, job context, exit codes, and local runs         |
| [SDK reference](sdk.md)             | `run`, `annotate`, `Gauge`, `store`, colors, and icons                     |
| [Recipes](recipes.md)               | Ready-made jobs: typecheck, lint, formatting, tests, and bundle size       |
| [Configuration](config.md)          | Per-job JSON configs, `extends`, sizing, images, Dockerfiles, and env vars |
| [Server and CLI](server.md)         | `ponton serve`, CLI commands, secrets, webhooks, git hooks, and storage    |
| [Execution](execution.md)           | Docker and host executors, image wrapping, timeouts, and cancellation      |
| [HTTP API](api.md)                  | REST endpoints, authentication, webhooks, and SSE log streaming            |
| [GitHub Actions](github-actions.md) | Running `.ponton/` jobs on GitHub runners without a server                 |
| [Development](development.md)       | Running tests, Docker end-to-end checks, typechecking, and migrations      |
