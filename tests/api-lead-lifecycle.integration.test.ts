import assert from 'node:assert/strict'
import test from 'node:test'
import jwt from 'jsonwebtoken'
import type { AddressInfo } from 'node:net'

test('lead status, opt-out and mass-assignment safeguards over HTTP with isolated database', async () => {
  const keys = ['AUTOLEAD_TEST_MODE', 'DATABASE_URL', 'ADMIN_EMAIL', 'ADMIN_PASSWORD', 'JWT_SECRET'] as const
  const previous = Object.fromEntries(keys.map(key => [key, process.env[key]]))
  Object.assign(process.env, {
    AUTOLEAD_TEST_MODE: '1',
    DATABASE_URL: 'pgmem://test',
    ADMIN_EMAIL: 'admin@example.test',
    ADMIN_PASSWORD: 'temporary-test-password-only',
    JWT_SECRET: 'integration-test-secret-0123456789-abcdefgh',
  })
  let server: import('node:http').Server | undefined
  let closeDb: (() => Promise<void>) | undefined
  try {
    const { app } = await import('../server')
    const database = await import('../src/db/index')
    closeDb = database.closeDb
    await database.initDb()
    await database.db.leads.create({
      id: 'integration-lead', company_name: 'Тестовая СТО', city: 'Екатеринбург',
      status: 'new', lead_score: 10,
      status_history: [{ status: 'new', date: 'initial' }], activities: [],
    })
    server = app.listen(0)
    await new Promise<void>((resolve, reject) => {
      server!.once('listening', resolve)
      server!.once('error', reject)
    })
    const base = 'http://127.0.0.1:' + (server.address() as AddressInfo).port
    const token = jwt.sign({ email: 'manager@example.test', role: 'manager' }, process.env.JWT_SECRET!)
    const request = (method: string, route: string, body?: Record<string, unknown>) => fetch(base + route, {
      method,
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      ...(body ? { body: JSON.stringify(body) } : {}),
    })
    const lead = '/api/leads/integration-lead'
    assert.equal((await request('PUT', lead, { status: 'converted' })).status, 409)
    assert.equal((await request('PUT', lead, { status: 'contacted' })).status, 409)
    assert.equal((await request('PUT', lead, { status_history: [{ status: 'converted' }] })).status, 403)
    assert.equal((await request('PUT', lead, { activities: [{ outcome: 'proposal_sent' }] })).status, 403)
    assert.equal((await request('PUT', lead, { lead_score: 100 })).status, 403)
    assert.equal((await request('PUT', lead, { status: 'in_progress' })).status, 200)
    assert.equal((await database.db.leads.get('integration-lead')).status_history.at(-1).status, 'in_progress')
    assert.equal((await request('POST', lead + '/follow-up', { outcome: 'do_not_contact' })).status, 400)
    assert.equal((await request('POST', lead + '/follow-up', { outcome: 'do_not_contact', note: 'Компания запретила звонки' })).status, 200)
    const blacklisted = await database.db.leads.get('integration-lead')
    assert.equal(blacklisted.status, 'blacklisted')
    assert.equal(blacklisted.next_contact_at, null)
    assert.equal(blacklisted.activities[0].outcome, 'do_not_contact')
    assert.equal((await request('PUT', lead, { status: 'new' })).status, 409)
    assert.equal((await request('POST', lead + '/follow-up', { outcome: 'reached' })).status, 409)
    assert.equal((await request('POST', lead + '/generate-kp')).status, 409)
    const taskPayload = {
      name: 'Поиск СТО Екатеринбург', city: 'Екатеринбург',
      industry: 'автосервис', limit: 5, use_ai: false, use_geocode: false,
      sources: ['osm'],
    }
    const createdTaskResponse = await request('POST', '/api/search-tasks', taskPayload)
    assert.equal(createdTaskResponse.status, 200)
    const createdTask = await createdTaskResponse.json() as { id: string; city: string; sources: string[] }
    assert.equal(createdTask.city, 'Екатеринбург')
    assert.deepEqual(createdTask.sources, ['osm'])
    assert.equal((await request('POST', '/api/search-tasks', { ...taskPayload, limit: 100 })).status, 400)
    const listedTasks = await (await request('GET', '/api/search-tasks')).json() as Array<{ id: string }>
    assert.ok(listedTasks.some(task => task.id === createdTask.id))
    const editedTaskResponse = await request('PUT', '/api/search-tasks/' + createdTask.id, {
      ...taskPayload, name: 'Поиск СТО Екатеринбург, уточнённый', limit: 10,
    })
    assert.equal(editedTaskResponse.status, 200)
    assert.equal((await database.db.tasks.get(createdTask.id)).limit, 10)
    assert.equal((await request('DELETE', '/api/search-tasks/' + createdTask.id)).status, 200)
    assert.equal(await database.db.tasks.get(createdTask.id), null)
    const importPayload = {
      sourceName: 'Контрольный импорт', leads: [
        { company_name: 'Тестовая СТО', city: 'Екатеринбург', domain: 'https://test-sto.example', industry: 'автосервис' },
      ],
    }
    const importPreview = await request('POST', '/api/leads/import', { ...importPayload, dryRun: true })
    assert.equal(importPreview.status, 200)
    const previewData = await importPreview.json() as { dryRun: boolean; imported: number }
    assert.equal(previewData.dryRun, true)
    assert.equal(previewData.imported, 0)

  } finally {
    if (server) await new Promise<void>((resolve, reject) => server!.close(error => error ? reject(error) : resolve()))
    if (closeDb) await closeDb()
    for (const key of keys) {
      if (previous[key] === undefined) delete process.env[key]
      else process.env[key] = previous[key]
    }
  }
})
