import assert from 'node:assert/strict'
import test from 'node:test'
import { isGeocodeMatch } from '../src/pipeline'

test('accepts verified city in Nominatim address', () => {
  assert.equal(isGeocodeMatch({ address: { city: 'Екатеринбург', state: 'Свердловская область' } }, 'Екатеринбург'), true)
  assert.equal(isGeocodeMatch({ address: { town: 'Пятигорск' } }, 'Пятигорск'), true)
})

test('rejects different city even when region is correct', () => {
  assert.equal(isGeocodeMatch({ address: { city: 'Волгоград', state: 'Свердловская область' } }, 'Екатеринбург'), false)
})

test('rejects missing city, missing address and partial city matches', () => {
  assert.equal(isGeocodeMatch({ display_name: 'Екатеринбург' }, 'Екатеринбург'), false)
  assert.equal(isGeocodeMatch({ address: { state: 'Свердловская область' } }, 'Екатеринбург'), false)
  assert.equal(isGeocodeMatch({ address: { city: 'Екатеринбургский' } }, 'Екатеринбург'), false)
})

test('normalizes spelling and punctuation without fuzzy city matching', () => {
  assert.equal(isGeocodeMatch({ address: { city: 'Орёл' } }, 'Орел'), true)
  assert.equal(isGeocodeMatch({ address: { city: 'Нижний-Новгород' } }, 'Нижний Новгород'), true)
})

test('rejects city district if explicit city contradicts requested city', () => {
  assert.equal(isGeocodeMatch({ address: { city: 'Волгоград', city_district: 'Екатеринбург' } }, 'Екатеринбург'), false)
})
