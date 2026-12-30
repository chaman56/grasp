import { expect, test } from 'vitest'
import { parseStory } from '../src/main/story'

const parse = (value: unknown, ids = ['a', 'b', 'c']) => parseStory(typeof value === 'string' ? value : JSON.stringify(value), 'key', 'model', ids)

test('maps node references to ids, once each, and collects what was missed', () => {
  const story = parse({ summary: 'S', steps: [
    { title: 'One', why: ' because ', nodes: ['n1', 'n9', 'junk'] },
    { title: 'Repeat', nodes: ['n1'] },
    { title: 'Two', nodes: [' n0 '] },
  ] })
  expect(story).toEqual({ key: 'key', model: 'model', summary: 'S', steps: [
    { id: 'ai:0', title: 'One', why: 'because', nodeIds: ['b'] },
    { id: 'ai:2', title: 'Two', why: null, nodeIds: ['a'] },
    { id: 'ai:rest', title: 'Everything else', why: null, nodeIds: ['c'] },
  ] })
})

test('accepts JSON wrapped in prose and code fences', () => {
  expect(parse('Here you go:\n```json\n{"summary":"S","steps":[{"title":"T","nodes":["n0"]}]}\n```\nDone.', ['a']).steps).toHaveLength(1)
})

test.each(['', 'no json', '{broken}', '{"summary":"S","steps":[]}', '{"steps":[{"title":"T","nodes":[]}]}'])('rejects %j', (text) => {
  expect(() => parse(text)).toThrow('usable story')
})
