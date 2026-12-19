import assert from 'node:assert/strict'
import test from 'node:test'
import { getForbiddenLeadEditFields } from '../src/lib/leadEditPolicy'

test('allows ordinary lead editing and manager assignment', () => {
  assert.deepEqual(getForbiddenLeadEditFields({
    company_name: 'СТО', city: 'Екатеринбург', phone: '+70000000000',
    comments: ['Звонок'], status: 'in_progress', assigned_manager_id: 'm1',
  }), [])
})

test('rejects forged evidence, conversion history and protected scheduling', () => {
  const forbidden = getForbiddenLeadEditFields({
    activities: [{ outcome: 'proposal_sent' }],
    status_history: [{ status: 'converted' }],
    next_contact_at: '2027-01-01',
    lead_score: 100,
    pdf_file: 'fake.html',
    source_url: 'https://fake.example',
  })
  assert.deepEqual(forbidden.sort(), [
    'activities', 'status_history', 'next_contact_at', 'lead_score', 'pdf_file', 'source_url',
  ].sort())
})

test('rejects unknown and prototype-pollution field names', () => {
  const input = JSON.parse('{"unknown":"value","__proto__":{"role":"admin"},"constructor":"evil"}')
  assert.deepEqual(getForbiddenLeadEditFields(input).sort(), ['unknown', '__proto__', 'constructor'].sort())
})
