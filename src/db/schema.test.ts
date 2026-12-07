import test from 'node:test'
import assert from 'node:assert/strict'

test('canonical company, outlet and evidence schema initializes in PostgreSQL-compatible mode', async () => {
  process.env.NODE_ENV = 'test'
  process.env.DATABASE_URL = 'pgmem://test'
  process.env.JWT_SECRET = 'test-secret-at-least-thirty-two-characters'
  process.env.ADMIN_EMAIL = 'schema-test@example.com'
  process.env.ADMIN_PASSWORD = 'schema-test-password'

  const { initDb, closeDb, dbMode } = await import('./index.ts')
  try {
    assert.equal(await initDb(), 'pg')
    assert.equal(dbMode(), 'pg')
  } finally {
    await closeDb()
  }
})
