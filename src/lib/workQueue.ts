import type { Lead } from './types'

export function getWorkQueue(leads: Lead[], now = Date.now()): Lead[] {
  return leads.filter(lead => !['converted', 'blacklisted', 'not_target'].includes(lead.status))
    .sort((a, b) => {
      const due = (lead: Lead) => {
        if (!lead.next_contact_at) return lead.status === 'new' ? 1 : 3
        const timestamp = new Date(lead.next_contact_at).getTime()
        return Number.isFinite(timestamp) && timestamp <= now ? 0 : 2
      }
      const rank = due(a) - due(b)
      if (rank) return rank
      if (due(a) === 0) return new Date(a.next_contact_at!).getTime() - new Date(b.next_contact_at!).getTime()
      return (b.lead_score || 0) - (a.lead_score || 0)
    })
}

