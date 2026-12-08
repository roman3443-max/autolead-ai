import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildLeadSearchQueries, isExcludedDomain, isLikelyDirectoryResult, searchCandidateLimit } from './pipeline'

test('каталоги компаний не проходят как официальные сайты', () => {
  assert.equal(isExcludedDomain('by.minsk.by'), true)
  assert.equal(isExcludedDomain('vse-taxi.com'), true)
  assert.equal(isExcludedDomain('ekaterinburg.ouuo.ru'), true)
  assert.equal(isExcludedDomain('spark-interfax.ru'), true)
  assert.equal(isExcludedDomain('companies.rbc.ru'), true)
  assert.equal(isExcludedDomain('focus.kontur.ru'), true)
  assert.equal(isExcludedDomain('orgpage.ru'), true)
  assert.equal(isExcludedDomain('rfadres.ru'), true)
  assert.equal(isExcludedDomain('service-ekb.ru'), false)
  assert.equal(isLikelyDirectoryResult('unknown.example', 'ООО Ромашка — реквизиты, выписка из ЕГРЮЛ', ''), true)
  assert.equal(isLikelyDirectoryResult('unknown.example', 'ООО Автосервис — адрес, телефон, сайт, расположение на карте', ''), true)
  assert.equal(isLikelyDirectoryResult('service-ekb.ru', 'Автосервис Ромашка — официальный сайт', 'Ремонт и обслуживание автомобилей'), false)
})
test('поиск запрашивает запас кандидатов до фильтрации агрегаторов', () => {
  assert.equal(searchCandidateLimit(1), 6)
  assert.equal(searchCandidateLimit(5), 15)
  assert.equal(searchCandidateLimit(20), 20)
})

test('поиск использует разные формулировки для резервного обнаружения', () => {
  const queries = buildLeadSearchQueries('Екатеринбург', 'автосервис')
  assert.equal(queries.length, 3)
  assert.equal(new Set(queries).size, 3)
  assert.ok(queries.every(query => query.includes('Екатеринбург') && query.includes('автосервис')))
})
