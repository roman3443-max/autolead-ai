import test from 'node:test'
import assert from 'node:assert/strict'
import { Readable } from 'node:stream'
import { parseRmspXmlStream } from './rmspAdapter.ts'
import { prepareRegistryRecord } from './registryImport.ts'
import { registryCandidateToLead } from './registrySearch.ts'

test('streams FTS RSME XML and keeps only target automotive OKVED records', async () => {
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
  <Файл ВерсФорм="4.06" ТипИнф="РЕЕСТРМСП" КолДок="2">
    <Документ ИдДок="a" ДатаСост="10.11.2026" ДатаВклМСП="01.08.2016" ВидСубМСП="1" КатСубМСП="2" ССЧР="16">
      <ОргВклМСП НаимОрг="ООО АВТО ПЛЮС" НаимОргСокр="ООО Авто Плюс" ИННЮЛ="7707083893" ОГРН="1027700132195"/>
      <СведМН КодРегион="77"><Регион Тип="г." Наим="Москва"/><Город Тип="г." Наим="Москва"/></СведМН>
      <СвОКВЭД><СвОКВЭДОсн КодОКВЭД="45.20" НаимОКВЭД="Техническое обслуживание автомобилей" ВерсОКВЭД="2014"/></СвОКВЭД>
    </Документ>
    <Документ ИдДок="b" ДатаСост="10.11.2026" ДатаВклМСП="01.08.2016" ВидСубМСП="1" КатСубМСП="1">
      <ОргВклМСП НаимОрг="ООО КАФЕ" ИННЮЛ="5001007322" ОГРН="1025000504989"/>
      <СведМН КодРегион="50"><Регион Тип="обл." Наим="Московская"/></СведМН>
      <СвОКВЭД><СвОКВЭДОсн КодОКВЭД="56.10" НаимОКВЭД="Рестораны" ВерсОКВЭД="2014"/></СвОКВЭД>
    </Документ>
  </Файл>`
  const records: any[] = []
  const result = await parseRmspXmlStream(Readable.from([xml]), record => records.push(record), { sourceUrl: 'https://nalog.gov.ru/opendata/7707329152-rsmp/' })
  assert.deepEqual(result, { documents: 2, matched: 1 })
  assert.equal(records[0].external_id, '7707083893')
  assert.equal(records[0].city, 'Москва')
  assert.deepEqual(records[0].okved, ['45.20'])
  assert.equal(records[0].metadata.msp_category, 'small')
  assert.equal(records[0].metadata.employee_count, 16)
})

test('converts an official-format FNS record into a searchable lead card', async () => {
  const xml = `<Файл ВерсФорм="4.06" ТипИнф="РЕЕСТРМСП" КолДок="1">
    <Документ ИдДок="c" ДатаСост="10.11.2026" ВидСубМСП="1" КатСубМСП="1" ССЧР="5">
      <ОргВклМСП НаимОргСокр="ООО Авто Карта" ИННЮЛ="7707083893" ОГРН="1027700132195"/>
      <СведМН КодРегион="66"><Регион Тип="обл." Наим="Свердловская"/><Город Тип="г." Наим="Екатеринбург"/></СведМН>
      <СвОКВЭД><СвОКВЭДОсн КодОКВЭД="45.20.1" НаимОКВЭД="Техническое обслуживание легковых автомобилей"/></СвОКВЭД>
    </Документ>
  </Файл>`
  const parsed: any[] = []
  await parseRmspXmlStream(Readable.from([xml]), record => parsed.push(record))
  const prepared = prepareRegistryRecord('rmsp_fns', parsed[0])
  const lead = registryCandidateToLead({
    organization: {
      id: prepared.organization_id, legal_name: prepared.company_name, inn: prepared.inn,
      ogrn: prepared.ogrn, ...prepared.metadata,
    },
    location: { id: prepared.location_id, city: prepared.city, address: prepared.address },
    source: { provider: prepared.provider, source_url: prepared.source_url },
  }, 'Екатеринбург', 'автосервис')

  assert.equal(lead.company_name, 'ООО Авто Карта')
  assert.equal(lead.city, 'Екатеринбург')
  assert.equal(lead.inn, '7707083893')
  assert.equal(lead.source_name, 'Реестр МСП ФНС')
  assert.equal(lead.qualification_status, 'needs_review')
})

