import assert from 'node:assert/strict'
import test from 'node:test'
import { overpassElementsToRegistryRecords } from '../src/lib/osmAdapter'

test('OSM adapter keeps provenance and excludes explicitly wrong-city results', () => {
  const records = overpassElementsToRegistryRecords([
    { type: 'node', id: 101, lat: 56.84, lon: 60.61, tags: { name: 'СТО Центр', shop: 'car_repair', 'addr:city': 'Екатеринбург', 'contact:phone': '+73430000000' } },
    { type: 'node', id: 102, lat: 48.70, lon: 44.50, tags: { name: 'СТО Волгоград', shop: 'car_repair', 'addr:city': 'Волгоград' } },
    { type: 'way', id: 103, center: { lat: 56.83, lon: 60.62 }, tags: { name: 'Магазин деталей', shop: 'car_parts' } },
    { type: 'node', id: 104, lat: 56.83, lon: 60.62, tags: { name: 'СТО без города', shop: 'car_repair', 'addr:city': 'ЕКАТЕРИНБУРГ' } },
    { type: 'node', id: 105, lat: 56.83, lon: 60.62, tags: { name: 'Без координат', shop: 'car_repair' } },
  ], 'Екатеринбург')
  assert.equal(records.length, 3)
  assert.ok(records.every(record => record.city.toLowerCase() === 'екатеринбург'))
  assert.equal(records[0].source_url, 'https://www.openstreetmap.org/node/101')
  assert.equal(records[0].phone, '+73430000000')
  assert.equal(records[1].source_url, 'https://www.openstreetmap.org/way/103')
  assert.equal(records[1].metadata?.industry, 'магазин автозапчастей')
})
