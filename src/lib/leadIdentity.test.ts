import test from 'node:test'
import assert from 'node:assert/strict'
import { classifyLeadIdentity, getLeadAutomaticDedupeKeys, normalizeDomain, normalizeInn, normalizePhone } from './leadIdentity.ts'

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
    'inn:7707083893|екатеринбург|ул ленина 10',
    'domain:example.ru|екатеринбург|ул ленина 10',
    'phone:79123456789|екатеринбург|ул ленина 10',
    'company_address:авто сервис|ул ленина 10|екатеринбург',
  ])
})

test('classifies a shared strong identifier as a duplicate', () => {
  assert.deepEqual(classifyLeadIdentity(
    { company_name: 'Другая вывеска', domain: 'example.ru' },
    [{ id: 'lead-1', company_name: 'Автосервис', domain: 'https://www.example.ru' }],
  ), { kind: 'duplicate', matchedLeadId: 'lead-1', reasons: ['domain:example.ru'] })
})

test('sends same company and city without strong identifiers to review', () => {
  assert.deepEqual(classifyLeadIdentity(
    { company_name: 'Авто Плюс', city: 'Екатеринбург' },
    [{ id: 'lead-2', company_name: 'Авто-Плюс', city: 'Екатеринбург' }],
  ), { kind: 'possible_duplicate', matchedLeadId: 'lead-2', reasons: ['company_city:авто плюс|екатеринбург'] })
})

test('does not match namesakes in different cities', () => {
  assert.deepEqual(classifyLeadIdentity(
    { company_name: 'Авто Плюс', city: 'Москва' },
    [{ id: 'lead-2', company_name: 'Авто Плюс', city: 'Екатеринбург' }],
  ), { kind: 'distinct', reasons: [] })
})

