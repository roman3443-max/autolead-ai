import assert from 'node:assert/strict'
import test from 'node:test'
import { canonicalLeadHost } from '../src/pipeline'

test('canonical host collapses www and paths', () => {
  assert.equal(canonicalLeadHost('https://www.example.ru/contacts'), 'example.ru')
  assert.equal(canonicalLeadHost('https://example.ru/services?x=1'), 'example.ru')
})

test('rejects directories and non-web URLs', () => {
  assert.equal(canonicalLeadHost('https://sub.zoon.ru/firm'), null)
  assert.equal(canonicalLeadHost('javascript:alert(1)'), null)
  assert.equal(canonicalLeadHost('not-a-url'), null)
})

test('does not merge distinct subdomains without evidence of shared ownership', () => {
  assert.equal(canonicalLeadHost('https://service.example.ru'), 'service.example.ru')
  assert.equal(canonicalLeadHost('https://parts.example.ru'), 'parts.example.ru')
})

test('rejects private network, credentials and localhost scraper targets', () => {
  for (const url of ['http://127.0.0.1/admin', 'http://192.168.1.1/', 'http://[::1]/', 'http://localhost/', 'https://user:pass@example.ru/', 'http://internal/']) {
    assert.equal(canonicalLeadHost(url), null, url)
  }
})
