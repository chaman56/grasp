import { symlinkSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test, vi } from 'vitest'
import { fileLines } from '../src/main/lines'
import type { DiffLine, LensApi } from '../src/shared/types'
import { tempDir, tempRepo } from './helpers'

const show = (lines: DiffLine[]) => lines.map((l) => l.kind + l.text).filter((l) => l.trim())

describe('fileLines', () => {
  test('a fixed commit never shows working-tree edits', async () => {
    const repo = tempRepo()
    repo.write('a.txt', 'one\n')
    const base = repo.commit('one')
    repo.write('a.txt', 'two\n')
    const target = repo.commit('two')
    repo.write('a.txt', 'uncommitted\n')
    expect(show(await fileLines(repo.root, 'a.txt', base, target))).toEqual(['-one', '+two'])
    expect(show(await fileLines(repo.root, 'a.txt', target))).toEqual(['-two', '+uncommitted'])
  })

  test('a root commit shows the committed file as added', async () => {
    const repo = tempRepo()
    repo.write('a.txt', 'one\n')
    const target = repo.commit('one')
    repo.write('a.txt', 'uncommitted\n')
    expect(show(await fileLines(repo.root, 'a.txt', null, target))).toEqual(['+one'])
  })

  test('a file without line changes is read at the commit, not from disk', async () => {
    const repo = tempRepo()
    repo.write('a.txt', 'one\n')
    const base = repo.commit('one')
    const target = repo.commit('empty')
    repo.write('a.txt', 'uncommitted\n')
    expect(show(await fileLines(repo.root, 'a.txt', base, target))).toEqual([' one'])
    await expect(fileLines(repo.root, 'missing.txt', base, target)).rejects.toThrow('does not exist')
  })

  test('a renamed file shows only its real changes', async () => {
    const repo = tempRepo()
    repo.write('old.txt', 'a\nb\nc\nd\n')
    const base = repo.commit('one')
    repo.git('mv', 'old.txt', 'new.txt')
    repo.write('new.txt', 'a\nb\nc\nD\n')
    const target = repo.commit('two')
    const expected = [' a', ' b', ' c', '-d', '+D']
    expect(show(await fileLines(repo.root, 'new.txt', base, target))).toEqual(expected)
    expect(show(await fileLines(repo.root, 'new.txt', base))).toEqual(expected)
  })

  test('names that look like git pathspec syntax are taken literally', async () => {
    const repo = tempRepo()
    repo.write(':note.txt', 'one\n')
    const base = repo.commit('one')
    repo.write(':note.txt', 'two\n')
    expect(show(await fileLines(repo.root, ':note.txt', base))).toEqual(['-one', '+two'])
  })

  test('a deleted empty file has no lines', async () => {
    const repo = tempRepo()
    repo.write('empty.txt', '')
    const base = repo.commit('one')
    repo.git('rm', '-q', 'empty.txt')
    expect(await fileLines(repo.root, 'empty.txt', base)).toEqual([])
  })

  test('refuses to read outside the project', async () => {
    const outside = tempDir()
    const repo = tempRepo()
    repo.write('inside.txt', 'fine')
    symlinkSync(outside, join(repo.root, 'link'))
    const other = tempRepo()
    other.write('secret.txt', 'secret')
    symlinkSync(join(other.root, 'secret.txt'), join(repo.root, 'secret.txt'))
    expect(show(await fileLines(repo.root, 'inside.txt', null))).toEqual([' fine'])
    await expect(fileLines(repo.root, 'secret.txt', null)).rejects.toThrow('outside the project')
    await expect(fileLines(repo.root, '../x', null)).rejects.toThrow()
  })
})

test('the preload bridge passes every fileLines argument on', async () => {
  const invoke = vi.fn()
  let api: LensApi | undefined
  vi.doMock('electron', () => ({
    contextBridge: { exposeInMainWorld: (_name: string, value: LensApi) => (api = value) },
    ipcRenderer: { invoke, on: vi.fn(), off: vi.fn() },
  }))
  await import('../src/preload/index')
  void api?.fileLines('/root', 'a.ts', 'base', 'target')
  expect(invoke).toHaveBeenCalledWith('project:file', '/root', 'a.ts', 'base', 'target')
})
