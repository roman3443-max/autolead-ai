import test from 'node:test'
import assert from 'node:assert/strict'
import { prepareRegistryRecord } from './registryImport.ts'

test('registry preparation is deterministic for repeated imports', () => {
  const input = { external_id: 'row-42', company_name: 'ООО Авто Плюс', inn: '7707083893', city: 'Москва', address: 'Ленина, 10' }
  const first = prepareRegistryRecord('msp', input)
  const second = prepareRegistryRecord('msp', input)
  assert.equal(first.organization_id, second.organization_id)
  assert.equal(first.location_id, second.location_id)
  assert.equal(first.source_record_id, second.source_record_id)
  assert.equal(first.content_hash, second.content_hash)
})

test('same INN from another registry resolves to the same organization', () => {
  const a = prepareRegistryRecord('msp', { external_id: '1', company_name: 'Авто Плюс', inn: '7707083893' })
  const b = prepareRegistryRecord('rsa', { external_id: '99', company_name: 'Авто Плюс СТО', inn: '7707083893' })
  assert.equal(a.organization_id, b.organization_id)
  assert.notEqual(a.source_record_id, b.source_record_id)
})

test('changed source content keeps identity and changes content hash', () => {
  const before = prepareRegistryRecord('msp', { external_id: '1', company_name: 'Авто Плюс', inn: '7707083893', address: 'Ленина, 1' })
  const after = prepareRegistryRecord('msp', { external_id: '1', company_name: 'Авто Плюс', inn: '7707083893', address: 'Ленина, 2' })
  assert.equal(before.organization_id, after.organization_id)
  assert.notEqual(before.location_id, after.location_id)
  assert.notEqual(before.content_hash, after.content_hash)
})

test('rejects invalid source identifiers and INN', () => {
  assert.throws(() => prepareRegistryRecord('MSP RU', { external_id: '1', company_name: 'Компания' }), /источника/)
  assert.throws(() => prepareRegistryRecord('msp', { external_id: '1', company_name: 'Компания', inn: '7707083894' }), /ИНН/)
})

