import assert from 'node:assert/strict'
import test from 'node:test'
import { groupLeadQueue } from '../src/lib/leadQueueGroups'
import type { Lead } from '../src/lib/types'

const base = {
  company_name: 'СТО', city: 'Екатеринбург', address: 'Ленина, 10',
  domain: '', lpr: [], lpr_emails: [], brands: [], lead_score: 80,
  lead_tier: 'A', status: 'new', phone: '+73432000000',
  source_url: 'https://www.openstreetmap.org/node/1',
  qualification_status: 'qualified',
  score_breakdown: { total: 80, factors: [{ key: 'fit', label: 'Профиль', points: 80, detail: 'СТО' }] },
} satisfies Partial<Lead>
const lead = (id: string, extra: Partial<Lead> = {}) => ({ ...base, id, ...extra }) as Lead

test('only verified, callable leads enter ready-to-contact queue', () => {
  const groups = groupLeadQueue([
    lead('ready'), lead('no-phone', { phone: '' }),
    lead('wrong-city', { requested_city: 'Пермь' }),
    lead('duplicate', { identity_review_status: 'possible_duplicate' }),
    lead('blocked', { status: 'blacklisted' }),
    lead('converted', { status: 'converted' }),
  ])
  assert.deepEqual(groups.ready.map(l => l.id), ['ready'])
  assert.deepEqual(groups.review.map(l => l.id), ['no-phone', 'wrong-city', 'duplicate'])
})

test('overdue ready leads precede new leads without mixing verification queue', () => {
  const now = Date.parse('2026-12-19T12:00:00Z')
  const groups = groupLeadQueue([
    lead('new'), lead('overdue', { status: 'in_progress', next_contact_at: '2026-12-18T12:00:00Z' }),
    lead('unverified-overdue', { phone: '', status: 'in_progress', next_contact_at: '2026-12-17T12:00:00Z' }),
  ], now)
  assert.deepEqual(groups.ready.map(l => l.id), ['overdue', 'new'])
  assert.deepEqual(groups.review.map(l => l.id), ['unverified-overdue'])
})
