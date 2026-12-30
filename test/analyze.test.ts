import { symlinkSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { analyze, Cancelled } from '../src/main/analyze'
import type { Mode } from '../src/shared/types'
import { tempDir, tempRepo } from './helpers'

const run = (root: string, mode: Mode) => analyze(root, mode, () => undefined, new AbortController().signal)
const changed = async (root: string, mode: Mode) => (await run(root, mode)).nodes.map((n) => `${n.change} ${n.id}`).sort()
const fn = (name: string, body = 'return 1') => `export function ${name}() {\n  ${body}\n}\n`

describe('git modes', () => {
  /** main has a(); the branch commits b(), then c(); the working tree edits a() and adds d(). */
  function layered() {
    const repo = tempRepo()
    repo.write('a.ts', fn('a'))
    const base = repo.commit('base')
    repo.git('switch', '-q', '-c', 'feature')
    repo.write('b.ts', fn('b'))
    const parent = repo.commit('b')
    repo.write('c.ts', fn('c'))
    const head = repo.commit('c')
    repo.write('a.ts', fn('a', 'return 2'))
    repo.write('d.ts', fn('d'))
    return { ...repo, base, parent, head }
  }

  test('branch covers commits since the default branch plus the working tree', async () => {
    const repo = layered()
    const result = await run(repo.root, 'branch')
    expect(result.git).toEqual({ branch: 'feature', base: repo.base, baseLabel: 'vs main' })
    expect(await changed(repo.root, 'branch')).toEqual(['added b.ts#b', 'added c.ts#c', 'added d.ts#d', 'modified a.ts#a'])
  })

  test('last commit covers only HEAD against its parent', async () => {
    const repo = layered()
    const result = await run(repo.root, 'lastCommit')
    expect(result.git).toEqual({ branch: 'feature', base: repo.parent, target: repo.head, baseLabel: 'last commit' })
    expect(await changed(repo.root, 'lastCommit')).toEqual(['added c.ts#c'])
  })

  test('uncommitted covers the working tree, including untracked files', async () => {
    const repo = layered()
    expect(await changed(repo.root, 'uncommitted')).toEqual(['added d.ts#d', 'modified a.ts#a'])
  })

  test('branch mode on the default branch, or without commits past it, shows uncommitted changes', async () => {
    const repo = tempRepo()
    repo.write('a.ts', fn('a'))
    const head = repo.commit('one')
    expect((await run(repo.root, 'branch')).git).toEqual({ branch: 'main', base: head, baseLabel: 'on default branch · uncommitted only' })
    repo.git('switch', '-q', '-c', 'feature')
    expect((await run(repo.root, 'branch')).git?.baseLabel).toBe('no commits since main · uncommitted only')
  })

  test('a repository without commits treats every file as new', async () => {
    const repo = tempRepo()
    repo.write('a.ts', fn('a'))
    expect((await run(repo.root, 'lastCommit')).git).toMatchObject({ base: null, baseLabel: 'no commits yet' })
    expect(await changed(repo.root, 'branch')).toEqual(['added a.ts#a'])
  })
})

describe('last commit', () => {
  test('a root commit is all new', async () => {
    const repo = tempRepo()
    repo.write('a.ts', fn('a'))
    const head = repo.commit('one')
    const result = await run(repo.root, 'lastCommit')
    expect(result.git).toEqual({ branch: 'main', base: null, target: head, baseLabel: 'first commit' })
    expect(result.nodes.map((n) => [n.id, n.change, n.added])).toEqual([['a.ts#a', 'added', 3]])
  })

  test('reads committed code even when the working tree has moved on', async () => {
    const repo = tempRepo()
    repo.write('a.ts', fn('a'))
    repo.write('caller.ts', fn('caller', 'a()'))
    repo.commit('one')
    repo.write('a.ts', fn('a', 'return 2'))
    repo.commit('two')
    const clean = await run(repo.root, 'lastCommit')
    repo.write('a.ts', `// moved down\n\n${fn('a', 'return 3')}`)
    repo.write('caller.ts', 'nothing here\n')
    repo.write('stray.ts', fn('stray', 'a()'))
    expect(await run(repo.root, 'lastCommit')).toEqual(clean)
    expect(clean.context.map((n) => n.id)).toEqual(['caller.ts#caller'])
  })

  test('skips minified files like the other modes do', async () => {
    const repo = tempRepo()
    repo.write('app.min.js', `function a(){${'b();'.repeat(1000)}}\n`)
    repo.commit('one')
    repo.write('app.min.js', 'edited\n')
    expect(await changed(repo.root, 'lastCommit')).toEqual(['added app.min.js#'])
  })
})

test('pairs renamed files and removed functions with their old version', async () => {
  const repo = tempRepo()
  repo.write('old.ts', ['a', 'b', 'c', 'd'].map((n) => fn(n)).join(''))
  repo.commit('one')
  repo.git('mv', 'old.ts', 'new.ts')
  repo.write('new.ts', ['a', 'b', 'c'].map((n) => fn(n)).join('').replace('return 1', 'return 2'))
  repo.commit('two')
  const { nodes, files } = await run(repo.root, 'lastCommit')
  expect(files).toEqual([{ path: 'new.ts', status: 'renamed', added: 1, removed: 4 }])
  expect(nodes.map((n) => `${n.change} ${n.id}`)).toEqual(['modified new.ts#a', 'removed new.ts#d'])
})

test("is unaffected by the user's diff settings and by pattern characters in names", async () => {
  const repo = tempRepo()
  repo.write('app/[id]/page.ts', fn('page'))
  repo.commit('one')
  repo.git('config', 'diff.mnemonicPrefix', 'true')
  repo.git('config', 'color.ui', 'always')
  repo.write('app/[id]/page.ts', fn('page', 'return 2'))
  expect(await changed(repo.root, 'uncommitted')).toEqual(['modified app/[id]/page.ts#page'])
})

test('a file too large to parse gets a new hash whenever its change does, so marks expire', async () => {
  const repo = tempRepo()
  const big = 'line\n'.repeat(250_000)
  repo.write('big.txt', big)
  repo.commit('one')
  const hashAfter = async (text: string) => {
    repo.write('big.txt', big + text)
    return (await run(repo.root, 'uncommitted')).nodes[0]?.hash
  }
  const first = await hashAfter('one\n')
  expect(first).toBeTruthy()
  expect(await hashAfter('two\n')).not.toBe(first)
})

test('does not follow symlinks out of the project', async () => {
  const outside = tempRepo()
  outside.write('secret.ts', fn('secret'))
  const repo = tempRepo()
  repo.write('a.ts', fn('a'))
  repo.commit('one')
  symlinkSync(join(outside.root, 'secret.ts'), join(repo.root, 'link.ts'))
  expect(await changed(repo.root, 'uncommitted')).toEqual([])
})

test('a folder without git is scanned whole, minus dependencies', async () => {
  const repo = tempRepo()
  repo.write('plain/a.ts', fn('a'))
  repo.write('plain/node_modules/x/index.js', fn('x'))
  const dir = tempDir()
  const { cpSync } = await import('node:fs')
  cpSync(join(repo.root, 'plain'), dir, { recursive: true })
  const result = await run(dir, 'branch')
  expect(result).toMatchObject({ mode: 'all', git: null })
  expect(result.nodes.map((n) => n.id)).toEqual(['a.ts#a'])
})

test('stops when cancelled', async () => {
  const repo = tempRepo()
  repo.write('a.ts', fn('a'))
  repo.commit('one')
  await expect(analyze(repo.root, 'lastCommit', () => undefined, AbortSignal.abort())).rejects.toThrow(Cancelled)
})
