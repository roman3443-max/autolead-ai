import test from 'node:test'
import assert from 'node:assert/strict'
import { inferAutomotiveOkved, registryCandidateToLead } from './registrySearch.ts'

test('maps user industries to automotive OKVED groups', () => {
  assert.deepEqual(inferAutomotiveOkved('СТО и автосервисы'), ['45.20'])
  assert.deepEqual(inferAutomotiveOkved('магазины автозапчастей'), ['45.31', '45.32'])
  assert.deepEqual(inferAutomotiveOkved('грузовые автопарки'), ['49.41'])
})

test('turns registry result into a reviewable lead with provenance', () => {
  const lead = registryCandidateToLead({
    organization: { id: 'org-1', inn: '7707083893', legal_name: 'ООО Авто', msp_category: 'small' },
    location: { id: 'loc-1', city: 'Москва', address: 'г. Москва' },
    source: { provider: 'rmsp_fns', source_url: 'https://example.test/source' },
  }, 'Москва', 'СТО')
  assert.equal(lead.qualification_status, 'needs_review')
  assert.equal(lead.source_name, 'Реестр МСП ФНС')
  assert.equal(lead.organization_id, 'org-1')
})
