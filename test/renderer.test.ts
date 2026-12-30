import { expect, test } from 'vitest'
import { stepFlow } from '../src/renderer/graph/stepFlow'
import { explainPrompt, storyPrompt } from '../src/renderer/prompt'
import { reviewState, sliceLines } from '../src/renderer/review'
import type { Analysis, DiffLine } from '../src/shared/types'
import { fnNode } from './helpers'

function analysisOf(count: number): Analysis {
  const nodes = Array.from({ length: count }, (_, i) => fnNode(`${'long/'.repeat(40)}f${i}.ts#f${i}`))
  const edges = nodes.flatMap((n, i) => [1, 2, 3].map((k) => ({ from: n.id, to: nodes[(i * 7 + k) % count]!.id, change: 'added' as const })))
  return { root: '/r', name: 'r', mode: 'all', git: null, files: [], nodes, context: [], edges, steps: [], skippedFiles: 0 }
}

test('a mark counts only while the code is unchanged', () => {
  const node = fnNode('a.ts#f', { hash: 'now' })
  expect(reviewState(node, {})).toBe('unreviewed')
  expect(reviewState(node, { [node.id]: { hash: 'now', status: 'flagged', at: 0 } })).toBe('flagged')
  expect(reviewState(node, { [node.id]: { hash: 'then', status: 'flagged', at: 0 } })).toBe('changed')
})

test('sliceLines locates removed functions by their old line numbers', () => {
  const lines: DiffLine[] = [
    { kind: ' ', no: 1, old: 1, text: 'top' },
    { kind: '-', no: null, old: 2, text: 'gone' },
    { kind: '+', no: 2, old: null, text: 'new' },
  ]
  const at = { startLine: 2, endLine: 2 }
  expect(sliceLines(lines, fnNode('a.ts#gone', { ...at, change: 'removed' })).map((l) => l.text)).toEqual(['gone'])
  expect(sliceLines(lines, fnNode('a.ts#new', at)).map((l) => l.text)).toEqual(['gone', 'new'])
})

test('prompts stay within the size the main process accepts and only mention listed nodes', () => {
  const story = storyPrompt(analysisOf(3000))[1]!.content
  expect(story.length).toBeLessThan(200_000)
  expect(story).not.toContain('n400')
  const lines: DiffLine[] = Array.from({ length: 400 }, (_, i) => ({ kind: ' ', no: i, old: i, text: 'x'.repeat(1900) }))
  expect(explainPrompt(fnNode('a.ts#f'), lines, [], [])[1]!.content.length).toBeLessThan(200_000)
})

test('lays out callers left of callees, and a very large step quickly', { timeout: 10_000 }, () => {
  const nodes = [fnNode('a.ts#a'), fnNode('b.ts#b')]
  const small: Analysis = { ...analysisOf(1), nodes, edges: [{ from: 'a.ts#a', to: 'b.ts#b', change: 'same' }] }
  const step = { id: 's', title: '', why: null, nodeIds: nodes.map((n) => n.id) }
  const [a, b] = stepFlow(step, [step], small).items
  expect(a!.x).toBeLessThan(b!.x)
  const large = analysisOf(5000)
  const all = { ...step, nodeIds: large.nodes.map((n) => n.id) }
  expect(stepFlow(all, [all], large).items).toHaveLength(5000)
})
