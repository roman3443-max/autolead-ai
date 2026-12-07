import test from 'node:test'
import assert from 'node:assert/strict'
import { getLeadAutomaticDedupeKeys, normalizeDomain, normalizeInn, normalizePhone } from './leadIdentity.ts'

test('normalizes Russian phones into one identity', () => {
  assert.equal(normalizePhone('8 (912) 345-67-89'), '79123456789')
  assert.equal(normalizePhone('+7 912 345 67 89'), '79123456789')
})

test('normalizes domains and removes protocol, path and www', () => {
  assert.equal(normalizeDomain('https://www.Example.RU/contacts'), 'example.ru')
  assert.equal(normalizeDomain('not a domain'), '')
})

test('accepts valid INN and rejects invalid checksum', () => {
  assert.equal(normalizeInn('7707083893'), '7707083893')
  assert.equal(normalizeInn('500100732259'), '500100732259')
  assert.equal(normalizeInn('7707083894'), '')
})

test('does not auto-deduplicate by company name and city alone', () => {
  assert.deepEqual(getLeadAutomaticDedupeKeys({ company_name: 'Автосервис', city: 'Москва' }), [])
})

test('builds stable keys from strong identifiers and full outlet address', () => {
  assert.deepEqual(getLeadAutomaticDedupeKeys({
    inn: '7707083893', domain: 'https://www.example.ru', phone: '8 912 345-67-89',
    company_name: 'Авто Сервис', address: 'ул. Ленина, 10', city: 'Екатеринбург',
  }), [
    'inn:7707083893', 'domain:example.ru', 'phone:79123456789',
    'company_address:авто сервис|ул ленина 10|екатеринбург',
  ])
})

