import { test } from 'node:test'
import assert from 'node:assert/strict'
import { extractBrands, isExcludedDomain, parseAiExtraction, searchCandidateLimit } from './pipeline'

const address = 'Руза, ул. Лесная, 4'
function check(industry: string, branch = address) {
  const fields = { industry_match: 'yes', industry_evidence: industry, city_match: 'yes',
    city_evidence: 'Руза', address: branch, address_evidence: branch }
  return parseAiExtraction(JSON.stringify(fields), [industry, 'Доставка в город Руза', branch].join('\n'), 'Руза', 'стоматология')
}
test('продавец стоматологического оборудования не проходит как клиника', () => {
  assert.equal(check('Продажа стоматологического оборудования').industry_match, 'unknown')
})
test('приём пациентов и адрес филиала подтверждаются отдельно', () => {
  assert.equal(check('Приём стоматолога').industry_match, 'yes')
  assert.equal(check('Приём стоматолога').city_match, 'yes')
  assert.equal(check('Приём стоматолога', 'Москва, ул. Лесная, 4').city_match, 'unknown')
  assert.equal(check('Приём стоматолога', 'Руза').city_match, 'unknown')
})
test('бренд требует дословной цитаты об ассортименте', () => {
  assert.deepEqual(extractBrands('Каталог оборудования. Медицинский газ в наличии', ['ГАЗ']), [])
  const quote = 'Бренд: ГАЗ'
  assert.deepEqual(extractBrands(quote, ['ГАЗ']), [{ brand: 'ГАЗ', quote }])
})
test('каталоги компаний не проходят как официальные сайты', () => {
  assert.equal(isExcludedDomain('by.minsk.by'), true)
  assert.equal(isExcludedDomain('vse-taxi.com'), true)
  assert.equal(isExcludedDomain('ekaterinburg.ouuo.ru'), true)
  assert.equal(isExcludedDomain('service-ekb.ru'), false)
})
test('поиск запрашивает запас кандидатов до фильтрации агрегаторов', () => {
  assert.equal(searchCandidateLimit(1), 6)
  assert.equal(searchCandidateLimit(5), 15)
  assert.equal(searchCandidateLimit(20), 20)
})
