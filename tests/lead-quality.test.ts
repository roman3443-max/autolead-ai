import assert from 'node:assert/strict'
import test from 'node:test'
import { assessLeadQuality } from '../src/lib/leadQuality'
import type { Lead } from '../src/lib/types'

const base = {
  id: 'lead-1', company_name: 'СТО', city: 'Екатеринбург',
  address: 'Ленина, 10', domain: '', lpr: [], lpr_emails: [],
  brands: [], lead_score: 99, lead_tier: 'A', status: 'new',
  source_url: 'https://www.openstreetmap.org/node/123',
  qualification_status: 'qualified',
  score_breakdown: { total: 99, factors: [{ key: 'activity', label: 'Деятельность', points: 99, detail: 'СТО' }] },
} satisfies Partial<Lead>
const lead = (extra: Partial<Lead> = {}) => ({ ...base, ...extra }) as Lead

test('high score does not make a company callable without contact', () => {
  const result = assessLeadQuality(lead())
  assert.equal(result.readiness, 'review')
  assert.ok(result.issues.some(issue => issue.includes('канала связи')))
})
test('fully qualified company with source, location, score explanation and phone is ready', () => {
  assert.equal(assessLeadQuality(lead({ phone: '+73432000000' })).readiness, 'ready')
})
test('unverified qualification and missing source require review', () => {
  const result = assessLeadQuality(lead({ phone: '+73432000000', qualification_status: 'needs_review', source_url: '' }))
  assert.equal(result.readiness, 'review')
  assert.ok(result.issues.some(issue => issue.includes('источник')))
})
test('city conflict and possible duplicate require review', () => {
  const result = assessLeadQuality(lead({ phone: '+73432000000', requested_city: 'Пермь', identity_review_status: 'possible_duplicate' }))
  assert.equal(result.readiness, 'review')
  assert.ok(result.issues.some(issue => issue.includes('Город')))
})
test('blacklist blocks even fully qualified leads', () => {
  assert.equal(assessLeadQuality(lead({ phone: '+73432000000', status: 'blacklisted' })).readiness, 'blocked')
})
