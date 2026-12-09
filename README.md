# ponton

Scriptable, push-triggered CI server with zero runtime dependencies. Jobs are TypeScript files in `.ponton/`; the server runs them on every push and exposes logs, steps, gauges, and annotations over an HTTP API. No UI. Inspired by Pierre CI.

With Node.js 24+, git, and Docker (optional with `--executor host`) installed, link the CLI from the checkout and run a repo's jobs locally:

```sh
ant add -g "ponton@link:../../Developer/ponton"   # path to this checkout, relative to ~/.ant/pkg
ponton run
```

Or start the server and trigger a run on a repository:

```sh
ponton serve
ponton repo add myapp git@github.com:me/myapp.git
ponton trigger myapp main --wait
```

[Write a job](docs/jobs.md) · [SDK reference](docs/sdk.md) · [Recipes](docs/recipes.md) · [Configuration](docs/config.md) · [Server and CLI](docs/server.md) · [HTTP API](docs/api.md) · [GitHub Actions](docs/github-actions.md) · [All docs](docs/index.md)
