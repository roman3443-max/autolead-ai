import type { Lead } from './types'
import { assessLeadQuality } from './leadQuality'
import { getWorkQueue } from './workQueue'

export interface LeadQueueGroups {
  ready: Lead[]
  review: Lead[]
}

export function groupLeadQueue(leads: Lead[], now = Date.now()): LeadQueueGroups {
  const groups: LeadQueueGroups = { ready: [], review: [] }
  for (const lead of getWorkQueue(leads, now)) {
    const readiness = assessLeadQuality(lead).readiness
    if (readiness === 'ready') groups.ready.push(lead)
    else if (readiness === 'review') groups.review.push(lead)
  }
  return groups
}
