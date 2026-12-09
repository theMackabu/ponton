import { spawn, type ChildProcess } from 'node:child_process'
import { constants } from 'node:os'
import { api, background, mode } from './client.ts'
import { command as workflowCommand } from './github.ts'

export interface RunOptions {
  cwd?: string
  clearEnv?: boolean
  env?: Record<string, string>
  expectedCode?: number
  allowAnyCode?: boolean
  pipe?: boolean
  label?: string
  timeout?: number
}

export interface RunResult {
  exitCode: number
  stdout: string
  stderr: string
  output: string
  durationMs: number
}

export class RunError extends Error {
  result: RunResult
  constructor(message: string, result: RunResult) {
    super(message)
    this.name = 'RunError'
    this.result = result
  }
}

const children = new Set<ChildProcess>()

function killGroup(child: ChildProcess, signal: NodeJS.Signals = 'SIGKILL') {
  if (!child.pid) return
  try {
    process.kill(-child.pid, signal)
  } catch {
    child.kill(signal)
  }
}

export function killChildren(): void {
  for (const child of children) killGroup(child)
}

export function run(
  command: string,
  options: RunOptions = {},
): Promise<RunResult> {
  const {
    cwd,
    env,
    clearEnv = false,
    expectedCode = 0,
    allowAnyCode = false,
    pipe = true,
    label,
    timeout,
  } = options
  if (mode === 'github') workflowCommand('group', {}, label ?? command)
  else if (label) console.log(`\n▸ ${label}`)
  console.log(`${label || mode === 'github' ? '' : '\n'}$ ${command}`)
  const startedAt = new Date()

  return new Promise<RunResult>((resolve, reject) => {
    const child = spawn('bash', ['-c', command], {
      cwd,
      env: { ...(clearEnv ? {} : process.env), ...env },
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: true,
    })
    children.add(child)

    let stdout = ''
    let stderr = ''
    let output = ''
    let timedOut = false
    child.stdout.setEncoding('utf8').on('data', (s: string) => {
      stdout += s
      output += s
      if (pipe) process.stdout.write(s)
    })
    child.stderr.setEncoding('utf8').on('data', (s: string) => {
      stderr += s
      output += s
      if (pipe) process.stderr.write(s)
    })

    const timer = timeout
      ? setTimeout(() => {
          timedOut = true
          killGroup(child)
        }, timeout)
      : undefined

    child.on('error', (err) => {
      clearTimeout(timer)
      children.delete(child)
      reject(err)
    })
    child.on('close', (code, signal) => {
      clearTimeout(timer)
      children.delete(child)
      if (mode === 'github') workflowCommand('endgroup')
      const exitCode = code ?? 128 + (signal ? constants.signals[signal] : 0)
      const result: RunResult = {
        exitCode,
        stdout,
        stderr,
        output,
        durationMs: Date.now() - startedAt.getTime(),
      }
      if (mode === 'server') {
        const step = {
          label: label ?? null,
          command,
          exitCode,
          durationMs: result.durationMs,
          startedAt: startedAt.toISOString(),
        }
        background('step report', () => api('POST', '/job/steps', step))
      }
      if (timedOut)
        reject(
          new RunError(
            `Command timed out after ${timeout}ms: ${command}`,
            result,
          ),
        )
      else if (!allowAnyCode && exitCode !== expectedCode)
        reject(
          new RunError(
            `Command exited with code ${exitCode} (expected ${expectedCode}): ${command}`,
            result,
          ),
        )
      else resolve(result)
    })
  })
}
