import { expect, test } from 'vitest'
import { buildSteps } from '../src/main/steps'
import type { Edge } from '../src/shared/types'
import { fnNode } from './helpers'

const call = (from: string, to: string): Edge => ({ from, to, change: 'same' })

test('connected code forms one step, read callers first and titled along the call path', () => {
  const nodes = [fnNode('c.ts#save', { risk: 50 }), fnNode('b.ts#pay', { risk: 40 }), fnNode('a.ts#handler', { risk: 10 })]
  const steps = buildSteps(nodes, [call('a.ts#handler', 'b.ts#pay'), call('b.ts#pay', 'c.ts#save')])
  expect(steps).toHaveLength(1)
  expect(steps[0]).toMatchObject({ title: 'handler → pay → save', nodeIds: ['a.ts#handler', 'b.ts#pay', 'c.ts#save'] })
})

test('the riskiest step comes first; tests and other files come last', () => {
  const nodes = [
    fnNode('package.json#', { kind: 'file', risk: 90 }),
    fnNode('a.test.ts#t', { isTest: true, risk: 90 }),
    fnNode('src/low.ts#low', { risk: 5 }),
    fnNode('src/high.ts#high', { risk: 70 }),
  ]
  expect(buildSteps(nodes, []).map((s) => s.title)).toEqual(['src/high.ts', 'src/low.ts', 'Tests (1)', 'Config & other files'])
})

test('call cycles terminate and keep every node exactly once', () => {
  const nodes = ['a', 'b', 'c'].map((n) => fnNode(`x.ts#${n}`))
  const steps = buildSteps(nodes, [call('x.ts#a', 'x.ts#b'), call('x.ts#b', 'x.ts#c'), call('x.ts#c', 'x.ts#a')])
  expect(steps.flatMap((s) => s.nodeIds).sort()).toEqual(['x.ts#a', 'x.ts#b', 'x.ts#c'])
})

test('a whole large folder is grouped quickly', { timeout: 10_000 }, () => {
  const nodes = Array.from({ length: 10_000 }, (_, i) => fnNode(`d${i % 60}/f${i >> 3}.ts#f${i}`, { risk: i % 50 }))
  const edges = nodes.map((n, i) => call(n.id, nodes[(i * 7 + 3) % nodes.length]!.id))
  const steps = buildSteps(nodes, edges)
  expect(new Set(steps.flatMap((s) => s.nodeIds)).size).toBe(nodes.length)
})

test('no changes means no steps', () => expect(buildSteps([], [])).toEqual([]))
