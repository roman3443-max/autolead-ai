// Унифицированный слой данных: PostgreSQL (Supabase) / pg-mem (тесты) / JSON-fallback.
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import type { PreparedRegistryRecord } from '../lib/registryImport.ts'

// Загружаем .env независимо от точки входа (скрипты, тесты, сервер)
const envPath = path.join(process.cwd(), '.env')
if (fs.existsSync(envPath)) {
  fs.readFileSync(envPath, 'utf-8').split('\n').forEach(line => {
    const eq = line.indexOf('=')
    if (eq > 0 && !line.trim().startsWith('#')) {
      const key = line.slice(0, eq).trim()
      if (!process.env[key]) process.env[key] = line.slice(eq + 1).trim()
    }
  })
}

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const rootDir = process.cwd()
const SCHEMA = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf-8')

type Exec = (sql: string, params?: any[]) => Promise<any[]>

let mode: 'pg' | 'json' = 'json'
let exec: Exec | null = null
let pgPool: any = null
let pgClient: any = null
let pgmemDb: any = null
let jsonPipelineLock: string | null = null
const PIPELINE_LOCK_TTL_MS = 5 * 60 * 1000

// ---------- JSON-fallback ----------
const jsonStore = {
  read(file: string, fallback: any) {
    const p = path.join(rootDir, file)
    if (!fs.existsSync(p)) return fallback
    try { return JSON.parse(fs.readFileSync(p, 'utf-8')) } catch { return fallback }
  },
  write(file: string, data: any) {
    fs.writeFileSync(path.join(rootDir, file), JSON.stringify(data, null, 2))
  }
}

// ---------- init ----------
// Схему выполняем по одному выражению: идемпотентно и устойчиво к обрывам/пулерам
const SCHEMA_CLEAN = SCHEMA.split('\n').filter(l => !l.trim().startsWith('--')).join('\n')
const SCHEMA_STATEMENTS = SCHEMA_CLEAN.split(';').map(s => s.trim()).filter(Boolean)

async function runSchema() {
  for (const stmt of SCHEMA_STATEMENTS) {
    await exec!(stmt)
  }
}

const RETRYABLE_DATABASE_CODES = new Set([
  'ECONNRESET', 'ETIMEDOUT', 'ECONNREFUSED', 'ENOTFOUND', 'EPIPE',
  '57P01', // administrator_shutdown
  '57P02', // crash_shutdown
  '57P03', // cannot_connect_now
])

export function isRetryableDatabaseError(error: any): boolean {
  const code = String(error?.code || '')
  return RETRYABLE_DATABASE_CODES.has(code) || code.startsWith('08')
}

export async function initDb(): Promise<'pg' | 'json'> {
  const url = process.env.DATABASE_URL || ''

  if (url === 'pgmem://test' && process.env.NODE_ENV !== 'test') throw new Error('pgmem разрешён только при NODE_ENV=test')
  if (url === 'pgmem://test') {
    const { newDb } = await import('pg-mem')
    pgmemDb = newDb()
    const adapter = pgmemDb.adapters.createPg()
    pgClient = new adapter.Client()
    await pgClient.connect()
    exec = async (sql, params) => (await pgClient.query(sql, params)).rows
    await runSchema()
    mode = 'pg'
    await seedAdminIfEmpty()
    return mode
  }

  if (url) {
    const { Pool } = await import('pg')
    pgPool = new Pool({
      connectionString: url,
      ssl: url.includes('supabase') ? { rejectUnauthorized: true } : undefined,
      keepAlive: true,
      connectionTimeoutMillis: 10_000,
      idleTimeoutMillis: 30_000,
      query_timeout: 30_000,
      statement_timeout: 30_000,
    })
    pgPool.on('error', (error: any) => {
      console.error('⚠️ PostgreSQL закрыл неактивное соединение; пул создаст новое:', String(error?.code || error?.message || error))
    })
    exec = async (sql, params) => {
      for (let attempt = 1; attempt <= 4; attempt++) {
        try {
          return (await pgPool.query(sql, params)).rows
        } catch (e: any) {
          if (!isRetryableDatabaseError(e) || attempt === 4) throw e
          await new Promise(resolve => setTimeout(resolve, attempt * 250))
        }
      }
      return []
    }
    await runSchema()
    mode = 'pg'
    await seedLegacyJsonOnceIfRequested()
    await seedAdminIfEmpty()
    return mode
  }

  const isProduction = process.env.NODE_ENV === 'production' || Boolean(process.env.RAILWAY_ENVIRONMENT || process.env.RAILWAY_ENVIRONMENT_NAME)
  if (isProduction) {
    throw new Error('DATABASE_URL обязательна в production. JSON-хранилище разрешено только для локальной разработки.')
  }

  mode = 'json'
  await seedUsersJsonIfEmpty()
  return mode
}

export function dbMode() { return mode }

export async function closeDb() {
  if (pgPool) await pgPool.end().catch(() => {})
  if (pgClient) await pgClient.end().catch(() => {})
  if (pgmemDb) pgmemDb.close && pgmemDb.close()
}

// ---------- explicit one-time legacy import ----------
const LEGACY_IMPORT_MARKER = 'migration:legacy-json-import:v1'

async function seedLegacyJsonOnceIfRequested() {
  if (process.env.IMPORT_JSON_SEED !== 'true') return

  const marker = await exec!('SELECT key FROM settings WHERE key = $1', [LEGACY_IMPORT_MARKER])
  if (marker.length) return

  // Import is opt-in and insert-only. Existing IDs/settings are never updated;
  // this marker prevents deleted legacy rows from being re-created on later boots.
  await seedLegacyJson()
  await exec!('INSERT INTO settings (key, data) VALUES ($1, $2) ON CONFLICT (key) DO NOTHING', [LEGACY_IMPORT_MARKER, JSON.stringify({ imported_at: new Date().toISOString() })])
  console.log('📦 Одноразовый импорт JSON-данных завершён; удалите IMPORT_JSON_SEED из окружения.')
}

async function seedLegacyJson() {
  if (fs.existsSync(path.join(rootDir, 'leads_db.json'))) {
    const leads = jsonStore.read('leads_db.json', [])
    for (const l of leads) await insertLead(l, false)
  }
  if (fs.existsSync(path.join(rootDir, 'search_tasks.json'))) {
    const tasks = jsonStore.read('search_tasks.json', [])
    for (const t of tasks) await insertTask(t, false)
  }
  if (fs.existsSync(path.join(rootDir, 'managers.json'))) {
    const m = jsonStore.read('managers.json', [])
    for (const x of m) await exec!('INSERT INTO managers (id, data) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING', [x.id, JSON.stringify(x)])
  }
  if (fs.existsSync(path.join(rootDir, 'sectors.json'))) {
    const s = jsonStore.read('sectors.json', [])
    for (const x of s) await exec!('INSERT INTO sectors (id, data) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING', [x.id, JSON.stringify(x)])
  }
  for (const key of ['supplier_config', 'scoring_config']) {
    const f = `${key}.json`
    if (fs.existsSync(path.join(rootDir, f))) {
      await exec!('INSERT INTO settings (key, data) VALUES ($1, $2) ON CONFLICT (key) DO NOTHING', [key, JSON.stringify(jsonStore.read(f, {}))])
    }
  }
  // КП-файлы из kp_final
  const kpDir = path.join(rootDir, 'kp_final')
  if (fs.existsSync(kpDir)) {
    let n = 0
    for (const f of fs.readdirSync(kpDir).filter(f => f.endsWith('.html'))) {
      const leads = await exec!('SELECT id FROM leads WHERE data->>\'pdf_file\' = $1 LIMIT 1', [f])
      await exec!('INSERT INTO kp_files (filename, lead_id, content) VALUES ($1, $2, $3) ON CONFLICT (filename) DO NOTHING',
        [f, leads[0]?.id || null, fs.readFileSync(path.join(kpDir, f), 'utf-8')])
      n++
    }
  }
}

function requireAdminBootstrapCredentials(): { email: string; password: string } {
  const email = process.env.ADMIN_EMAIL?.trim().toLowerCase() || ''
  const password = process.env.ADMIN_PASSWORD || ''
  if (!email || !password || password.length < 12) {
    throw new Error('Для первого запуска задайте ADMIN_EMAIL и ADMIN_PASSWORD (не менее 12 символов).')
  }
  return { email, password }
}

async function seedAdminIfEmpty() {
  const rows = await exec!('SELECT COUNT(*)::int AS n FROM users')
  if (rows[0].n === 0) {
    const { email, password } = requireAdminBootstrapCredentials()
    const bcrypt = await import('bcryptjs')
    const hash = await bcrypt.hash(password, 10)
    await exec!('INSERT INTO users (email, name, password_hash, role) VALUES ($1, $2, $3, $4)', [email, 'Администратор', hash, 'admin'])
    console.log(`👤 Создан аккаунт администратора: ${email}`)
  }
}

async function seedUsersJsonIfEmpty() {
  const p = path.join(rootDir, 'users.json')
  let users: any[] = []
  if (fs.existsSync(p)) {
    try { users = JSON.parse(fs.readFileSync(p, 'utf-8')) } catch { users = [] }
  }
  if (users.length === 0) {
    const { email, password } = requireAdminBootstrapCredentials()
    const bcrypt = await import('bcryptjs')
    const password_hash = await bcrypt.hash(password, 10)
    users = [{ email, name: 'Администратор', password_hash, role: 'admin' }]
    jsonStore.write('users.json', users)
    console.log(`👤 Создан аккаунт администратора: ${email}`)
  }
}

// ---------- helpers ----------
function normalizeLead(l: any) {
  return {
    ...l.data,
    revision: Number(l.revision || 0),
    id: l.id,
    status: l.status ?? l.data?.status,
    lead_tier: l.lead_tier ?? l.data?.lead_tier,
    lead_score: l.lead_score ?? l.data?.lead_score,
  }
}

async function insertLead(lead: any, updateOnConflict = true) {
  const conflictClause = updateOnConflict
    ? 'DO UPDATE SET domain=$2, status=$3, lead_tier=$4, lead_score=$5, search_task_id=$6, sector_id=$7, assigned_manager_id=$8, data=$9'
    : 'DO NOTHING'
  await exec!(
    `INSERT INTO leads (id, domain, status, lead_tier, lead_score, search_task_id, sector_id, assigned_manager_id, data)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
     ON CONFLICT (id) ${conflictClause}`,
    [lead.id, lead.domain || null, lead.status || 'new', lead.lead_tier || null,
     lead.lead_score || 0, lead.search_task_id || null, lead.sector_id || null,
     lead.assigned_manager_id || null, JSON.stringify(lead)]
  )
}

async function insertTask(task: any, updateOnConflict = true) {
  const conflictClause = updateOnConflict ? 'DO UPDATE SET status=$2, data=$3' : 'DO NOTHING'
  await exec!(
    `INSERT INTO search_tasks (id, status, data) VALUES ($1,$2,$3)
     ON CONFLICT (id) ${conflictClause}`,
    [task.id, task.status || 'draft', JSON.stringify(task)]
  )
}

// ---------- public API ----------
export const db = {
  async ping(): Promise<boolean> {
    if (mode === 'json') return !((process.env.NODE_ENV === 'production') || process.env.RAILWAY_ENVIRONMENT || process.env.RAILWAY_ENVIRONMENT_NAME)
    try {
      await exec!('SELECT 1')
      return true
    } catch {
      return false
    }
  },
  leads: {
    async list(): Promise<any[]> {
      if (mode === 'json') return jsonStore.read('leads_db.json', [])
      const rows = await exec!('SELECT * FROM leads ORDER BY created_at ASC')
      return rows.map(normalizeLead)
    },
    async get(id: string): Promise<any | null> {
      if (mode === 'json') return jsonStore.read('leads_db.json', []).find((l: any) => l.id === id) || null
      const rows = await exec!('SELECT * FROM leads WHERE id = $1', [id])
      return rows[0] ? normalizeLead(rows[0]) : null
    },
    async create(lead: any): Promise<void> {
      if (mode === 'json') {
        const all = jsonStore.read('leads_db.json', [])
        all.push(lead)
        jsonStore.write('leads_db.json', all)
        return
      }
      await insertLead(lead)
    },
    async update(id: string, patch: any, expectedRevision?: number): Promise<any | null> {
      if (mode === 'json') {
        const all = jsonStore.read('leads_db.json', [])
        const idx = all.findIndex((lead: any) => lead.id === id)
        if (idx < 0) return null
        const revision = Number(all[idx].revision || 0)
        if (expectedRevision !== undefined && expectedRevision !== revision) return null
        all[idx] = { ...all[idx], ...patch, revision: revision + 1 }
        jsonStore.write('leads_db.json', all)
        return all[idx]
      }
      const changes = Object.fromEntries(Object.entries(patch).map(([k,v]) => [k,v ?? null]))
      const columns = ['domain','status','lead_tier','lead_score','search_task_id','sector_id','assigned_manager_id']
      const params: any[] = [id, JSON.stringify(changes), expectedRevision ?? null]
      const assignments = ['data = data || $2::jsonb', 'revision = revision + 1']
      for (const column of columns) {
        if (!Object.hasOwnProperty.call(changes, column)) continue
        params.push(changes[column])
        assignments.push(column + ' = $' + params.length)
      }
      const rows = await exec!(`UPDATE leads SET ${assignments.join(', ')}
        WHERE id=$1 AND ($3::bigint IS NULL OR revision=$3) RETURNING *`, params)
      return rows.length ? normalizeLead(rows[0]) : null
    },
    async remove(id: string): Promise<boolean> {
      if (mode === 'json') {
        const all = jsonStore.read('leads_db.json', [])
        const next = all.filter((l: any) => l.id !== id)
        if (next.length === all.length) return false
        jsonStore.write('leads_db.json', next)
        return true
      }
      const r = await exec!('DELETE FROM leads WHERE id = $1', [id])
      return (r as any).rowCount !== 0
    },
  },

  tasks: {
    async list(): Promise<any[]> {
      if (mode === 'json') return jsonStore.read('search_tasks.json', [])
      const rows = await exec!('SELECT * FROM search_tasks ORDER BY created_at ASC')
      return rows.map(r => ({ ...r.data, id: r.id, status: r.status }))
    },
    async get(id: string): Promise<any | null> {
      if (mode === 'json') return jsonStore.read('search_tasks.json', []).find((t: any) => t.id === id) || null
      const rows = await exec!('SELECT * FROM search_tasks WHERE id = $1', [id])
      return rows[0] ? { ...rows[0].data, id: rows[0].id, status: rows[0].status } : null
    },
    async create(task: any): Promise<void> {
      if (mode === 'json') {
        const all = jsonStore.read('search_tasks.json', [])
        all.push(task)
        jsonStore.write('search_tasks.json', all)
        return
      }
      await insertTask(task)
    },
    async update(id: string, patch: any): Promise<any | null> {
      if (mode === 'json') {
        const all = jsonStore.read('search_tasks.json', [])
        const idx = all.findIndex((t: any) => t.id === id)
        if (idx === -1) return null
        all[idx] = { ...all[idx], ...patch, id }
        jsonStore.write('search_tasks.json', all)
        return all[idx]
      }
      const cur = await db.tasks.get(id)
      if (!cur) return null
      const next = { ...cur, ...patch, id }
      await insertTask(next)
      return next
    },
    async remove(id: string): Promise<void> {
      if (mode === 'json') {
        jsonStore.write('search_tasks.json', jsonStore.read('search_tasks.json', []).filter((t: any) => t.id !== id))
        return
      }
      await exec!('DELETE FROM search_tasks WHERE id = $1', [id])
    },
  },

  jobs: {
    async create(job: any): Promise<void> {
      if (mode === 'json') {
        const all = jsonStore.read('jobs_db.json', [])
        const index = all.findIndex((item: any) => item.id === job.id)
        if (index >= 0) all[index] = job
        else all.push(job)
        jsonStore.write('jobs_db.json', all)
        return
      }
      await exec!('INSERT INTO jobs (id, status, data) VALUES ($1,$2,$3) ON CONFLICT (id) DO UPDATE SET status=$2, data=$3',
        [job.id, job.status || 'running', JSON.stringify(job)])
    },
    async update(id: string, patch: any): Promise<void> {
      if (mode === 'json') {
        const all = jsonStore.read('jobs_db.json', [])
        const index = all.findIndex((item: any) => item.id === id)
        if (index < 0) return
        all[index] = { ...all[index], ...patch, id }
        jsonStore.write('jobs_db.json', all)
        return
      }
      const rows = await exec!('SELECT data FROM jobs WHERE id = $1', [id])
      if (!rows[0]) return
      const next = { ...rows[0].data, ...patch, id }
      await exec!('UPDATE jobs SET status = $2, data = $3 WHERE id = $1', [id, next.status || 'running', JSON.stringify(next)])
    },
    async get(id: string): Promise<any | null> {
      if (mode === 'json') return jsonStore.read('jobs_db.json', []).find((job: any) => job.id === id) || null
      const rows = await exec!('SELECT * FROM jobs WHERE id = $1', [id])
      return rows[0] ? { ...rows[0].data, id: rows[0].id } : null
    },
    async hasRunning(): Promise<boolean> {
      if (mode === 'json') return jsonStore.read('jobs_db.json', []).some((job: any) => job.status === 'running')
      const rows = await exec!('SELECT COUNT(*)::int AS n FROM jobs WHERE status = \'running\'')
      return rows[0].n > 0
    },
    async getActive(): Promise<any | null> {
      if (mode === 'json') {
        if (!jsonPipelineLock) return null
        return await db.jobs.get(jsonPipelineLock) || { id: jsonPipelineLock, status: 'running' }
      }
      const rows = await exec!('SELECT owner_job_id FROM pipeline_locks WHERE lock_key = $1 AND expires_at > NOW()', ['pipeline'])
      if (!rows[0]) return null
      return await db.jobs.get(rows[0].owner_job_id) || { id: rows[0].owner_job_id, status: 'running' }
    },
    async acquirePipelineLock(jobId: string): Promise<boolean> {
      if (mode === 'json') {
        if (jsonPipelineLock && jsonPipelineLock !== jobId) return false
        jsonPipelineLock = jobId
        return true
      }
      const expiresAt = new Date(Date.now() + PIPELINE_LOCK_TTL_MS)
      const rows = await exec!(
        `INSERT INTO pipeline_locks (lock_key, owner_job_id, expires_at)
         VALUES ('pipeline', $1, $2)
         ON CONFLICT (lock_key) DO UPDATE
           SET owner_job_id = EXCLUDED.owner_job_id, expires_at = EXCLUDED.expires_at
         WHERE pipeline_locks.expires_at < NOW()
         RETURNING owner_job_id`,
        [jobId, expiresAt]
      )
      return rows[0]?.owner_job_id === jobId
    },
    async renewPipelineLock(jobId: string): Promise<boolean> {
      if (mode === 'json') return jsonPipelineLock === jobId
      const expiresAt = new Date(Date.now() + PIPELINE_LOCK_TTL_MS)
      const rows = await exec!(
        'UPDATE pipeline_locks SET expires_at = $2 WHERE lock_key = $1 AND owner_job_id = $3 RETURNING owner_job_id',
        ['pipeline', expiresAt, jobId]
      )
      return rows.length > 0
    },
    async releasePipelineLock(jobId: string): Promise<void> {
      if (mode === 'json') {
        if (jsonPipelineLock === jobId) jsonPipelineLock = null
        return
      }
      await exec!('DELETE FROM pipeline_locks WHERE lock_key = $1 AND owner_job_id = $2', ['pipeline', jobId])
    },
    async markStaleRunningAsError(exceptJobId?: string): Promise<number> {
      let rows: any[]
      if (mode === 'json') {
        const all = jsonStore.read('jobs_db.json', [])
        rows = all.filter((job: any) => job.status === 'running' && job.kind !== 'recheck' && job.id !== exceptJobId && job.id !== jsonPipelineLock)
        for (const row of rows) {
          const next = { ...row, status: 'error', error: 'Прервано остановкой или перезапуском сервера' }
          const index = all.findIndex((job: any) => job.id === row.id)
          if (index >= 0) all[index] = next
          if (row.search_task_id) {
            await db.tasks.update(row.search_task_id, {
              status: 'error',
              last_error: 'Поиск прерван остановкой или перезапуском сервера'
            })
          }
        }
        if (rows.length) jsonStore.write('jobs_db.json', all)
        return rows.length
      }
      rows = await exec!(
        `SELECT j.id, j.data
         FROM jobs j
         WHERE j.status = 'running'
           AND COALESCE(j.data->>'kind', '') <> 'recheck'
           AND ($1::text IS NULL OR j.id <> $1)
           AND NOT EXISTS (
             SELECT 1 FROM pipeline_locks l
             WHERE l.lock_key = 'pipeline'
               AND l.owner_job_id = j.id
               AND l.expires_at > NOW()
           )`,
        [exceptJobId || null]
      )
      for (const row of rows) {
        const data = { ...row.data, status: 'error', error: 'Прервано остановкой или перезапуском сервера' }
        await exec!('UPDATE jobs SET status = \'error\', data = $2 WHERE id = $1', [row.id, JSON.stringify(data)])
        if (data.search_task_id) {
          await db.tasks.update(data.search_task_id, {
            status: 'error',
            last_error: 'Поиск прерван остановкой или перезапуском сервера'
          })
        }
      }
      return rows.length
    },
    async reserveRecheck(jobId: string, leadId: string, capacity: number) {
      if (!pgPool) return async () => {}
      // Session locks expire automatically when a worker disconnects.
      const client = await pgPool.connect()
      const lock = async (group: number, key: string) =>
        (await client.query('SELECT pg_try_advisory_lock($1::int,hashtext($2)) AS ok', [group,key])).rows[0].ok
      // Destroy this dedicated connection to release exactly its locks.
      const release = async () => { client.release(true) }
      try {
        if (await lock(101,leadId) && await lock(102,jobId)) {
          for (let slot=0; slot<capacity; slot++) {
            if (await lock(103,String(slot))) return release
          }
        }
        await release()
        return null
      } catch (error) { await release(); throw error }
    },
    async markOrphanedRechecksAsError(): Promise<number> {
      if (mode === 'json') {
        const all = jsonStore.read('jobs_db.json', [])
        let count = 0
        for (const job of all) {
          if (job.status === 'running' && job.kind === 'recheck') {
            job.status = 'error'
            job.error = 'Перепроверка прервана перезапуском сервера; запустите её снова'
            count++
          }
        }
        if (count) jsonStore.write('jobs_db.json', all)
        return count
      }
      const rows = await exec!(`UPDATE jobs SET status='error',
        data=data || $1::jsonb WHERE status='running' AND data->>'kind'='recheck'
        AND pg_try_advisory_xact_lock(102,hashtext(id)) RETURNING id`,
        [JSON.stringify({status:'error',error:'Перепроверка прервана перезапуском сервера'})])
      return rows.length
    },
  },

  managers: {
    async list(): Promise<any[]> {
      if (mode === 'json') return jsonStore.read('managers.json', [])
      const rows = await exec!('SELECT * FROM managers')
      return rows.map(r => r.data)
    },
  },

  sectors: {
    async list(): Promise<any[]> {
      if (mode === 'json') return jsonStore.read('sectors.json', [])
      const rows = await exec!('SELECT * FROM sectors')
      return rows.map(r => r.data)
    },
    async get(id: string): Promise<any | null> {
      if (mode === 'json') return jsonStore.read('sectors.json', []).find((sector: any) => sector.id === id) || null
      const rows = await exec!('SELECT data FROM sectors WHERE id = $1', [id])
      return rows[0]?.data ?? null
    },
    async create(sector: any): Promise<void> {
      if (mode === 'json') {
        const all = jsonStore.read('sectors.json', [])
        all.push(sector)
        jsonStore.write('sectors.json', all)
        return
      }
      await exec!('INSERT INTO sectors (id, data) VALUES ($1,$2) ON CONFLICT (id) DO NOTHING', [sector.id, JSON.stringify(sector)])
    },
    async update(id: string, patch: any): Promise<any | null> {
      const current = await db.sectors.get(id)
      if (!current) return null
      const updated = { ...current, ...patch, id }
      if (mode === 'json') {
        const all = jsonStore.read('sectors.json', [])
        const index = all.findIndex((sector: any) => sector.id === id)
        if (index < 0) return null
        all[index] = updated
        jsonStore.write('sectors.json', all)
        return updated
      }
      await exec!('UPDATE sectors SET data = $2 WHERE id = $1', [id, JSON.stringify(updated)])
      return updated
    },
    async remove(id: string): Promise<boolean> {
      if (mode === 'json') {
        const all = jsonStore.read('sectors.json', [])
        const next = all.filter((sector: any) => sector.id !== id)
        if (next.length === all.length) return false
        jsonStore.write('sectors.json', next)
        return true
      }
      const rows = await exec!('DELETE FROM sectors WHERE id = $1 RETURNING id', [id])
      return rows.length > 0
    },
  },

  registry: {
    async upsert(record: PreparedRegistryRecord): Promise<'created' | 'updated' | 'unchanged'> {
      if (mode === 'json') {
        const organizations = jsonStore.read('organizations.json', [])
        const organization = {
          id: record.organization_id, inn: record.inn || undefined, ogrn: record.ogrn || undefined,
          legal_name: record.company_name, normalized_name: record.normalized_name,
          status: 'unknown', okved: record.okved, ...record.metadata,
        }
        const orgIndex = organizations.findIndex((item: any) => item.id === record.organization_id)
        if (orgIndex >= 0) organizations[orgIndex] = { ...organizations[orgIndex], ...organization }
        else organizations.push(organization)
        jsonStore.write('organizations.json', organizations)

        const locations = jsonStore.read('lead_locations.json', [])
        const location = {
          id: record.location_id, organization_id: record.organization_id,
          city: record.city, address: record.address,
          coordinates: record.latitude === undefined ? undefined : { lat: record.latitude, lng: record.longitude },
          verification_status: record.address ? 'verified' : 'unknown',
          phone: record.phone, domain: record.domain,
        }
        const locationIndex = locations.findIndex((item: any) => item.id === record.location_id)
        if (locationIndex >= 0) locations[locationIndex] = { ...locations[locationIndex], ...location }
        else locations.push(location)
        jsonStore.write('lead_locations.json', locations)

        const sources = jsonStore.read('source_records.json', [])
        const sourceIndex = sources.findIndex((item: any) => item.provider === record.provider && item.external_id === record.external_id)
        const previousHash = sourceIndex >= 0 ? sources[sourceIndex].content_hash : ''
        const source = {
          id: record.source_record_id, provider: record.provider, external_id: record.external_id,
          organization_id: record.organization_id, location_id: record.location_id,
          content_hash: record.content_hash, source_url: record.source_url, metadata: record.metadata,
          source_updated_at: record.source_updated_at, last_seen_at: new Date().toISOString(),
          first_seen_at: sourceIndex >= 0 ? sources[sourceIndex].first_seen_at : new Date().toISOString(),
        }
        if (sourceIndex >= 0) sources[sourceIndex] = { ...sources[sourceIndex], ...source }
        else sources.push(source)
        jsonStore.write('source_records.json', sources)
        return sourceIndex < 0 ? 'created' : previousHash === record.content_hash ? 'unchanged' : 'updated'
      }

      const previous = await exec!('SELECT content_hash FROM source_records WHERE provider = $1 AND external_id = $2', [record.provider, record.external_id])
      await exec!(
        `INSERT INTO organizations (id, inn, ogrn, legal_name, normalized_name, status, data)
         VALUES ($1,$2,$3,$4,$5,'unknown',$6)
         ON CONFLICT (id) DO UPDATE SET inn=$2, ogrn=$3, legal_name=$4, normalized_name=$5, updated_at=NOW(), data=$6`,
        [record.organization_id, record.inn || null, record.ogrn || null, record.company_name, record.normalized_name, JSON.stringify({ okved: record.okved, ...record.metadata })]
      )
      await exec!('DELETE FROM organization_okved WHERE organization_id = $1 AND provider = $2', [record.organization_id, record.provider])
      const okvedDetails = Array.isArray(record.metadata.okved_details) ? record.metadata.okved_details : []
      for (const code of record.okved) {
        const detail: any = okvedDetails.find((item: any) => item?.code === code) || {}
        await exec!(
          `INSERT INTO organization_okved (organization_id, provider, code, is_primary, name)
           VALUES ($1,$2,$3,$4,$5) ON CONFLICT (organization_id, provider, code) DO UPDATE SET is_primary=$4, name=$5`,
          [record.organization_id, record.provider, code, detail.primary === true, String(detail.name || '').slice(0, 1000) || null]
        )
      }
      await exec!(
        `INSERT INTO lead_locations (id, organization_id, city, address, latitude, longitude, verification_status, data)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
         ON CONFLICT (id) DO UPDATE SET city=$3, address=$4, latitude=$5, longitude=$6, verification_status=$7, updated_at=NOW(), data=$8`,
        [record.location_id, record.organization_id, record.city || null, record.address || null,
          record.latitude ?? null, record.longitude ?? null, record.address ? 'verified' : 'unknown',
          JSON.stringify({ phone: record.phone, domain: record.domain })]
      )
      await exec!(
        `INSERT INTO source_records (id, provider, external_id, organization_id, location_id, content_hash, source_updated_at, data)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
         ON CONFLICT (provider, external_id) DO UPDATE SET organization_id=$4, location_id=$5, content_hash=$6,
           source_updated_at=$7, last_seen_at=NOW(), data=$8`,
        [record.source_record_id, record.provider, record.external_id, record.organization_id, record.location_id,
          record.content_hash, record.source_updated_at || null, JSON.stringify({ source_url: record.source_url, metadata: record.metadata })]
      )
      if (!previous[0]) return 'created'
      return previous[0].content_hash === record.content_hash ? 'unchanged' : 'updated'
    },
    async searchCandidates(city: string, okved: string[], limit = 20): Promise<any[]> {
      const cityValue = String(city || '').trim().toLowerCase()
      const codes = [...new Set(okved.map(code => String(code).trim()).filter(Boolean))]
      const safeLimit = Math.max(1, Math.min(100, Math.floor(limit)))
      const matchesCode = (candidate: string) => codes.length === 0 || codes.some(code => candidate === code || candidate.startsWith(`${code}.`))
      if (mode === 'json') {
        const organizations = jsonStore.read('organizations.json', [])
        const locations = jsonStore.read('lead_locations.json', [])
        const sources = jsonStore.read('source_records.json', [])
        const result: any[] = []
        for (const location of locations) {
          if (cityValue && !String(location.city || '').toLowerCase().includes(cityValue)) continue
          const organization = organizations.find((item: any) => item.id === location.organization_id)
          if (!organization || !(organization.okved || []).some(matchesCode)) continue
          const source = sources.find((item: any) => item.organization_id === organization.id && item.location_id === location.id)
          result.push({ organization, location, source })
          if (result.length >= safeLimit) break
        }
        return result
      }
      const params: any[] = [cityValue]
      const okvedJoin = codes.length ? 'JOIN organization_okved k ON k.organization_id = o.id' : ''
      const okvedWhere = codes.length
        ? `AND (${codes.map(code => {
            params.push(code)
            return `(k.code = $${params.length} OR k.code LIKE $${params.length} || '.%')`
          }).join(' OR ')})`
        : ''
      params.push(Math.max(safeLimit, safeLimit * Math.max(1, codes.length)))
      const rows = await exec!(
        `SELECT o.id AS organization_id, o.inn, o.ogrn, o.legal_name, o.data AS organization_data,
                l.id AS location_id, l.city, l.address, l.latitude, l.longitude, l.data AS location_data,
                s.provider, s.external_id, s.data AS source_data
         FROM organizations o
         JOIN lead_locations l ON l.organization_id = o.id
         JOIN source_records s ON s.organization_id = o.id AND s.location_id = l.id
         ${okvedJoin}
         WHERE ($1 = '' OR LOWER(COALESCE(l.city,'')) LIKE '%' || $1 || '%')
           ${okvedWhere}
         ORDER BY o.legal_name ASC
         LIMIT $${params.length}`,
        params
      )
      const seen = new Set<string>()
      return rows.filter(row => {
        const key = `${row.organization_id}|${row.location_id}`
        if (seen.has(key)) return false
        seen.add(key)
        return true
      }).slice(0, safeLimit).map(row => ({
        organization: { id: row.organization_id, inn: row.inn, ogrn: row.ogrn, legal_name: row.legal_name, ...row.organization_data },
        location: { id: row.location_id, city: row.city, address: row.address, coordinates: row.latitude === null ? undefined : { lat: Number(row.latitude), lng: Number(row.longitude) }, ...row.location_data },
        source: { provider: row.provider, external_id: row.external_id, ...row.source_data },
      }))
    },
    async saveRun(run: any): Promise<void> {
      if (mode === 'json') {
        const runs = jsonStore.read('registry_import_runs.json', [])
        const index = runs.findIndex((item: any) => item.id === run.id)
        if (index >= 0) runs[index] = { ...runs[index], ...run }
        else runs.push(run)
        jsonStore.write('registry_import_runs.json', runs.slice(-200))
        return
      }
      await exec!(
        `INSERT INTO registry_import_runs (id, provider, status, started_at, finished_at, data)
         VALUES ($1,$2,$3,$4,$5,$6)
         ON CONFLICT (id) DO UPDATE SET status=$3, finished_at=$5, data=$6`,
        [run.id, run.provider, run.status, run.started_at || new Date(), run.finished_at || null, JSON.stringify(run)]
      )
    },
    async listRuns(limit = 20): Promise<any[]> {
      const safeLimit = Math.max(1, Math.min(100, Math.floor(limit)))
      if (mode === 'json') return jsonStore.read('registry_import_runs.json', []).slice(-safeLimit).reverse()
      const rows = await exec!('SELECT data FROM registry_import_runs ORDER BY started_at DESC LIMIT $1', [safeLimit])
      return rows.map(row => row.data)
    },
  },

  settings: {
    async get(key: string): Promise<any> {
      if (mode === 'json') return jsonStore.read(`${key}.json`, null)
      const rows = await exec!('SELECT data FROM settings WHERE key = $1', [key])
      return rows[0]?.data ?? null
    },
    async set(key: string, value: any): Promise<void> {
      if (mode === 'json') {
        jsonStore.write(`${key}.json`, value)
        return
      }
      await exec!('INSERT INTO settings (key, data) VALUES ($1,$2) ON CONFLICT (key) DO UPDATE SET data=$2', [key, JSON.stringify(value)])
    },
  },

  users: {
    async findByEmail(email: string): Promise<any | null> {
      if (mode === 'json') return jsonStore.read('users.json', []).find((u: any) => u.email === email) || null
      const rows = await exec!('SELECT * FROM users WHERE email = $1', [email])
      return rows[0] || null
    },
    async create(user: any): Promise<void> {
      if (mode === 'json') {
        const all = jsonStore.read('users.json', [])
        all.push(user)
        jsonStore.write('users.json', all)
        return
      }
      await exec!('INSERT INTO users (email, name, password_hash, role) VALUES ($1,$2,$3,$4) ON CONFLICT (email) DO NOTHING',
        [user.email, user.name || '', user.password_hash, user.role || 'manager'])
    },
    async list(): Promise<any[]> {
      if (mode === 'json') return jsonStore.read('users.json', []).map(({ password_hash, ...u }: any) => u)
      const rows = await exec!('SELECT email, name, role, created_at FROM users')
      return rows
    },
  },

  kp: {
    async put(filename: string, leadId: string | null, content: string): Promise<void> {
      if (mode === 'json') {
        const dir = path.join(rootDir, 'kp_final')
        if (!fs.existsSync(dir)) fs.mkdirSync(dir)
        fs.writeFileSync(path.join(dir, filename), content, 'utf-8')
        return
      }
      await exec!('INSERT INTO kp_files (filename, lead_id, content) VALUES ($1,$2,$3) ON CONFLICT (filename) DO UPDATE SET content=$3, lead_id=$2',
        [filename, leadId, content])
    },
    async get(filename: string): Promise<string | null> {
      if (mode === 'json') {
        const p = path.join(rootDir, 'kp_final', filename)
        return fs.existsSync(p) ? fs.readFileSync(p, 'utf-8') : null
      }
      const rows = await exec!('SELECT content FROM kp_files WHERE filename = $1', [filename])
      return rows[0]?.content ?? null
    },
    async removeIfUnused(filename: string, leadId: string): Promise<void> {
      if (mode === 'json') {
        const p = path.join(rootDir, 'kp_final', filename)
        const leads = jsonStore.read('leads_db.json', [])
        const used = leads.some((l: any) => l.pdf_file === filename && l.id !== leadId)
        if (!used && fs.existsSync(p)) { try { fs.unlinkSync(p) } catch { /* ignore */ } }
        return
      }
      const rows = await exec!('SELECT COUNT(*)::int AS n FROM leads WHERE data->>\'pdf_file\' = $1 AND id <> $2', [filename, leadId])
      if (rows[0].n === 0) await exec!('DELETE FROM kp_files WHERE filename = $1', [filename])
    },
  },
}
