import assert from 'node:assert/strict'
import test from 'node:test'
import { classifyLeadIdentity, getLeadAutomaticDedupeKeys } from '../src/lib/leadIdentity'

const base = {
  company_name: 'Сеть СТО Авто',
  city: 'Екатеринбург',
  domain: 'https://autoservice.example',
  phone: '+7 343 200-00-00',
}
const first = { ...base, id: 'first', address: 'Ленина, 10' }

test('same website and call centre do not collapse different branches', () => {
  const second = { ...base, address: 'Малышева, 25' }
  assert.equal(classifyLeadIdentity(second, [first]).kind, 'possible_duplicate')
  const shared = getLeadAutomaticDedupeKeys(first).filter(key => getLeadAutomaticDedupeKeys(second).includes(key))
  assert.deepEqual(shared, [])
})

test('same physical branch with alternate phone formatting is duplicate', () => {
  const candidate = { ...base, address: 'Ленина, 10', phone: '8 (343) 200-00-00' }
  assert.equal(classifyLeadIdentity(candidate, [first]).kind, 'duplicate')
})

test('branches in different cities are distinct even when sharing website', () => {
  const otherCity = { ...base, city: 'Пермь', address: 'Ленина, 10' }
  assert.equal(classifyLeadIdentity(otherCity, [first]).kind, 'distinct')
})

test('records without branch address retain ordinary identity matching', () => {
  const existing = { ...base, id: 'generic' }
  assert.equal(classifyLeadIdentity({ ...base }, [existing]).kind, 'duplicate')
})
