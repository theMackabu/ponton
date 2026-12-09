import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { promisify } from 'node:util'

const exec = promisify(execFile)

async function git(...args: string[]): Promise<string> {
  try {
    const { stdout } = await exec('git', args, {
      maxBuffer: 64 * 1024 * 1024,
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
    })
    return stdout
  } catch (err) {
    const e = err as { stderr?: string; message: string }
    throw new Error(
      `git ${args
        .filter((a) => !a.startsWith('-'))
        .slice(0, 2)
        .join(' ')}: ${(e.stderr || e.message).trim()}`,
    )
  }
}

export function validBranch(name: string): boolean {
  return /^[^\s~^:?*[\\-][^\s~^:?*[\\]*$/.test(name) && !name.includes('..') && !name.endsWith('/')
}

export async function sync(url: string, mirror: string): Promise<void> {
  if (!existsSync(mirror)) {
    await git('clone', '--quiet', '--mirror', '--', url, mirror)
    return
  }
  await git('--git-dir', mirror, 'remote', 'set-url', 'origin', url)
  await git('--git-dir', mirror, 'fetch', '--quiet', '--prune', 'origin')
}

export async function resolveCommit(mirror: string, rev: string): Promise<string | null> {
  try {
    return (
      await git('--git-dir', mirror, 'rev-parse', '--verify', '--quiet', '--end-of-options', `${rev}^{commit}`)
    ).trim()
  } catch {
    return null
  }
}

export async function listFiles(mirror: string, sha: string, dir: string): Promise<string[]> {
  const out = await git('--git-dir', mirror, 'ls-tree', '-z', sha, `${dir}/`)
  return out
    .split('\0')
    .filter(Boolean)
    .map((entry) => {
      const [meta, path] = entry.split('\t')
      return { type: meta.split(' ')[1], name: path.slice(dir.length + 1) }
    })
    .filter((e) => e.type === 'blob')
    .map((e) => e.name)
}

export async function readFile(mirror: string, sha: string, path: string): Promise<string | null> {
  try {
    return await git('--git-dir', mirror, 'show', `${sha}:${path}`)
  } catch {
    return null
  }
}

export async function defaultBranch(mirror: string): Promise<string> {
  try {
    return (await git('--git-dir', mirror, 'symbolic-ref', '--short', 'HEAD')).trim()
  } catch {
    return 'main'
  }
}

export async function subject(mirror: string, sha: string): Promise<string> {
  return (await git('--git-dir', mirror, 'log', '-1', '--format=%s', sha)).trim()
}

export async function checkout(mirror: string, sha: string, branch: string, dir: string): Promise<void> {
  await git('clone', '--quiet', '--no-checkout', '--', mirror, dir)
  await git('-C', dir, 'checkout', '--quiet', '-B', branch, sha)
}
