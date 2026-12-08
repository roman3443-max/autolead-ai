import test from 'node:test'
import assert from 'node:assert/strict'
import { buildAutomotiveOverpassQuery, getOverpassEndpoints, overpassElementsToRegistryRecords, searchOsmAutomotive } from './osmAdapter.ts'

test('builds bounded automotive Overpass query', () => {
  const query = buildAutomotiveOverpassQuery('Екатеринбург')
  assert.match(query, /area\["name"="Екатеринбург"\]/)
  assert.match(query, /car_repair\|car_parts\|tyres/)
})

test('reports an Overpass service error even when it is returned with HTTP 200', async () => {
  const originalFetch = globalThis.fetch
  globalThis.fetch = async () => new Response(
    '<p><strong style="color:red">Error</strong>: runtime error: backend unavailable </p>',
    { status: 200, headers: { 'content-type': 'text/html' } },
  )
  try {
    await assert.rejects(() => searchOsmAutomotive('Москва'), /backend unavailable/)
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('reports a JSON Overpass remark instead of returning an empty result', async () => {
  const originalFetch = globalThis.fetch
  globalThis.fetch = async () => new Response(JSON.stringify({ remark: 'runtime timeout', elements: [] }), { status: 200 })
  try {
    await assert.rejects(() => searchOsmAutomotive('Москва'), /runtime timeout/)
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('falls back to the next Overpass endpoint', async () => {
  const originalFetch = globalThis.fetch
  const originalPrimary = process.env.OVERPASS_URL
  const originalFallbacks = process.env.OVERPASS_FALLBACK_URLS
  process.env.OVERPASS_URL = 'https://primary.test/api'
  process.env.OVERPASS_FALLBACK_URLS = 'https://fallback.test/api'
  const calls: string[] = []
  globalThis.fetch = async (input) => {
    const url = String(input)
    calls.push(url)
    if (url.includes('primary.test')) return new Response('unavailable', { status: 504 })
    return new Response(JSON.stringify({ elements: [] }), { status: 200 })
  }
  try {
    assert.deepEqual(await searchOsmAutomotive('Москва'), [])
    assert.deepEqual(calls.slice(0, 2), ['https://primary.test/api', 'https://fallback.test/api'])
  } finally {
    globalThis.fetch = originalFetch
    if (originalPrimary === undefined) delete process.env.OVERPASS_URL
    else process.env.OVERPASS_URL = originalPrimary
    if (originalFallbacks === undefined) delete process.env.OVERPASS_FALLBACK_URLS
    else process.env.OVERPASS_FALLBACK_URLS = originalFallbacks
  }
})

test('deduplicates configured Overpass endpoints', () => {
  const originalPrimary = process.env.OVERPASS_URL
  const originalFallbacks = process.env.OVERPASS_FALLBACK_URLS
  process.env.OVERPASS_URL = 'https://same.test/api'
  process.env.OVERPASS_FALLBACK_URLS = 'https://same.test/api, https://other.test/api'
  try {
    const endpoints = getOverpassEndpoints()
    assert.equal(endpoints.filter(endpoint => endpoint === 'https://same.test/api').length, 1)
    assert.ok(endpoints.includes('https://other.test/api'))
  } finally {
    if (originalPrimary === undefined) delete process.env.OVERPASS_URL
    else process.env.OVERPASS_URL = originalPrimary
    if (originalFallbacks === undefined) delete process.env.OVERPASS_FALLBACK_URLS
    else process.env.OVERPASS_FALLBACK_URLS = originalFallbacks
  }
})

test('maps OSM POI to normalized registry input with coordinates and contacts', () => {
  const records = overpassElementsToRegistryRecords([{
    type: 'node', id: 42, lat: 56.8, lon: 60.6,
    tags: { name: 'Авто Плюс', shop: 'car_repair', 'addr:city': 'Екатеринбург', 'addr:street': 'Ленина', 'addr:housenumber': '10', phone: '+7 900 000-00-00' },
  }], 'Екатеринбург')
  assert.equal(records.length, 1)
  assert.equal(records[0].external_id, 'node/42')
  assert.equal(records[0].address, 'Екатеринбург, Ленина, 10')
  assert.equal(records[0].latitude, 56.8)
  assert.equal((records[0].metadata as any).industry, 'автосервис')
})

