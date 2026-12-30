import { readFile, realpath } from 'node:fs/promises'
import { resolve, sep } from 'node:path'
import type { DiffLine } from '../shared/types'
import { parseDiff, type FileDiff } from './diff'
import { diffAgainst, diffBetween, diffCommit, renamedFrom, showAtBase } from './git'

const WHOLE_FILE = 1_000_000

async function diffOf(root: string, base: string | null, target: string | undefined, path: string): Promise<FileDiff | undefined> {
  const run = async (paths: string[]): Promise<FileDiff | undefined> => {
    let text = ''
    if (target) text = await (base ? diffBetween(root, base, target, WHOLE_FILE, paths) : diffCommit(root, target, WHOLE_FILE, paths))
    else if (base) text = await diffAgainst(root, base, WHOLE_FILE, paths)
    return parseDiff(text).find((d) => d.path === path)
  }
  const diff = await run([path])
  // Limited to its new path, a renamed file looks entirely new; git needs both paths to pair them up.
  const oldPath = base && diff?.status === 'added' ? await renamedFrom(root, base, target, path) : null
  return oldPath ? run([oldPath, path]) : diff
}

async function readInside(root: string, path: string): Promise<string> {
  const full = await realpath(resolve(root, path))
  const realRoot = await realpath(root)
  if (!full.startsWith(realRoot.endsWith(sep) ? realRoot : realRoot + sep)) throw new Error('Path is outside the project.')
  return readFile(full, 'utf8')
}

/** Every line of a file merged with its diff; unmarked lines when the file has no line changes. */
export async function fileLines(root: string, path: string, base: string | null, target?: string): Promise<DiffLine[]> {
  const diff = await diffOf(root, base, target, path)
  if (diff && (diff.lines.length > 0 || diff.status === 'deleted')) return diff.lines
  const text = target ? await showAtBase(root, target, path) : await readInside(root, path)
  if (text === null) throw new Error('This file does not exist in the commit.')
  return text.split('\n').map((line, i) => ({ kind: ' ' as const, no: i + 1, old: null, text: line }))
}
