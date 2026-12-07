import { createHash } from 'node:crypto'
import { normalizeDomain, normalizeIdentityText, normalizeInn, normalizePhone } from './leadIdentity.ts'

export interface RegistryInputRecord {
  external_id?: unknown
  company_name?: unknown
  inn?: unknown
  ogrn?: unknown
  okved?: unknown
  city?: unknown
  address?: unknown
  phone?: unknown
  domain?: unknown
  latitude?: unknown
  longitude?: unknown
  source_url?: unknown
  source_updated_at?: unknown
  metadata?: unknown
}

export interface PreparedRegistryRecord {
  provider: string
  external_id: string
  organization_id: string
  location_id: string
  source_record_id: string
  content_hash: string
  company_name: string
  normalized_name: string
  inn: string
  ogrn: string
  okved: string[]
  city: string
  address: string
  phone: string
  domain: string
  latitude?: number
  longitude?: number
  source_url: string
  source_updated_at?: string
  metadata: Record<string, unknown>
}

function stableId(prefix: string, value: string): string {
  return `${prefix}_${createHash('sha256').update(value).digest('hex').slice(0, 24)}`
}

function cleanText(value: unknown, max: number): string {
  return String(value || '').trim().slice(0, max)
}

function normalizeOkved(value: unknown): string[] {
  const values = Array.isArray(value) ? value : String(value || '').split(/[;,|]/)
  return [...new Set(values.map(item => String(item).trim()).filter(item => /^\d{2}(?:\.\d{1,2}){0,2}$/.test(item)))].slice(0, 30)
}

function normalizeMetadata(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  const serialized = JSON.stringify(value)
  if (serialized.length > 20_000) throw new Error('Метаданные записи превышают 20 КБ')
  return JSON.parse(serialized)
}

export function prepareRegistryRecord(providerValue: unknown, raw: RegistryInputRecord): PreparedRegistryRecord {
  const provider = cleanText(providerValue, 60).toLowerCase()
  if (!/^[a-z0-9][a-z0-9_-]{1,59}$/.test(provider)) throw new Error('Некорректный идентификатор источника')
  const external_id = cleanText(raw.external_id, 200)
  if (!external_id) throw new Error('Не указан external_id записи источника')
  const company_name = cleanText(raw.company_name, 300)
  if (company_name.length < 2) throw new Error('Не указано название компании')
  const normalized_name = normalizeIdentityText(company_name)
  const rawInn = cleanText(raw.inn, 20)
  const inn = rawInn ? normalizeInn(rawInn) : ''
  if (rawInn && !inn) throw new Error('ИНН не прошёл проверку контрольного числа')
  const ogrn = cleanText(raw.ogrn, 20).replace(/\D/g, '')
  if (ogrn && ![13, 15].includes(ogrn.length)) throw new Error('ОГРН должен содержать 13 или 15 цифр')
  const city = cleanText(raw.city, 120)
  const address = cleanText(raw.address, 400)
  const phone = normalizePhone(raw.phone)
  const domain = normalizeDomain(raw.domain)
  const latitude = raw.latitude === '' || raw.latitude === null || raw.latitude === undefined ? undefined : Number(raw.latitude)
  const longitude = raw.longitude === '' || raw.longitude === null || raw.longitude === undefined ? undefined : Number(raw.longitude)
  if ((latitude === undefined) !== (longitude === undefined)) throw new Error('Широта и долгота должны быть указаны вместе')
  if (latitude !== undefined && (!Number.isFinite(latitude) || !Number.isFinite(longitude) || Math.abs(latitude) > 90 || Math.abs(longitude!) > 180)) {
    throw new Error('Некорректные координаты')
  }
  const source_url = cleanText(raw.source_url, 1000)
  const source_updated_at = raw.source_updated_at ? new Date(String(raw.source_updated_at)).toISOString() : undefined
  const okved = normalizeOkved(raw.okved)
  const metadata = normalizeMetadata(raw.metadata)
  const organizationIdentity = inn || `${provider}:${external_id}`
  const organization_id = stableId('org', organizationIdentity)
  const locationIdentity = `${organization_id}|${provider}|${external_id}|${normalizeIdentityText(address)}|${normalizeIdentityText(city)}`
  const location_id = stableId('loc', locationIdentity)
  const source_record_id = stableId('src', `${provider}:${external_id}`)
  const canonical = { provider, external_id, company_name, normalized_name, inn, ogrn, okved, city, address, phone, domain, latitude, longitude, source_url, source_updated_at, metadata }
  const content_hash = createHash('sha256').update(JSON.stringify(canonical)).digest('hex')
  return { ...canonical, organization_id, location_id, source_record_id, content_hash }
}

