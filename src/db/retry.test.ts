import test from 'node:test'
import assert from 'node:assert/strict'
import { isRetryableDatabaseError } from './index'

test('повторяет запрос после управляемого перезапуска PostgreSQL', () => {
  assert.equal(isRetryableDatabaseError({ code: '57P01' }), true)
  assert.equal(isRetryableDatabaseError({ code: '57P03' }), true)
})

test('повторяет запрос при ошибках соединения класса 08', () => {
  assert.equal(isRetryableDatabaseError({ code: '08006' }), true)
  assert.equal(isRetryableDatabaseError({ code: 'ECONNRESET' }), true)
})

test('не повторяет запрос при ошибке данных', () => {
  assert.equal(isRetryableDatabaseError({ code: '23505' }), false)
})
