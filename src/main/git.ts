import { execFile } from 'node:child_process'
import type { GitInfo, Mode } from '../shared/types'

const MAX_OUTPUT = 256 * 1024 * 1024

function git(root: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      'git',
      // A repository's own config must not be able to start programs (fsmonitor) or reinterpret file names as patterns.
      ['--literal-pathspecs', '-c', 'core.quotePath=false', '-c', 'core.fsmonitor=false', ...args],
      { cwd: root, maxBuffer: MAX_OUTPUT, timeout: 60_000 },
      (error, stdout, stderr) => {
        if (error) reject(new Error(error.killed && !error.code ? 'git took too long and was stopped.' : stderr.trim() || error.message))
        else resolve(stdout)
      },
    )
  })
}

async function tryGit(root: string, args: string[]): Promise<string | null> {
  return (await tryGitRaw(root, args))?.trim() ?? null
}

export async function isGitRepo(root: string): Promise<boolean> {
  return (await tryGit(root, ['rev-parse', '--show-toplevel'])) !== null
}

async function defaultBranch(root: string): Promise<string | null> {
  const remoteHead = await tryGit(root, ['symbolic-ref', '--quiet', '--short', 'refs/remotes/origin/HEAD'])
  if (remoteHead) return remoteHead
  for (const candidate of ['main', 'master', 'origin/main', 'origin/master']) {
    if (await tryGit(root, ['rev-parse', '--verify', '--quiet', `${candidate}^{commit}`])) return candidate
  }
  return null
}

/** Resolves what the diff is taken against. Branch mode on the default branch itself falls back to HEAD. */
export async function gitInfo(root: string, mode: Mode): Promise<GitInfo> {
  const branch = (await tryGit(root, ['symbolic-ref', '--quiet', '--short', 'HEAD'])) ?? 'detached HEAD'
  const head = await tryGit(root, ['rev-parse', '--verify', '--quiet', 'HEAD^{commit}'])
  if (!head) return { branch, base: null, baseLabel: 'no commits yet' }
  if (mode === 'lastCommit') {
    const parent = await tryGit(root, ['rev-parse', '--verify', '--quiet', 'HEAD^'])
    return parent
      ? { branch, base: parent, target: head, baseLabel: 'last commit' }
      : { branch, base: null, target: head, baseLabel: 'first commit' }
  }
  if (mode === 'branch') {
    const target = await defaultBranch(root)
    const base = target ? await tryGit(root, ['merge-base', 'HEAD', target]) : null
    if (target && base && base !== head) return { branch, base, baseLabel: `vs ${target}` }
    if (target && base && target !== branch && target !== `origin/${branch}`) return { branch, base, baseLabel: `no commits since ${target} · uncommitted only` }
  }
  return { branch, base: head, baseLabel: mode === 'branch' ? 'on default branch · uncommitted only' : 'uncommitted' }
}

// Pins everything user or repository config could change about the output that `parseDiff` reads.
const DIFF_FORMAT = ['--no-color', '--no-ext-diff', '--no-textconv', '--submodule=short', '--src-prefix=a/', '--dst-prefix=b/', '--relative', '-M']

/** Diff of the working tree (including staged and unstaged changes) against `base`. */
export function diffAgainst(root: string, base: string, context: number, paths: string[] = []): Promise<string> {
  return git(root, ['diff', ...DIFF_FORMAT, `-U${context}`, base, '--', ...paths])
}

/** Diff between two fixed commits, excluding working tree changes. */
export function diffBetween(root: string, base: string, target: string, context: number, paths: string[] = []): Promise<string> {
  return git(root, ['diff', ...DIFF_FORMAT, `-U${context}`, base, target, '--', ...paths])
}

/** Diff a root commit against the empty tree. */
export function diffCommit(root: string, target: string, context: number, paths: string[] = []): Promise<string> {
  return git(root, ['show', '--format=', ...DIFF_FORMAT, `-U${context}`, '--root', target, '--', ...paths])
}

export async function untrackedFiles(root: string): Promise<string[]> {
  return splitZ(await git(root, ['ls-files', '-z', '--others', '--exclude-standard']))
}

export async function listFiles(root: string): Promise<string[]> {
  // Files with merge conflicts are listed once per conflicting version.
  return [...new Set(splitZ(await git(root, ['ls-files', '-z', '--cached', '--others', '--exclude-standard'])))]
}

export async function listFilesAt(root: string, commit: string): Promise<string[]> {
  return splitZ(await git(root, ['ls-tree', '-r', '-z', '--name-only', commit]))
}

/** Tracked files whose working-tree content differs from `commit`. */
export async function filesDifferingFrom(root: string, commit: string): Promise<string[]> {
  return splitZ(await git(root, ['diff', '-z', '--name-only', '--no-renames', '--no-ext-diff', '--relative', commit, '--']))
}

/** The path `path` had at `base` when it was renamed since, else null. */
export async function renamedFrom(root: string, base: string, target: string | undefined, path: string): Promise<string | null> {
  const output = await git(root, ['diff', '-z', '--name-status', '--diff-filter=R', '--no-ext-diff', '--relative', '-M', base, ...(target ? [target] : []), '--'])
  const fields = splitZ(output)
  for (let i = 0; i + 2 < fields.length; i += 3) if (fields[i + 2] === path) return fields[i + 1] ?? null
  return null
}

function splitZ(output: string): string[] {
  return output.split('\0').filter(Boolean)
}

/** File content at `base`, or null when it didn't exist there. `./` makes the path relative to `root`. */
export function showAtBase(root: string, base: string, path: string): Promise<string | null> {
  return tryGitRaw(root, ['show', `${base}:./${path}`])
}

async function tryGitRaw(root: string, args: string[]): Promise<string | null> {
  try {
    return await git(root, args)
  } catch {
    return null
  }
}
