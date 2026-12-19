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
    await database.db.users.create({ email: 'ivanov@uralavtoopt.ru', name: 'Иванов', role: 'manager', password_hash: 'test' })
    await database.db.users.create({ email: 'petrova@uralavtoopt.ru', name: 'Петрова', role: 'manager', password_hash: 'test' })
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
    const token = jwt.sign({ email: 'ivanov@uralavtoopt.ru', role: 'manager' }, process.env.JWT_SECRET!)
    const request = (method: string, route: string, body?: Record<string, unknown>) => fetch(base + route, {
      method,
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      ...(body ? { body: JSON.stringify(body) } : {}),
    })
    const adminToken = jwt.sign({ email: 'admin@example.test', role: 'admin' }, process.env.JWT_SECRET!)
    const adminRequest = (method: string, route: string, body?: Record<string, unknown>) => fetch(base + route, {
      method,
      headers: { Authorization: 'Bearer ' + adminToken, 'Content-Type': 'application/json' },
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
    // Manager journey on a separate discovered workshop: assignment, contact, follow-up, KP gate.
    await database.db.leads.create({
      id: 'journey-sto', company_name: 'СТО Маршрут', city: 'Екатеринбург',
      address: 'Ленина, 10', phone: '+73432000000',
      source_provider: 'OSM', source_url: 'https://www.openstreetmap.org/node/101',
      qualification_status: 'qualified', status: 'new', lead_score: 85,
      status_history: [{ status: 'new', date: 'initial' }], activities: [],
      lpr: [], lpr_emails: [], brands: [],
    })
    const journey = '/api/leads/journey-sto'
    assert.equal((await request('PUT', journey, { assigned_manager_id: 'manager-2' })).status, 403)
    assert.equal((await database.db.leads.get('journey-sto')).assigned_manager_id ?? null, null)
    const assigned = await adminRequest('PUT', journey, { assigned_manager_id: 'mgr_1', status: 'in_progress' })
    assert.equal(assigned.status, 200)
    let current = await database.db.leads.get('journey-sto')
    assert.equal(current.assigned_manager_id, 'mgr_1')
    assert.equal(current.status, 'in_progress')
    assert.equal((await request('PUT', journey, { assigned_manager_id: 'manager-2' })).status, 403)
    assert.equal((await database.db.leads.get('journey-sto')).assigned_manager_id, 'mgr_1')
    assert.equal(current.source_url, 'https://www.openstreetmap.org/node/101')
    const outsiderToken = jwt.sign({ email: 'petrova@uralavtoopt.ru', role: 'manager' }, process.env.JWT_SECRET!)
    const outsider = (method: string, route: string, body?: Record<string, unknown>) => fetch(base + route, {
      method,
      headers: { Authorization: 'Bearer ' + outsiderToken, 'Content-Type': 'application/json' },
      ...(body ? { body: JSON.stringify(body) } : {}),
    })
    assert.equal((await outsider('PUT', journey, { comments: 'Чужое изменение' })).status, 403)
    assert.equal((await outsider('POST', journey + '/follow-up', { outcome: 'reached', note: 'Чужой звонок' })).status, 403)
    assert.equal((await outsider('POST', journey + '/generate-kp', { items: [] })).status, 403)
    assert.equal((await outsider('GET', journey + '/pdf')).status, 404) // no document exists yet
    const outsiderList = await (await outsider('GET', '/api/leads')).json() as Array<{ id: string }>
    assert.ok(!outsiderList.some(item => item.id === 'journey-sto'))
    const ownerList = await (await request('GET', '/api/leads')).json() as Array<{ id: string }>
    assert.ok(ownerList.some(item => item.id === 'journey-sto'))
    assert.equal((await outsider('POST', '/api/leads/geocode-missing', { leadIds: ['journey-sto'] })).status, 403)
    assert.equal((await outsider('POST', '/api/leads/import', { leads: [{ company_name: 'Подмена' }] })).status, 403)
    assert.equal((await outsider('POST', '/api/sectors', { name: 'Чужой сектор' })).status, 403)
    const outsiderCsv = await (await outsider('GET', '/api/leads/export')).text()
    assert.ok(!outsiderCsv.includes('СТО Маршрут'))
    const ownerCsv = await (await request('GET', '/api/leads/export')).text()
    assert.ok(ownerCsv.includes('СТО Маршрут'))
    const outsiderAnalytics = await (await outsider('GET', '/api/analytics')).json() as { managers: Array<{ id: string }>; total: number }
    assert.ok(!outsiderAnalytics.managers.some(manager => manager.id === 'mgr_1'))
    const ownerAnalytics = await (await request('GET', '/api/analytics')).json() as { total: number }
    assert.equal(ownerAnalytics.total, outsiderAnalytics.total + 1)
    const nextContact = '2026-12-22T09:30:00.000Z'
    const firstCall = await request('POST', journey + '/follow-up', {
      outcome: 'no_answer', note: 'Не ответили, повторить звонок',
      next_contact_at: nextContact,
    })
    assert.equal(firstCall.status, 200)
    current = await database.db.leads.get('journey-sto')
    assert.equal(current.next_contact_at, nextContact)
    assert.equal(current.activities[0].outcome, 'no_answer')
    assert.equal(current.activities[0].next_contact_at, nextContact)
    assert.equal(current.assigned_manager_id, 'mgr_1')
    assert.equal(current.status, 'in_progress')
    assert.equal((await request('POST', journey + '/follow-up', { outcome: 'proposal_sent', note: 'КП отправлено' })).status, 409)
    assert.equal((await request('POST', journey + '/generate-kp', { items: [] })).status, 409)
    current = await database.db.leads.get('journey-sto')
    assert.equal(current.status, 'in_progress')
    assert.equal(current.pdf_file ?? null, null)
    assert.equal(current.activities.length, 1)
    assert.equal(current.source_url, 'https://www.openstreetmap.org/node/101')
    // Successful quote must use a real catalog item, persist its document, and
    // change status to sent only after a recorded delivery action.
    await database.db.settings.set('supplier_config', {
      name: 'Тестовый поставщик',
      catalogItems: [{ sku: 'TEST-001', brand: 'TESTBRAND', name: 'Фильтр масляный', price: 250, stock: 12 }],
      payment_terms: 'Предоплата', delivery: 'Самовывоз',
    })
    const branded = await request('PUT', journey, { brands: ['TESTBRAND'] })
    assert.equal(branded.status, 200)
    const generated = await request('POST', journey + '/generate-kp', {
      items: [{ sku: 'TEST-001', quantity: 2 }],
    })
    assert.equal(generated.status, 200, await generated.text().catch(() => ''))
    current = await database.db.leads.get('journey-sto')
    assert.equal(current.status, 'proposal_ready')
    assert.equal(current.proposal_total, 500)
    assert.equal(current.proposal_items[0].quantity, 2)
    assert.ok(current.pdf_file)
    assert.equal(current.status_history.at(-1).status, 'proposal_ready')
    const document = await request('GET', journey + '/pdf')
    assert.equal(document.status, 200)
    assert.match(document.headers.get('content-type') || '', /text\/html/)
    assert.match(await document.text(), /Фильтр масляный/)
    assert.equal((await outsider('GET', journey + '/pdf')).status, 403)
    const sent = await request('POST', journey + '/follow-up', {
      outcome: 'proposal_sent', note: 'КП отправлено клиенту по согласованному каналу',
      next_contact_at: '2026-12-24T10:00:00.000Z',
    })
    assert.equal(sent.status, 200)
    current = await database.db.leads.get('journey-sto')
    assert.equal(current.status, 'contacted')
    assert.equal(current.activities[0].outcome, 'proposal_sent')
    assert.equal(current.activities[1].outcome, 'no_answer')
    assert.equal(current.status_history.at(-1).status, 'contacted')
    assert.equal(current.assigned_manager_id, 'mgr_1')
    assert.equal(current.source_url, 'https://www.openstreetmap.org/node/101')
    assert.equal((await request('PUT', journey, { status: 'converted' })).status, 409)
    const taskPayload = {
      name: 'Поиск СТО Екатеринбург', city: 'Екатеринбург',
      industry: 'автосервис', limit: 5, use_ai: false, use_geocode: false,
      sources: ['osm'],
    }
    assert.equal((await request('POST', '/api/search-tasks', taskPayload)).status, 403)
    assert.equal((await request('GET', '/api/search-tasks')).status, 403)
    assert.equal((await request('POST', '/api/run-pipeline', { city: 'Екатеринбург' })).status, 403)
    assert.equal((await request('GET', '/api/pipeline-status/unrelated-job')).status, 403)
    const createdTaskResponse = await adminRequest('POST', '/api/search-tasks', taskPayload)
    assert.equal(createdTaskResponse.status, 200)
    const createdTask = await createdTaskResponse.json() as { id: string; city: string; sources: string[] }
    assert.equal(createdTask.city, 'Екатеринбург')
    assert.equal((await request('PUT', '/api/search-tasks/' + createdTask.id, taskPayload)).status, 403)
    assert.equal((await request('DELETE', '/api/search-tasks/' + createdTask.id)).status, 403)
    assert.equal((await request('POST', '/api/search-tasks/' + createdTask.id + '/run')).status, 403)
    assert.deepEqual(createdTask.sources, ['osm'])
    assert.equal((await adminRequest('POST', '/api/search-tasks', { ...taskPayload, limit: 100 })).status, 400)
    const listedTasks = await (await adminRequest('GET', '/api/search-tasks')).json() as Array<{ id: string }>
    assert.ok(listedTasks.some(task => task.id === createdTask.id))
    const editedTaskResponse = await adminRequest('PUT', '/api/search-tasks/' + createdTask.id, {
      ...taskPayload, name: 'Поиск СТО Екатеринбург, уточнённый', limit: 10,
    })
    assert.equal(editedTaskResponse.status, 200)
    assert.equal((await database.db.tasks.get(createdTask.id)).limit, 10)
    assert.equal((await adminRequest('DELETE', '/api/search-tasks/' + createdTask.id)).status, 200)
    assert.equal(await database.db.tasks.get(createdTask.id), null)
    const importPayload = {
      sourceName: 'Контрольный импорт', leads: [
        { company_name: 'Тестовая СТО', city: 'Екатеринбург', domain: 'https://test-sto.example', industry: 'автосервис' },
      ],
    }
    const importPreview = await adminRequest('POST', '/api/leads/import', { ...importPayload, dryRun: true })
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
