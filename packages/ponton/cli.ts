#!/usr/bin/env node
import { fail, flags, positionals, USAGE } from './args.ts'
import { local } from './commands/local.ts'
import { hook, repo, secret } from './commands/repo.ts'
import { branch, cancel, logs, runs, status, trigger } from './commands/runs.ts'
import { serve } from './commands/serve.ts'

const commands: Record<string, (args: string[]) => unknown> = {
  serve,
  repo,
  secret,
  hook,
  trigger,
  runs,
  status,
  branch,
  logs,
  cancel,
  run: local,
}

const [name, ...args] = positionals
if (flags.help || !name) {
  console.log(USAGE)
  process.exit(name || flags.help ? 0 : 1)
}

const command = commands[name] ?? fail(`unknown command "${name}"\n\n${USAGE}`)
await command(args)
