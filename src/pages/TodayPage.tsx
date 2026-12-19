import { useMemo, useState } from 'react'
import { Lead, STATUS_META } from '../lib/types'
import { groupLeadQueue } from '../lib/leadQueueGroups'
import { assessLeadQuality } from '../lib/leadQuality'

interface Props {
  leads: Lead[]
  loading: boolean
  onOpenLead: (lead: Lead) => void
  onGoSearch: () => void
  onGoLeads: () => void
}


export default function TodayPage({ leads, loading, onOpenLead, onGoSearch, onGoLeads }: Props) {
  const [filter, setFilter] = useState<'all' | 'overdue' | 'new' | 'no_contact'>('all')
  const [section, setSection] = useState<'ready' | 'review'>('ready')
  const now = Date.now()
  const groups = useMemo(() => groupLeadQueue(leads, now), [leads, now])
  const queue = [...groups.ready, ...groups.review]
  const selected = groups[section]
  const overdue = leads.filter(l => l.next_contact_at && new Date(l.next_contact_at).getTime() < now && !['converted', 'blacklisted', 'not_target'].includes(l.status)).length
  const withoutContact = queue.filter(l => !l.phone && !(l.lpr_emails || []).length).length
  const visible = selected.filter(lead => filter === 'all' ? true : filter === 'overdue' ? Boolean(lead.next_contact_at && new Date(lead.next_contact_at).getTime() < now) : filter === 'new' ? lead.status === 'new' : !lead.phone && !(lead.lpr_emails || []).length)
  return <div className="space-y-6">
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div><h1 className="text-2xl font-extrabold text-white">Мой рабочий день</h1>
        <p className="text-sm text-slate-400 mt-1">Кому связаться сегодня и почему. Сначала просроченные контакты, затем новые компании. Скоринг не означает готовность к звонку.</p></div>
      <button className="btn-success" onClick={onGoSearch}>Найти компании</button>
    </div>
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
      {[
        ['Готовы к контакту', groups.ready.length], ['На проверке', groups.review.length], ['Просрочено', overdue], ['Без контактов', withoutContact]
      ].map(([label, count]) => <div key={label} className="card p-4"><div className="text-xs text-slate-400">{label}</div><div className="text-3xl font-bold mt-2 text-white">{loading ? '…' : count}</div></div>)}
    </div>
    <section className="card p-4 md:p-5 space-y-3">
      <div className="flex justify-between gap-3 items-center"><h2 className="text-lg font-bold text-white">{section === 'ready' ? 'Готовы к контакту' : 'Требуют проверки'}</h2><button className="btn-ghost" onClick={onGoLeads}>Вся база</button></div>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Готовность компаний"><button type="button" aria-pressed={section === 'ready'} className={section === 'ready' ? 'btn-primary' : 'btn-ghost'} onClick={() => setSection('ready')}>Можно связываться ({groups.ready.length})</button><button type="button" aria-pressed={section === 'review'} className={section === 'review' ? 'btn-primary' : 'btn-ghost'} onClick={() => setSection('review')}>Проверить данные ({groups.review.length})</button></div>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Фильтр очереди">{([['all', 'Все'], ['overdue', 'Просрочено'], ['new', 'Новые'], ['no_contact', 'Без контактов']] as const).map(([id, label]) => <button key={id} type="button" aria-pressed={filter === id} onClick={() => setFilter(id)} className={filter === id ? 'btn-primary' : 'btn-ghost'}>{label}</button>)}</div>
      {visible.length === 0 && <p className="text-slate-400 text-sm py-8 text-center">{loading ? 'Загрузка компаний…' : 'В этой очереди компаний нет. Переключите вкладку или запустите поиск.'}</p>}
      {visible.slice(0, 20).map(lead => {
        const timestamp = lead.next_contact_at ? new Date(lead.next_contact_at).getTime() : NaN
        const isOverdue = Number.isFinite(timestamp) && timestamp < now
        const reason = isOverdue ? 'Просрочен следующий контакт' : lead.status === 'new' ? 'Новый лид' : lead.next_contact_at ? 'Запланирован контакт' : 'Требуется следующее действие'
        const contact = lead.phone || lead.lpr_emails?.[0]
        const quality = assessLeadQuality(lead)
        return <button key={lead.id} onClick={() => onOpenLead(lead)} className="w-full text-left rounded-xl border border-line p-3 md:p-4 hover:border-indigo-400/60 hover:bg-white/5 transition-colors focus-visible:ring-2 focus-visible:ring-indigo-400">
          <div className="flex flex-wrap justify-between gap-3">
            <div className="min-w-0"><div className="font-semibold text-white">{lead.company_name}</div>
              <div className="text-xs text-slate-400 mt-1">{lead.city || 'Город не указан'} · {lead.industry || 'Вид деятельности не указан'}</div>
              <div className={quality.readiness === 'ready' ? 'text-emerald-300 text-xs mt-1' : 'text-amber-300 text-xs mt-1'}>{quality.label}{quality.issues.length ? ' · ' + quality.issues.slice(0, 2).join('; ') : ''}</div>
              <div className={isOverdue ? 'text-rose-300 text-xs mt-2' : 'text-sky-300 text-xs mt-2'}>{reason}{lead.next_contact_at ? ' · ' + new Date(lead.next_contact_at).toLocaleString('ru-RU') : ''}</div>
            </div>
            <div className="text-right shrink-0"><div className="text-sm text-white">Скоринг: {lead.lead_score ?? '—'}</div>
              <div className="text-xs text-slate-400 mt-1">{STATUS_META[lead.status]?.label || lead.status}</div>
              <div className="text-xs text-slate-300 mt-1">{contact || 'Нет контакта'}</div>
            </div>
          </div>
        </button>
      })}
      {visible.length > 20 && <p className="text-xs text-slate-400">Показаны первые 20 из {visible.length}. Для полного списка откройте «Вся база».</p>}
    </section>
  </div>
}
