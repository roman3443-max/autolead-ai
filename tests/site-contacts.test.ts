import test from 'node:test'
import assert from 'node:assert/strict'
import { extractSiteContacts } from '../src/lib/siteContacts.ts'

test('extracts Kazan AutoImperiya phone numbers, VK and email from contact page', () => {
  const found = extractSiteContacts([{url:'https://kazan-servis.ru/contacts',content: `
    АвтоИмперия (843) 216-55-56
    Сотовый +7 (962) 556-55-56
    Вконтакте: vk.com/avtoservice_kazan
    info@kazan-servis.ru
  `}])
  assert.deepEqual(found.phones, ['+78432165556', '+79625565556'])
  assert.deepEqual(found.emails, ['info@kazan-servis.ru'])
  assert.equal(found.social_sources[0].url, 'https://vk.com/avtoservice_kazan')
  assert.match(found.social_sources[0].snippet || '', /kazan-servis.ru/)
})

test('extracts both AutoImpulse Yekaterinburg phones from header text', () => {
  const found = extractSiteContacts([{url:'https://example.ru/',content:'АвтоИмпульс +7 (343) 372-22-62 8 (922) 209-22-62'}])
  assert.deepEqual(found.phones, ['+73433722262', '+79222092262'])
})
