import { expect, test } from 'vitest'
import { hashText, parseSource } from '../src/main/parse'

test('extracts functions, methods and arrow functions with their shape', async () => {
  const { symbols, calls } = await parseSource('a.ts', `export function pay(a: number): number {
  if (a > 0 && ready()) return charge(a)
  throw new Error('no')
}
class Cart {
  total() { return this.items.sum() }
}
const go = async () => { await pay(1) }
const notAFunction = 3
`)
  expect(symbols.map((s) => [s.name, s.startLine, s.endLine])).toEqual([['pay', 1, 4], ['Cart.total', 6, 6], ['go', 8, 8]])
  expect(symbols[0]?.shape).toEqual({ signature: 'function pay(a: number): number', calls: ['ready', 'charge'], exits: 2, complexity: 3 })
  expect(calls).toContainEqual({ name: 'sum', qualifier: 'items', line: 6 })
})

// Every grammar has to load: they are separate wasm files from two packages.
test.each([
  ['a.ts', 'function f() { g() }'],
  ['a.tsx', 'function f() { return <a>{g()}</a> }'],
  ['a.js', 'function f() { g() }'],
  ['a.py', 'def f():\n    g()\n'],
  ['a.go', 'package a\nfunc f() { g() }'],
  ['a.rs', 'fn f() { g(); }'],
  ['a.java', 'class A { void f() { g(); } }'],
  ['a.cs', 'class A { void f() { g(); } }'],
  ['a.cpp', 'void f() { g(); }'],
  ['a.rb', 'def f\n  g()\nend'],
  ['a.php', '<?php function f() { g(); }'],
  ['a.swift', 'func f() { g() }'],
  ['a.kt', 'fun f() { g() }'],
])('parses %s', async (path, source) => {
  const { symbols, calls } = await parseSource(path, source)
  expect(symbols.map((s) => s.name.split('.').pop())).toEqual(['f'])
  expect(calls.map((c) => c.name)).toEqual(['g'])
})

test('survives code nested deeper than the call stack', async () => {
  const { symbols } = await parseSource('a.js', `function f() { return ${'1+\n'.repeat(20_000)}1 }`)
  expect(symbols.map((s) => s.name)).toEqual(['f'])
})

test('hashes ignore trailing whitespace only', () => {
  expect(hashText('a  \nb')).toBe(hashText('a\nb'))
  expect(hashText('  a')).not.toBe(hashText('a'))
})
