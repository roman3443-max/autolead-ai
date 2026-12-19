export interface ExtractedSiteContacts {
  phones: string[]
  emails: string[]
  social_sources: { provider: 'VK' | 'Telegram'; url: string; title: string; snippet?: string }[]
}

export function extractSiteContacts(pages: { url: string; content: string }[]): ExtractedSiteContacts {
  const phones = new Set<string>()
  const emails = new Set<string>()
  const social = new Map<string, ExtractedSiteContacts['social_sources'][number]>()
  for (const page of pages) {
    const content = page.content || ''
    const decoded = content.replace(/&nbsp;/gi, ' ').replace(/&#43;|&plus;/gi, '+')
    for (const m of decoded.matchAll(/(?:\+7|8)\s*\(?\d{3}\)?[\s-]*\d{3}[\s-]*\d{2}[\s-]*\d{2}|\(\d{3}\)[\s-]*\d{3}[\s-]*\d{2}[\s-]*\d{2}/g)) {
      const raw = m[0].trim()
      const digits = raw.replace(/\D/g, '')
      if (digits.length !== 10 && digits.length !== 11) continue
      const normalized = digits.length === 10 ? '7' + digits : digits[0] === '8' ? '7' + digits.slice(1) : digits
      if (normalized[0] === '7') phones.add('+' + normalized)
    }
    for (const m of decoded.matchAll(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g)) emails.add(m[0].toLowerCase())
    for (const m of decoded.matchAll(/(?:https?:\/\/)?(?:www\.)?(?:vk\.com|t\.me|telegram\.me)\/[a-zA-Z0-9_.-]+/gi)) {
      const url = 'https://' + m[0].replace(/^https?:\/\//i, '').replace(/^www\./i, '')
      const host = new URL(url).hostname
      const provider = host === 'vk.com' ? 'VK' : 'Telegram'
      social.set(url.toLowerCase(), { provider, url, title: provider, snippet: 'Источник: ' + page.url })
    }
  }
  return { phones: [...phones], emails: [...emails], social_sources: [...social.values()] }
}
