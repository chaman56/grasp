import { expect, test } from 'vitest'
import { analyze } from '../src/main/analyze'
import { innermost, withContext } from '../src/main/links'
import type { Mode } from '../src/shared/types'
import { fnNode, tempRepo } from './helpers'

const run = (root: string, mode: Mode) => analyze(root, mode, () => undefined, new AbortController().signal)

test('innermost picks the smallest range containing the lines', () => {
  const outer = { startLine: 1, endLine: 10 }
  const inner = { startLine: 3, endLine: 5 }
  expect(innermost([outer, inner], 4)).toBe(inner)
  expect(innermost([outer, inner], 5, 6)).toBe(outer)
  expect(innermost([outer, inner], 11)).toBeNull()
})

test('marks calls as added, removed or unchanged, and counts test callers', async () => {
  const repo = tempRepo()
  repo.write('lib.ts', 'export function kept() {}\nexport function dropped() {}\nexport function gained() {}\n')
  repo.write('app.ts', 'export function app() {\n  kept()\n  dropped()\n}\n')
  repo.write('app.test.ts', 'test("app", () => { app() })\n')
  repo.commit('one')
  repo.write('app.ts', 'export function app() {\n  kept()\n  gained()\n}\n')
  const { nodes, context, edges } = await run(repo.root, 'uncommitted')
  expect(nodes.map((n) => [n.id, n.tests])).toEqual([['app.ts#app', 1]])
  expect(context.map((n) => n.name).sort()).toEqual(['dropped', 'gained', 'kept'])
  expect(Object.fromEntries(edges.map((e) => [e.to, e.change]))).toEqual({ 'lib.ts#kept': 'same', 'lib.ts#gained': 'added', 'lib.ts#dropped': 'removed' })
})

test('ambiguous names link by file, then qualifier, and otherwise not at all', async () => {
  const repo = tempRepo()
  repo.write('a.ts', 'class Orders { save() {} }\n')
  repo.write('b.ts', 'class Users { save() {} }\n')
  repo.write('local.ts', 'function save() {}\nfunction here() { save() }\n')
  repo.write('qualified.ts', 'function there() { Users.save() }\n')
  repo.write('unknown.ts', 'function nowhere() { thing.save() }\n')
  repo.write('other.py', 'def save():\n    pass\n')
  repo.commit('one')
  const { edges } = await run(repo.root, 'lastCommit')
  expect(edges.map((e) => `${e.from} > ${e.to}`).sort()).toEqual(['local.ts#here > local.ts#save', 'qualified.ts#there > b.ts#Users.save'])
})

test('context leaves out tests and caps unchanged callers per node', () => {
  const changed = fnNode('a.ts#f')
  const callers = Array.from({ length: 8 }, (_, i) => fnNode(`c${i}.ts#c`))
  const testCaller = fnNode('a.test.ts#t', { isTest: true })
  const all = new Map([changed, testCaller, ...callers].map((n) => [n.id, n]))
  const edges = [testCaller, ...callers].map((n) => ({ from: n.id, to: changed.id, change: 'same' as const }))
  const result = withContext([changed], edges, all)
  expect(result.context).toHaveLength(5)
  expect(result.context).not.toContain(testCaller)
  expect(result.edges).toHaveLength(5)
})
