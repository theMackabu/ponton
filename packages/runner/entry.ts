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

const ext = import.meta.url.endsWith('.ts') ? 'ts' : 'js'
const sdkUrl = new URL(`../sdk/index.${ext}`, import.meta.url).href
const recipesUrl = new URL(`../recipes/index.${ext}`, import.meta.url).href
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === 'ponton') return { url: sdkUrl, shortCircuit: true }
    if (specifier === 'ponton/recipes') return { url: recipesUrl, shortCircuit: true }
    return nextResolve(specifier, context)
  },
})

const internalUrl = new URL(`../sdk/internal.${ext}`, import.meta.url).href
const sdk: typeof import('../sdk/index.ts') = await import(sdkUrl)
const internal: typeof import('../sdk/internal.ts') = await import(internalUrl)

process.on('SIGTERM', () => {
  internal.killChildren()
  process.exit(143)
})

let finishing = false
async function finish(code: number): Promise<never> {
  if (finishing) return new Promise<never>(() => {})
  finishing = true
  internal.killChildren()
  await internal.flush()
  process.exit(code)
}

function failure(err: unknown): number {
  if (err instanceof internal.StopSignal) return err.code
  const expected = err instanceof sdk.RunError || err instanceof sdk.Failure
  console.error(`\n${expected ? err.message : err instanceof Error ? (err.stack ?? err.message) : err}`)
  return 1
}

process.on('uncaughtException', (err) => void finish(failure(err)))
process.on('unhandledRejection', (err) => void finish(failure(err)))

let exitCode = 0
try {
  const mod = await import(pathToFileURL(file).href)
  const exported = mod.default?.default ?? mod.default
  if (typeof exported === 'function' || Array.isArray(exported)) {
    throw new Error(`${file}: a job is the file's top-level code; move the default export's body to the top level`)
  }
} catch (err) {
  exitCode = failure(err)
}

await finish(exitCode)
