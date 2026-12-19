export interface LeadIdentityInput {
  id?: unknown
  inn?: unknown
  domain?: unknown
  phone?: unknown
  company_name?: unknown
  city?: unknown
  address?: unknown
}

export type LeadIdentityKeyKind = 'inn' | 'domain' | 'phone' | 'company_address'

export interface LeadIdentityKey {
  kind: LeadIdentityKeyKind
  value: string
  strength: 'strong' | 'confirmed'
}

export function normalizeIdentityText(value: unknown): string {
  return String(value || '').toLowerCase().replace(/ё/g, 'е').replace(/[^a-zа-я0-9]+/gi, ' ').trim()
}

export function normalizeDomain(value: unknown): string {
  const raw = String(value || '').trim()
  if (!raw) return ''
  try {
    const url = new URL(raw.includes('://') ? raw : `https://${raw}`)
    const host = url.hostname.toLowerCase().replace(/^www\./, '')
    return host.includes('.') || host === 'localhost' ? host : ''
  } catch { return '' }
}

export function normalizePhone(value: unknown): string {
  const digits = String(value || '').replace(/\D/g, '')
  if (digits.length === 11 && digits.startsWith('8')) return `7${digits.slice(1)}`
  if (digits.length === 10) return `7${digits}`
  return digits.length >= 11 && digits.length <= 15 ? digits : ''
}

function weightedChecksum(digits: string, weights: number[]): number {
  return weights.reduce((sum, weight, index) => sum + Number(digits[index]) * weight, 0) % 11 % 10
}

export function normalizeInn(value: unknown): string {
  const inn = String(value || '').replace(/\D/g, '')
  if (inn.length === 10) {
    return weightedChecksum(inn, [2, 4, 10, 3, 5, 9, 4, 6, 8]) === Number(inn[9]) ? inn : ''
  }
  if (inn.length === 12) {
    const first = weightedChecksum(inn, [7, 2, 4, 10, 3, 5, 9, 4, 6, 8])
    const second = weightedChecksum(inn, [3, 7, 2, 4, 10, 3, 5, 9, 4, 6, 8])
    return first === Number(inn[10]) && second === Number(inn[11]) ? inn : ''
  }
  return ''
}

export function getLeadIdentityKeys(lead: LeadIdentityInput): LeadIdentityKey[] {
  const keys: LeadIdentityKey[] = []
  const inn = normalizeInn(lead.inn)
  const domain = normalizeDomain(lead.domain)
  const phone = normalizePhone(lead.phone)
  const company = normalizeIdentityText(lead.company_name)
  const address = normalizeIdentityText(lead.address)
  const city = normalizeIdentityText(lead.city)
  if (inn) keys.push({ kind: 'inn', value: inn, strength: 'strong' })
  if (domain) keys.push({ kind: 'domain', value: domain, strength: 'strong' })
  if (phone) keys.push({ kind: 'phone', value: phone, strength: 'strong' })
  if (company && address && city) keys.push({ kind: 'company_address', value: `${company}|${address}|${city}`, strength: 'confirmed' })
  return keys
}

export function getLeadAutomaticDedupeKeys(lead: LeadIdentityInput): string[] {
  // Preserve raw identifiers for evidence, but scope automatic deduplication to
  // the physical branch. Network outlets often share INN, website and phone.
  const city = normalizeIdentityText(lead.city)
  const address = normalizeIdentityText(lead.address)
  const branch = city && address ? `|${city}|${address}` : ''
  return getLeadIdentityKeys(lead).map(key =>
    `${key.kind}:${key.value}${key.kind === 'company_address' ? '' : branch}`
  )
}

export function getLeadReviewKey(lead: LeadIdentityInput): string {
  const company = normalizeIdentityText(lead.company_name)
  const city = normalizeIdentityText(lead.city)
  return company && city ? `company_city:${company}|${city}` : ''
}

export interface IdentityMatch {
  kind: 'duplicate' | 'possible_duplicate' | 'distinct'
  matchedLeadId?: string
  reasons: string[]
}

export function classifyLeadIdentity(candidate: LeadIdentityInput, existingLeads: LeadIdentityInput[]): IdentityMatch {
  const candidateStrong = new Set(getLeadAutomaticDedupeKeys(candidate))
  const candidateReview = getLeadReviewKey(candidate)
  for (const existing of existingLeads) {
    const shared = getLeadAutomaticDedupeKeys(existing).filter(key => candidateStrong.has(key))
    if (shared.length) return { kind: 'duplicate', matchedLeadId: String(existing.id || '') || undefined, reasons: shared }
  }
  if (candidateReview) {
    const possible = existingLeads.find(existing => getLeadReviewKey(existing) === candidateReview)
    if (possible) return { kind: 'possible_duplicate', matchedLeadId: String(possible.id || '') || undefined, reasons: [candidateReview] }
  }
  return { kind: 'distinct', reasons: [] }
}

