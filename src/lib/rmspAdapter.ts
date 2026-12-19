import fs from 'node:fs'
import type { Readable } from 'node:stream'
import { SaxesParser, type SaxesTagPlain } from 'saxes'
import yauzl from 'yauzl'
import type { RegistryInputRecord } from './registryImport.ts'

export const DEFAULT_AUTOMOTIVE_OKVED = ['45.20', '45.31', '45.32', '49.41']

type Attrs = Record<string, string>

function attributes(tag: SaxesTagPlain): Attrs {
  return Object.fromEntries(Object.entries(tag.attributes).map(([key, value]) => [key, String(value)]))
}

function parseFtsDate(value = ''): string | undefined {
  const match = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(value)
  if (!match) return undefined
  return `${match[3]}-${match[2]}-${match[1]}T00:00:00.000Z`
}

function matchesOkved(code: string, targets: string[]): boolean {
  return targets.some(target => code === target || code.startsWith(`${target}.`))
}

interface DocumentState {
  document: Attrs
  company?: Attrs
  entrepreneur?: Attrs
  fio?: Attrs
  regionCode?: string
  addressParts: { tag: string; type: string; name: string }[]
  okved: { code: string; name: string; primary: boolean }[]
}

export interface RmspParseOptions {
  sourceUrl?: string
  targetOkved?: string[]
}

export async function parseRmspXmlStream(
  stream: Readable,
  onRecord: (record: RegistryInputRecord) => void,
  options: RmspParseOptions = {},
): Promise<{ documents: number; matched: number }> {
  const targets = options.targetOkved?.length ? options.targetOkved : DEFAULT_AUTOMOTIVE_OKVED
  let current: DocumentState | null = null
  let documents = 0
  let matched = 0
  const parser = new SaxesParser({ xmlns: false })

  parser.on('opentag', tag => {
    const attrs = attributes(tag)
    if (tag.name === 'Документ') current = { document: attrs, addressParts: [], okved: [] }
    if (!current) return
    if (tag.name === 'ОргВклМСП') current.company = attrs
    else if (tag.name === 'ИПВклМСП') current.entrepreneur = attrs
    else if (tag.name === 'ФИОИП') current.fio = attrs
    else if (tag.name === 'СведМН') current.regionCode = attrs.КодРегион
    else if (['Регион', 'Район', 'Город', 'НаселПункт'].includes(tag.name) && attrs.Наим) {
      current.addressParts.push({ tag: tag.name, type: attrs.Тип || '', name: attrs.Наим })
    } else if (tag.name === 'СвОКВЭДОсн' || tag.name === 'СвОКВЭДДоп') {
      if (attrs.КодОКВЭД) current.okved.push({ code: attrs.КодОКВЭД, name: attrs.НаимОКВЭД || '', primary: tag.name === 'СвОКВЭДОсн' })
    }
  })

  parser.on('closetag', tag => {
    if (tag.name !== 'Документ' || !current) return
    documents++
    const state = current
    current = null
    if (!state.okved.some(item => matchesOkved(item.code, targets))) return
    const inn = state.company?.ИННЮЛ || state.entrepreneur?.ИННФЛ || ''
    if (!inn) return
    const companyName = state.company?.НаимОргСокр || state.company?.НаимОрг || [state.fio?.Фамилия, state.fio?.Имя, state.fio?.Отчество].filter(Boolean).join(' ')
    if (!companyName) return
    const cityPart = [...state.addressParts].reverse().find(part => part.tag === 'Город' || part.tag === 'НаселПункт')
    const regionPart = state.addressParts.find(part => part.tag === 'Регион')
    const address = state.addressParts.map(part => [part.type, part.name].filter(Boolean).join(' ')).join(', ')
    const category = ({ '1': 'micro', '2': 'small', '3': 'medium' } as Record<string, string>)[state.document.КатСубМСП] || 'unknown'
    onRecord({
      external_id: inn,
      company_name: companyName,
      inn,
      ogrn: state.company?.ОГРН || state.entrepreneur?.ОГРНИП || '',
      okved: state.okved.map(item => item.code),
      city: cityPart?.name || regionPart?.name || '',
      address,
      source_url: options.sourceUrl || '',
      source_updated_at: parseFtsDate(state.document.ДатаСост),
      metadata: {
        subject_kind: state.document.ВидСубМСП || '',
        msp_category: category,
        employee_count: state.document.ССЧР ? Number(state.document.ССЧР) : undefined,
        included_at: parseFtsDate(state.document.ДатаВклМСП),
        region_code: state.regionCode || '',
        primary_okved: state.okved.find(item => item.primary)?.code || '',
        okved_details: state.okved,
      },
    })
    matched++
  })

  await new Promise<void>((resolve, reject) => {
    stream.setEncoding('utf8')
    stream.on('data', chunk => {
      try { parser.write(String(chunk)) } catch (error) { reject(error) }
    })
    stream.on('end', () => {
      try { parser.close(); resolve() } catch (error) { reject(error) }
    })
    stream.on('error', reject)
  })
  return { documents, matched }
}

export async function parseRmspZip(
  zipPath: string,
  onRecord: (record: RegistryInputRecord) => void | Promise<void>,
  options: RmspParseOptions & { maxDocuments?: number } = {},
): Promise<{ files: number; documents: number; matched: number }> {
  if (!fs.existsSync(zipPath)) throw new Error(`Файл не найден: ${zipPath}`)
  const zip = await new Promise<yauzl.ZipFile>((resolve, reject) => {
    yauzl.open(zipPath, { lazyEntries: true, autoClose: true }, (error, file) => error || !file ? reject(error || new Error('Не удалось открыть ZIP')) : resolve(file))
  })
  return await new Promise((resolve, reject) => {
    let files = 0, documents = 0, matched = 0, settled = false
    const finish = () => { if (!settled) { settled = true; zip.close(); resolve({ files, documents, matched }) } }
    zip.on('error', reject)
    zip.on('end', finish)
    zip.on('entry', entry => {
      if (!/\.xml$/i.test(entry.fileName)) { zip.readEntry(); return }
      zip.openReadStream(entry, async (error, stream) => {
        if (error || !stream) { reject(error || new Error(`Не удалось прочитать ${entry.fileName}`)); return }
        try {
          const records: RegistryInputRecord[] = []
          const result = await parseRmspXmlStream(stream, record => records.push(record), options)
          for (const record of records) await onRecord(record)
          files++
          documents += result.documents
          matched += result.matched
          if (options.maxDocuments && documents >= options.maxDocuments) finish()
          else zip.readEntry()
        } catch (parseError) { reject(parseError) }
      })
    })
    zip.readEntry()
  })
}

