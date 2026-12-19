import test from 'node:test'
import assert from 'node:assert/strict'

test('canonical company, outlet and evidence schema initializes in PostgreSQL-compatible mode', async () => {
  process.env.NODE_ENV = 'test'
  process.env.DATABASE_URL = 'pgmem://test'
  process.env.JWT_SECRET = 'test-secret-at-least-thirty-two-characters'
  process.env.ADMIN_EMAIL = 'schema-test@example.com'
  process.env.ADMIN_PASSWORD = 'schema-test-password'

  const { initDb, closeDb, dbMode, db } = await import('./index.ts')
  const { prepareRegistryRecord } = await import('../lib/registryImport.ts')
  try {
    assert.equal(await initDb(), 'pg')
    assert.equal(dbMode(), 'pg')
    const record = prepareRegistryRecord('msp', {
      external_id: 'schema-record-1', company_name: 'ООО Авто Тест', inn: '7707083893',
      city: 'Москва', address: 'ул. Ленина, 1', okved: ['45.20'],
    })
    assert.equal(await db.registry.upsert(record), 'created')
    assert.equal(await db.registry.upsert(record), 'unchanged')
    const changed = prepareRegistryRecord('msp', {
      external_id: 'schema-record-1', company_name: 'ООО Авто Тест', inn: '7707083893',
      city: 'Москва', address: 'ул. Ленина, 2', okved: ['45.20'],
    })
    assert.equal(await db.registry.upsert(changed), 'updated')
    const candidates = await db.registry.searchCandidates('Москва', ['45.20'], 10)
    assert.equal(candidates.length, 1)
  } finally {
    await closeDb()
  }
})
