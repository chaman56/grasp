import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { devNull, tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { onTestFinished } from 'vitest'
import type { FnNode } from '../src/shared/types'

/** An empty temporary folder, removed when the test ends. */
export function tempDir(): string {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'grasp-test-')))
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

export interface Repo {
  root: string
  git(...args: string[]): string
  write(path: string, text: string): void
  commit(message: string): string
}

/** A temporary git repository on branch `main`, isolated from the developer's own git config. */
export function tempRepo(): Repo {
  const root = tempDir()
  const env = { ...process.env, GIT_CONFIG_GLOBAL: devNull, GIT_CONFIG_NOSYSTEM: '1' }
  const git = (...args: string[]): string => execFileSync('git', args, { cwd: root, env, encoding: 'utf8', stdio: 'pipe' }).trim()
  git('init', '-q', '-b', 'main')
  git('config', 'user.name', 'Test')
  git('config', 'user.email', 'test@example.com')
  git('config', 'core.autocrlf', 'false')
  return {
    root,
    git,
    write(path, text) {
      mkdirSync(dirname(join(root, path)), { recursive: true })
      writeFileSync(join(root, path), text)
    },
    commit(message) {
      git('add', '-A')
      git('commit', '-q', '--allow-empty', '-m', message)
      return git('rev-parse', 'HEAD')
    },
  }
}

export function fnNode(id: string, patch: Partial<FnNode> = {}): FnNode {
  const [path = '', name = ''] = id.split('#')
  return {
    id, name, kind: 'function', path, startLine: 1, endLine: 1, hash: id, added: 1, removed: 0, change: 'modified',
    before: null, after: null, callers: 0, sinks: [], tests: 0, isTest: false, risk: 0, tier: 'low', ...patch,
  }
}
