import type { RegistryInputRecord } from './registryImport.ts'

export interface OverpassElement {
  type: 'node' | 'way' | 'relation'
  id: number
  lat?: number
  lon?: number
  center?: { lat: number; lon: number }
  tags?: Record<string, string>
}

function escapeOverpass(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
}

export function buildAutomotiveOverpassQuery(city: string): string {
  const safeCity = escapeOverpass(String(city || '').trim())
  if (safeCity.length < 2 || safeCity.length > 120) throw new Error('Некорректный город для поиска OSM')
  return `[out:json][timeout:25];
area["name"="${safeCity}"]["boundary"="administrative"]->.searchArea;
(
  nwr["shop"~"^(car_repair|car_parts|tyres)$"](area.searchArea);
  nwr["craft"="car_repair"](area.searchArea);
  nwr["service:vehicle:truck_repair"="yes"](area.searchArea);
  nwr["wholesale"="car_parts"](area.searchArea);
);
out center tags;`
}

function addressFromTags(tags: Record<string, string>, fallbackCity: string): string {
  const street = [tags['addr:street'], tags['addr:housenumber']].filter(Boolean).join(', ')
  return [tags['addr:postcode'], tags['addr:city'] || fallbackCity, street].filter(Boolean).join(', ')
}

export function overpassElementsToRegistryRecords(elements: OverpassElement[], city: string): RegistryInputRecord[] {
  const records: RegistryInputRecord[] = []
  for (const element of elements) {
    const tags = element.tags || {}
    const companyName = tags.name || tags.operator || tags.brand
    if (!companyName) continue
    // An administrative Overpass area may include settlements with a different
    // explicit postal city. Never silently attribute those records to the query city.
    const declaredCity = String(tags['addr:city'] || '').trim()
    const normalizedCity = (value: string) => value.toLocaleLowerCase('ru-RU').replace(/ё/g, 'е').replace(/\s+/g, ' ').trim()
    if (declaredCity && normalizedCity(declaredCity) !== normalizedCity(city)) continue
    const latitude = element.lat ?? element.center?.lat
    const longitude = element.lon ?? element.center?.lon
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) continue
    const kind = tags.shop === 'car_parts' || tags.wholesale === 'car_parts'
      ? 'магазин автозапчастей'
      : tags.shop === 'tyres' ? 'шиномонтаж / шины' : 'автосервис'
    records.push({
      external_id: `${element.type}/${element.id}`,
      company_name: companyName,
      city: tags['addr:city'] || city,
      address: addressFromTags(tags, city),
      phone: tags['contact:phone'] || tags.phone || '',
      domain: tags['contact:website'] || tags.website || '',
      latitude,
      longitude,
      source_url: `https://www.openstreetmap.org/${element.type}/${element.id}`,
      metadata: {
        osm_type: element.type,
        osm_id: element.id,
        industry: kind,
        opening_hours: tags.opening_hours || '',
        email: tags['contact:email'] || tags.email || '',
        brand: tags.brand || '',
        operator: tags.operator || '',
        osm_tags: tags,
      },
    })
  }
  return records
}

export function getOverpassEndpoints(): string[] {
  const configured = [
    process.env.OVERPASS_URL,
    ...(process.env.OVERPASS_FALLBACK_URLS || '').split(','),
  ].map(value => String(value || '').trim()).filter(Boolean)
  const defaults = [
    'https://maps.vk.com/osm/tools/overpass/api/interpreter',
    'https://overpass-api.de/api/interpreter',
    'https://overpass.kumi.systems/api/interpreter',
  ]
  return [...new Set([...configured, ...defaults])]
}

async function fetchOverpass(endpoint: string, city: string, signal?: AbortSignal): Promise<RegistryInputRecord[]> {
  const timeoutSignal = AbortSignal.timeout(18_000)
  const combinedSignal = signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
      'User-Agent': 'AutoLeadAI/1.0 (B2B lead discovery; contact configured by deployment owner)',
    },
    body: new URLSearchParams({ data: buildAutomotiveOverpassQuery(city) }),
    signal: combinedSignal,
  })
  if (!response.ok) throw new Error(`Overpass вернул HTTP ${response.status}`)
  const body = await response.text()
  let payload: any
  try {
    payload = JSON.parse(body)
  } catch {
    const serviceError = body.match(/(?:Error|ошибка)<\/strong>:\s*([^<]+)/i)?.[1]?.trim()
    throw new Error(serviceError ? `Overpass: ${serviceError}` : 'Overpass вернул ответ не в формате JSON')
  }
  if (payload?.remark) throw new Error(`Overpass: ${String(payload.remark).slice(0, 300)}`)
  return overpassElementsToRegistryRecords(Array.isArray(payload?.elements) ? payload.elements : [], city)
}

export async function searchOsmAutomotive(city: string, signal?: AbortSignal): Promise<RegistryInputRecord[]> {
  const errors: string[] = []
  for (const endpoint of getOverpassEndpoints()) {
    try {
      return await fetchOverpass(endpoint, city, signal)
    } catch (error: any) {
      if (signal?.aborted) throw error
      let host = endpoint
      try { host = new URL(endpoint).hostname } catch { /* keep endpoint */ }
      errors.push(`${host}: ${String(error?.message || error).slice(0, 120)}`)
    }
  }
  throw new Error(`Все Overpass endpoint'ы недоступны: ${errors.join(' · ')}`)
}

