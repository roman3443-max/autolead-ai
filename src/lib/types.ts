export interface Lpr { name: string; position: string; evidence?: string }
export interface SocialSource { provider: 'VK' | 'Telegram'; url: string; title: string; snippet?: string }

export interface Organization {
  id: string
  inn?: string
  ogrn?: string
  legal_name: string
  normalized_name: string
  status?: 'active' | 'inactive' | 'unknown'
  okved?: string[]
}

export interface LeadLocation {
  id: string
  organization_id?: string
  lead_id?: string
  name?: string
  city: string
  address: string
  coordinates?: { lat: number; lng: number }
  coordinate_source?: string
  verification_status?: 'verified' | 'approximate' | 'conflict' | 'unknown'
}

export interface EvidenceRecord {
  id: string
  lead_id?: string
  organization_id?: string
  location_id?: string
  provider: string
  source_url?: string
  external_id?: string
  fact_type: string
  quote?: string
  confidence?: number
  retrieved_at: string
}

export interface ScoreFactor {
  key: string
  label: string
  points: number
  detail: string
}

export interface ProposalItem {
  sku?: string
  brand: string
  name: string
  car?: string
  price: number
  stock?: number
  quantity?: number
}

export interface Lead {
  id: string
  company_name: string
  inn?: string
  ogrn?: string
  domain: string
  city: string
  address?: string
  industry?: string
  source_provider?: 'Tavily' | 'Firecrawl' | 'FNS_RMSP' | 'OSM'
  source_url?: string
  source_title?: string
  source_snippet?: string
  social_sources?: SocialSource[]
  requested_city?: string
  qualification_status?: 'qualified' | 'needs_review' | 'not_qualified'
  brand_evidence?: { brand: string; quote: string }[]
  llm_detail?: string
  llm_status?: 'ok' | 'unavailable' | 'disabled'
  industry_evidence?: string
  city_evidence?: string
  address_evidence?: string
  customer_role?: 'buyer' | 'supplier' | 'competitor' | 'other' | 'unknown'
  customer_role_evidence?: string
  phone?: string
  contact_phones?: string[]
  source_type?: 'import' | 'search' | 'registry'
  source_name?: string
  ai_status?: 'success' | 'fallback' | 'disabled'
  ai_provider?: 'openai' | 'gemini' | 'openrouter' | 'none'
  coordinates?: { lat: number; lng: number }
  coordinate_source?: 'nominatim' | 'import' | 'osm'
  lpr: Lpr[]
  lpr_emails: string[]
  email_source?: 'website' | 'import' | 'manual' | 'none'
  brands: string[]
  matched_brands?: string[]
  lead_score: number
  lead_tier: 'A' | 'B' | 'C'
  score_breakdown?: { total: number; factors: ScoreFactor[] }
  matched_skus?: ProposalItem[]
  proposal_items?: ProposalItem[]
  proposal_total?: number
  proposal_created_at?: string
  business_size?: 'small' | 'medium' | 'large' | 'unknown'
  wholesale?: boolean
  reason?: string
  status: string
  pdf_file?: string | null
  comments?: string[]
  activities?: { id: string; created_at: string; note: string; outcome?: string; next_contact_at?: string | null }[]
  next_contact_at?: string | null
  status_history?: { status: string; date: string }[]
  sector_id?: string
  assigned_manager_id?: string
  search_task_id?: string
  search_task_name?: string
  organization_id?: string
  location_id?: string
  identity_review_status?: 'possible_duplicate' | 'resolved_distinct' | 'merged'
  possible_duplicate_of?: string
  identity_match_reasons?: string[]
}

export interface SearchTask {
  id: string
  name: string
  city: string
  industry: string
  limit: number
  scoring?: { weights: Record<string, number> } | null
  use_ai?: boolean
  use_geocode?: boolean
  sources?: ('web' | 'registry' | 'osm')[]
  status: 'draft' | 'running' | 'done' | 'error'
  last_run?: string | null
  leads_found?: number
  leads_added?: number
  last_error?: string
  created_at?: string
}

export interface PipelineJob {
  id: string
  status: string
  stage: string
  processed: number
  total: number
  added: number
  totalFound: number
  message: string
  error?: string
}

export interface Toast {
  id: number
  text: string
  type: 'success' | 'error' | 'info'
}

export const STATUS_META: Record<string, { label: string; color: string; bg: string; dot: string }> = {
  new:          { label: 'Новый',             color: 'text-slate-300',    bg: 'bg-slate-500/10',    dot: 'bg-slate-400' },
  in_progress:  { label: 'В работе',          color: 'text-violet-300',   bg: 'bg-violet-500/10',   dot: 'bg-violet-400' },
  proposal_ready: { label: 'КП подготовлено',  color: 'text-cyan-300',     bg: 'bg-cyan-500/10',     dot: 'bg-cyan-400' },
  contacted:    { label: 'КП отправлено',      color: 'text-sky-300',      bg: 'bg-sky-500/10',      dot: 'bg-sky-400' },
  converted:    { label: 'Клиент',             color: 'text-emerald-300', bg: 'bg-emerald-500/10',  dot: 'bg-emerald-400' },
  not_target:   { label: 'Не целевой',         color: 'text-amber-300',    bg: 'bg-amber-500/10',    dot: 'bg-amber-400' },
  blacklisted:  { label: 'Чёрный список',      color: 'text-rose-300',     bg: 'bg-rose-500/10',     dot: 'bg-rose-400' },
}
export const TIER_META: Record<string, { color: string; bg: string }> = {
  A: { color: 'text-emerald-300', bg: 'bg-emerald-500/15' },
  B: { color: 'text-amber-300', bg: 'bg-amber-500/15' },
  C: { color: 'text-rose-300', bg: 'bg-rose-500/15' },
}

export const SIZE_LABELS: Record<string, string> = {
  small: 'Малый бизнес', medium: 'Средний бизнес', large: 'Крупный бизнес', unknown: 'Не определён',
}

export const SCORING_FIELDS: [string, string][] = [
  ['lpr', 'ЛПР'], ['emails', 'Email'], ['brands', 'Совпадение с ассортиментом'],
  ['businessSize', 'Размер бизнеса'], ['wholesale', 'Оптовый профиль'],
]
