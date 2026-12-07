import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isExcludedDomain, searchCandidateLimit } from './pipeline'

test('каталоги компаний не проходят как официальные сайты', () => {
  assert.equal(isExcludedDomain('by.minsk.by'), true)
  assert.equal(isExcludedDomain('vse-taxi.com'), true)
  assert.equal(isExcludedDomain('ekaterinburg.ouuo.ru'), true)
  assert.equal(isExcludedDomain('spark-interfax.ru'), true)
  assert.equal(isExcludedDomain('companies.rbc.ru'), true)
  assert.equal(isExcludedDomain('focus.kontur.ru'), true)
  assert.equal(isExcludedDomain('service-ekb.ru'), false)
})
test('поиск запрашивает запас кандидатов до фильтрации агрегаторов', () => {
  assert.equal(searchCandidateLimit(1), 6)
  assert.equal(searchCandidateLimit(5), 15)
  assert.equal(searchCandidateLimit(20), 20)
})
