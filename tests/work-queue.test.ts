import assert from 'node:assert/strict'
import test from 'node:test'
import { getWorkQueue } from '../src/lib/workQueue'
import type { Lead } from '../src/lib/types'

const lead = (id: string, patch: Partial<Lead> = {}): Lead => ({
  id, company_name: id, domain: '', city: 'Екатеринбург',
  lpr: [], lpr_emails: [], brands: [], lead_score: 50, lead_tier: 'B', status: 'new',
  ...patch,
})

test('overdue contacts precede new leads and high-score future contacts', () => {
  const now = Date.parse('2026-12-19T10:00:00Z')
  const result = getWorkQueue([
    lead('new', { lead_score: 99 }),
    lead('future', { next_contact_at: '2026-12-20T10:00:00Z', lead_score: 100 }),
    lead('overdue', { next_contact_at: '2026-12-18T10:00:00Z', lead_score: 5 }),
  ], now)
  assert.deepEqual(result.map(l => l.id), ['overdue', 'new', 'future'])
})

test('closed leads are never queued', () => {
  const result = getWorkQueue([
    lead('converted', { status: 'converted' }),
    lead('blacklisted', { status: 'blacklisted' }),
    lead('not_target', { status: 'not_target' }),
    lead('open'),
  ])
  assert.deepEqual(result.map(l => l.id), ['open'])
})

test('earliest overdue contacts appear first', () => {
  const now = Date.parse('2026-12-19T10:00:00Z')
  const result = getWorkQueue([
    lead('recent', { next_contact_at: '2026-12-19T09:00:00Z' }),
    lead('old', { next_contact_at: '2026-12-17T09:00:00Z' }),
  ], now)
  assert.deepEqual(result.map(l => l.id), ['old', 'recent'])
})

test('ranking does not mutate original list', () => {
  const input = [lead('low', { lead_score: 1 }), lead('high', { lead_score: 99 })]
  getWorkQueue(input)
  assert.deepEqual(input.map(l => l.id), ['low', 'high'])
})
