import { readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { pathToFileURL } from 'node:url'

const file = process.argv[2]
if (!file) {
  console.error('usage: entry.ts <job file>')
  process.exit(2)
}

if (process.env.PONTON_ENV_FILE) {
  Object.assign(process.env, JSON.parse(readFileSync(process.env.PONTON_ENV_FILE, 'utf8')))
  delete process.env.PONTON_ENV_FILE
}

const sdkUrl = new URL('../sdk/index.ts', import.meta.url).href
const recipesUrl = new URL('../recipes/index.ts', import.meta.url).href
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === 'ponton') return { url: sdkUrl, shortCircuit: true }
    if (specifier === 'ponton/recipes') return { url: recipesUrl, shortCircuit: true }
    return nextResolve(specifier, context)
  },
})

const sdk: typeof import('../sdk/index.ts') = await import(sdkUrl)

process.on('SIGTERM', () => {
  sdk.__killChildren()
  process.exit(143)
})

let finishing = false
async function finish(code: number): Promise<never> {
  if (finishing) return new Promise<never>(() => {})
  finishing = true
  sdk.__killChildren()
  await sdk.__flush()
  process.exit(code)
}

function failure(err: unknown): number {
  if (err instanceof sdk.__StopSignal) return err.code
  console.error(
    `\n${err instanceof sdk.RunError ? err.message : err instanceof Error ? (err.stack ?? err.message) : err}`,
  )
  return 1
}

process.on('uncaughtException', (err) => void finish(failure(err)))
process.on('unhandledRejection', (err) => void finish(failure(err)))

let exitCode = 0
try {
  const mod = await import(pathToFileURL(file).href)
  const exported = mod.default?.default ?? mod.default
  const script = exported === undefined || (typeof exported === 'object' && !Array.isArray(exported))
  const tasks = script ? [] : Array.isArray(exported) ? exported : [exported]
  if (tasks.some((t) => typeof t !== 'function')) {
    throw new Error(`${file}: a default export must be a function or an array of functions`)
  }
  for (const task of tasks) {
    const result = await task(sdk.context)
    if (typeof result === 'number' && result !== 0) {
      console.error(`\nJob returned exit code ${result}`)
      exitCode = result
      break
    }
  }
} catch (err) {
  exitCode = failure(err)
}

await finish(exitCode)
