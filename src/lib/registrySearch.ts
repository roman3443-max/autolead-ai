import type { Lead } from './types.ts'

export function inferAutomotiveOkved(industryValue: unknown): string[] {
  const industry = String(industryValue || '').toLowerCase().replace(/ё/g, 'е')
  const codes = new Set<string>()
  if (/сто|автосервис|ремонт|техобслуж/.test(industry)) codes.add('45.20')
  if (/запчаст|автодетал|магазин|опт|дистриб/.test(industry)) {
    codes.add('45.31')
    codes.add('45.32')
  }
  if (/автопарк|груз|перевоз|логист|транспорт/.test(industry)) codes.add('49.41')
  if (codes.size === 0 && /авто|машин/.test(industry)) ['45.20', '45.31', '45.32', '49.41'].forEach(code => codes.add(code))
  return [...codes]
}

export function registryCandidateToLead(candidate: any, requestedCity: string, industry: string): Partial<Lead> {
  const organization = candidate.organization || {}
  const location = candidate.location || {}
  const source = candidate.source || {}
  const category = organization.msp_category
  const businessSize = category === 'medium' ? 'medium' : category === 'small' || category === 'micro' ? 'small' : 'unknown'
  return {
    company_name: organization.legal_name || '',
    inn: organization.inn || '',
    ogrn: organization.ogrn || '',
    domain: location.domain || '',
    city: location.city || '',
    requested_city: requestedCity,
    address: location.address || '',
    industry,
    phone: location.phone || '',
    coordinates: location.coordinates,
    coordinate_source: location.coordinates ? 'import' : undefined,
    organization_id: organization.id,
    location_id: location.id,
    source_type: 'registry',
    source_name: source.provider === 'rmsp_fns' ? 'Реестр МСП ФНС' : source.provider || 'Реестр',
    source_provider: 'FNS_RMSP',
    source_url: source.source_url || 'https://www.nalog.gov.ru/opendata/7707329152-rsmp/',
    qualification_status: 'needs_review',
    business_size: businessSize,
    wholesale: false,
    reason: 'Компания найдена в официальном реестре по профильному ОКВЭД; требуется подтвердить фактическую точку и роль покупателя.',
    lpr: [], lpr_emails: [], email_source: 'none', brands: [], matched_brands: [], matched_skus: [],
    lead_score: 0, lead_tier: 'C', status: 'new',
  }
}

