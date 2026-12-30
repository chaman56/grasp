import { expect, test } from 'vitest'
import { detectSinks, riskScore, tierOf } from '../src/main/risk'

const calm = { callers: 0, sinks: [], complexity: 1, tests: 1, changed: 0 }

test('the score spans 0 to 100 and is capped', () => {
  expect(riskScore(calm)).toBe(0)
  expect(riskScore({ callers: 1e6, sinks: ['money', 'auth', 'network'], complexity: 500, tests: 0, changed: 1e6 })).toBe(100)
})

test('each signal carries its documented weight', () => {
  expect(riskScore({ ...calm, sinks: ['money', 'auth'] })).toBe(30)
  expect(riskScore({ ...calm, callers: 15 })).toBe(20)
  expect(riskScore({ ...calm, complexity: 15 })).toBe(20)
  expect(riskScore({ ...calm, tests: 0 })).toBe(20)
  expect(riskScore({ ...calm, changed: 127 })).toBe(10)
})

test('missing tests only count when tests apply', () => expect(riskScore({ ...calm, tests: null })).toBe(0))

test('tiers change at the documented thresholds', () => {
  expect([0, 19, 20, 44, 45, 64, 65, 100].map(tierOf)).toEqual(['low', 'low', 'medium', 'medium', 'high', 'high', 'critical', 'critical'])
})

test('sinks come from code patterns', () => {
  expect(detectSinks('await db.query(sql); refund(order)')).toEqual(['money', 'persistence'])
  expect(detectSinks('verifyToken(req)')).toEqual(['auth'])
  expect(detectSinks('fetch(url)')).toEqual(['network'])
  expect(detectSinks('return a + b')).toEqual([])
})
