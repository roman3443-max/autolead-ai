import type { Lead } from './types'

export type LeadReadiness = 'ready' | 'review' | 'blocked'
export interface LeadQuality {
  readiness: LeadReadiness
  label: string
  issues: string[]
  strengths: string[]
}

function validWebSource(value?: string): boolean {
  if (!value) return false
  try {
    const url = new URL(value)
    return ['http:', 'https:'].includes(url.protocol) && Boolean(url.hostname.includes('.'))
  } catch { return false }
}

export function assessLeadQuality(lead: Lead): LeadQuality {
  const issues: string[] = []
  const strengths: string[] = []
  if (['blacklisted', 'not_target'].includes(lead.status)) {
    return { readiness: 'blocked', label: 'Контакт запрещён', issues: ['Компания исключена из контактов'], strengths }
  }
  const hasPhone = Boolean(lead.phone?.trim())
  const hasEmail = (lead.lpr_emails || []).some(email => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
  if (!hasPhone && !hasEmail) issues.push('Нет подтверждённого канала связи')
  else strengths.push(hasPhone ? 'Есть телефон' : 'Есть email')
  if (!lead.city?.trim()) issues.push('Не указан город')
  if (!lead.address?.trim()) issues.push('Не указан адрес точки')
  else strengths.push('Есть адрес')
  if (lead.requested_city && lead.city && lead.requested_city.toLocaleLowerCase('ru-RU').replace(/ё/g, 'е') !== lead.city.toLocaleLowerCase('ru-RU').replace(/ё/g, 'е')) issues.push('Город не совпадает с запросом')
  if (!validWebSource(lead.source_url)) issues.push('Нет проверяемой ссылки на источник')
  else strengths.push('Есть ссылка на источник')
  if (lead.qualification_status !== 'qualified') issues.push('Квалификация компании не подтверждена')
  else strengths.push('Квалификация подтверждена')
  if (lead.identity_review_status === 'possible_duplicate') issues.push('Возможный дубль: нужна проверка')
  if (lead.llm_status === 'unavailable') issues.push('AI-проверка недоступна')
  if (lead.score_breakdown?.factors?.length) strengths.push('Скоринг объяснён факторами')
  else issues.push('Нет расшифровки скоринга')
  const readiness: LeadReadiness = issues.length ? 'review' : 'ready'
  return { readiness, label: readiness === 'ready' ? 'Готов к контакту' : 'Требует проверки', issues, strengths }
}
