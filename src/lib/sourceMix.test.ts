import test from 'node:test'
import assert from 'node:assert/strict'
import { interleaveLeadSources } from './sourceMix.ts'

test('mixes web, mapped and registry candidates without source starvation', () => {
  const mixed = interleaveLeadSources([
    ['web-1', 'web-2', 'web-3'],
    ['osm-1', 'osm-2'],
    ['registry-1', 'registry-2', 'registry-3'],
  ])
  assert.deepEqual(mixed, [
    'web-1', 'osm-1', 'registry-1',
    'web-2', 'osm-2', 'registry-2',
    'web-3', 'registry-3',
  ])
})

test('continues with available sources when an integration returns no data', () => {
  assert.deepEqual(interleaveLeadSources([[], ['osm-1'], ['registry-1', 'registry-2']]), [
    'osm-1', 'registry-1', 'registry-2',
  ])
})
