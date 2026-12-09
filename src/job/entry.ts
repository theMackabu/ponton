import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { pathToFileURL } from 'node:url';

const file = process.argv[2];
if (!file) {
  console.error('usage: entry.ts <job file>');
  process.exit(2);
}

if (process.env.PONTON_ENV_FILE) {
  Object.assign(process.env, JSON.parse(readFileSync(process.env.PONTON_ENV_FILE, 'utf8')));
  delete process.env.PONTON_ENV_FILE;
}

const sdkUrl = new URL('./sdk/index.ts', import.meta.url).href;
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === 'ponton') return { url: sdkUrl, shortCircuit: true };
    return nextResolve(specifier, context);
  },
});

const sdk: typeof import('./sdk/index.ts') = await import(sdkUrl);

process.on('SIGTERM', () => {
  sdk.__killChildren();
  process.exit(143);
});

const context = JSON.parse(process.env.PONTON_CONTEXT ?? '{}');

let exitCode = 0;
try {
  const mod = await import(pathToFileURL(file).href);
  const exported = mod.default?.default ?? mod.default;
  const tasks = Array.isArray(exported) ? exported : [exported];
  if (!tasks.length || tasks.some((t) => typeof t !== 'function')) {
    throw new Error(`${file} must default-export a function or an array of functions`);
  }
  for (const task of tasks) {
    const result = await task(context);
    if (typeof result === 'number' && result !== 0) {
      console.error(`\nJob returned exit code ${result}`);
      exitCode = result;
      break;
    }
  }
} catch (err) {
  console.error(`\n${err instanceof sdk.RunError ? err.message : err instanceof Error ? (err.stack ?? err.message) : err}`);
  exitCode = 1;
}

sdk.__killChildren();
await sdk.__flush();
process.exit(exitCode);
