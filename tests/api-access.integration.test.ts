import assert from 'node:assert/strict'
import test from 'node:test'
import jwt from 'jsonwebtoken'
import type { AddressInfo } from 'node:net'

test('real Express HTTP API denies unauthenticated access and restricts administrator routes', async () => {
  const previousMode = process.env.AUTOLEAD_TEST_MODE
  const previousSecret = process.env.JWT_SECRET
  const previousDb = process.env.DATABASE_URL
  const previousAdminEmail = process.env.ADMIN_EMAIL
  const previousAdminPassword = process.env.ADMIN_PASSWORD
  const secret = 'integration-test-secret-0123456789-abcdefgh'
  process.env.AUTOLEAD_TEST_MODE = '1'
  process.env.JWT_SECRET = secret
  process.env.DATABASE_URL = 'pgmem://test'
  process.env.ADMIN_EMAIL = 'admin@example.test'
  process.env.ADMIN_PASSWORD = 'temporary-test-password-only'
  let server: import('node:http').Server | undefined
  let closeDb: (() => Promise<void>) | undefined
  try {
    const { initDb, db, closeDb: shutdownDb } = await import('../src/db/index')
    closeDb = shutdownDb
    await initDb()
    await db.users.create({ email: 'manager@example.test', name: 'Manager', role: 'manager', password_hash: 'test' })
    await db.users.create({ email: 'admin@example.test', name: 'Admin', role: 'admin', password_hash: 'test' })
    const { app } = await import('../server')
    server = app.listen(0)
    await new Promise<void>((resolve, reject) => {
      server!.once('listening', resolve)
      server!.once('error', reject)
    })
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
    const managerToken = jwt.sign({ email: 'manager@example.test', role: 'manager', name: 'Manager' }, secret)
    const adminToken = jwt.sign({ email: 'admin@example.test', role: 'admin', name: 'Admin' }, secret)
    const request = (path: string, token?: string, method = 'GET') => fetch(base + path, {
      method,
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    })
    assert.equal((await request('/api/leads')).status, 401)
    assert.equal((await request('/api/leads', 'invalid')).status, 401)
    assert.equal((await request('/api/leads/unknown', undefined, 'DELETE')).status, 401)
    assert.equal((await request('/api/auth/me', managerToken)).status, 200)
    assert.equal((await request('/api/users', managerToken)).status, 403)
    assert.equal((await request('/api/leads/unknown', managerToken, 'DELETE')).status, 403)
    assert.equal((await request('/api/leads/rescore', managerToken, 'POST')).status, 403)
    assert.equal((await request('/api/scoring-config', managerToken, 'PUT')).status, 403)
    assert.equal((await request('/api/supplier-config', managerToken, 'PUT')).status, 403)
    assert.equal((await request('/api/registry/import', managerToken, 'POST')).status, 403)
    assert.equal((await request('/api/auth/me', adminToken)).status, 200)
    await db.users.setRole('admin@example.test', 'manager')
    assert.equal((await request('/api/users', adminToken)).status, 403, 'demoted admin JWT must lose admin rights immediately')
    assert.equal((await request('/api/auth/me', adminToken)).status, 200)
    await db.users.remove('manager@example.test')
    assert.equal((await request('/api/auth/me', managerToken)).status, 401, 'deleted manager JWT must be revoked immediately')
    assert.equal((await request('/api/leads', managerToken)).status, 401)
  } finally {
    if (server) await new Promise<void>((resolve, reject) => server!.close(err => err ? reject(err) : resolve()))
    if (closeDb) await closeDb()
    for (const [key, value] of [['DATABASE_URL', previousDb], ['ADMIN_EMAIL', previousAdminEmail], ['ADMIN_PASSWORD', previousAdminPassword]] as const) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
    if (previousMode === undefined) delete process.env.AUTOLEAD_TEST_MODE
    else process.env.AUTOLEAD_TEST_MODE = previousMode
    if (previousSecret === undefined) delete process.env.JWT_SECRET
    else process.env.JWT_SECRET = previousSecret
  }
})
