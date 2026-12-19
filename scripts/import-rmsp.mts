import path from 'node:path'
import { initDb, closeDb, db } from '../src/db/index.ts'
import { prepareRegistryRecord } from '../src/lib/registryImport.ts'
import { DEFAULT_AUTOMOTIVE_OKVED, parseRmspZip } from '../src/lib/rmspAdapter.ts'

function argument(name: string): string {
  const index = process.argv.indexOf(name)
  return index >= 0 ? String(process.argv[index + 1] || '') : ''
}

const file = argument('--file')
if (!file) throw new Error('Укажите путь к ZIP: --file <data-....zip>')
const dryRun = process.argv.includes('--dry-run')
const limit = Number.parseInt(argument('--limit') || '0', 10) || undefined
const okved = (argument('--okved') || DEFAULT_AUTOMOTIVE_OKVED.join(',')).split(',').map(value => value.trim()).filter(Boolean)
const sourceUrl = argument('--source-url') || 'https://www.nalog.gov.ru/opendata/7707329152-rsmp/'
const run = {
  id: `registry_rmsp_${Date.now()}`,
  provider: 'rmsp_fns', status: 'running', dry_run: dryRun, started_at: new Date().toISOString(),
  files: 0, documents: 0, matched: 0, created: 0, updated: 0, unchanged: 0, invalid: 0,
}

await initDb()
try {
  const pending: any[] = []
  const flush = async () => {
    const batch = pending.splice(0, pending.length)
    if (dryRun) return
    const outcomes = await Promise.all(batch.map(async raw => {
      try { return await db.registry.upsert(prepareRegistryRecord('rmsp_fns', raw)) }
      catch { run.invalid++; return null }
    }))
    for (const outcome of outcomes) if (outcome) run[outcome]++
  }
  const parsed = await parseRmspZip(path.resolve(file), async record => {
    pending.push(record)
    if (pending.length >= 50) await flush()
  }, { sourceUrl, targetOkved: okved, maxDocuments: limit })
  await flush()
  Object.assign(run, parsed, { matched: parsed.matched, status: 'done', finished_at: new Date().toISOString() })
  await db.registry.saveRun(run)
  console.log(JSON.stringify(run, null, 2))
} catch (error) {
  Object.assign(run, { status: 'error', finished_at: new Date().toISOString(), error: String(error) })
  await db.registry.saveRun(run).catch(() => {})
  throw error
} finally {
  await closeDb()
}

