import { useMemo, useState } from 'react'
import { Lead, STATUS_META } from '../lib/types'

interface Props {
  leads: Lead[]
  loading: boolean
  onOpenLead: (lead: Lead) => void
  onGoSearch: () => void
  onGoLeads: () => void
}

export function getWorkQueue(leads: Lead[], now = Date.now()): Lead[] {
  return leads.filter(lead => !['converted', 'blacklisted', 'not_target'].includes(lead.status))
    .sort((a, b) => {
      const due = (lead: Lead) => {
        if (!lead.next_contact_at) return lead.status === 'new' ? 1 : 3
        const timestamp = new Date(lead.next_contact_at).getTime()
        return Number.isFinite(timestamp) && timestamp <= now ? 0 : 2
      }
      const rank = due(a) - due(b)
      if (rank) return rank
      if (due(a) === 0) return new Date(a.next_contact_at!).getTime() - new Date(b.next_contact_at!).getTime()
      return (b.lead_score || 0) - (a.lead_score || 0)
    })
}

export default function TodayPage({ leads, loading, onOpenLead, onGoSearch, onGoLeads }: Props) {
  const [filter, setFilter] = useState<'all' | 'overdue' | 'new' | 'no_contact'>('all')
  const now = Date.now()
  const queue = useMemo(() => getWorkQueue(leads, now), [leads])
  const overdue = leads.filter(l => l.next_contact_at && new Date(l.next_contact_at).getTime() < now && !['converted', 'blacklisted', 'not_target'].includes(l.status)).length
  const newCount = leads.filter(l => l.status === 'new').length
  const withoutContact = queue.filter(l => !l.phone && !(l.lpr_emails || []).length).length
  const visible = queue.filter(lead => filter === 'all' ? true : filter === 'overdue' ? Boolean(lead.next_contact_at && new Date(lead.next_contact_at).getTime() < now) : filter === 'new' ? lead.status === 'new' : !lead.phone && !(lead.lpr_emails || []).length)
  return <div className="space-y-6">
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div><h1 className="text-2xl font-extrabold text-white">Мой рабочий день</h1>
        <p className="text-sm text-slate-400 mt-1">Кому связаться сегодня и почему. Сначала просроченные контакты, затем новые перспективные компании.</p></div>
      <button className="btn-success" onClick={onGoSearch}>Найти компании</button>
    </div>
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
      {[
        ['В очереди', queue.length], ['Просрочено', overdue], ['Новых', newCount], ['Без контактов', withoutContact]
      ].map(([label, count]) => <div key={label} className="card p-4"><div className="text-xs text-slate-400">{label}</div><div className="text-3xl font-bold mt-2 text-white">{loading ? '…' : count}</div></div>)}
    </div>
    <section className="card p-4 md:p-5 space-y-3">
      <div className="flex justify-between gap-3 items-center"><h2 className="text-lg font-bold text-white">Очередь контактов</h2><button className="btn-ghost" onClick={onGoLeads}>Вся база</button></div>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Фильтр очереди">{([['all', 'Все'], ['overdue', 'Просрочено'], ['new', 'Новые'], ['no_contact', 'Без контактов']] as const).map(([id, label]) => <button key={id} type="button" aria-pressed={filter === id} onClick={() => setFilter(id)} className={filter === id ? 'btn-primary' : 'btn-ghost'}>{label}</button>)}</div>
      {visible.length === 0 && <p className="text-slate-400 text-sm py-8 text-center">{loading ? 'Загрузка компаний…' : 'Нет активных компаний. Запустите поиск или импортируйте базу.'}</p>}
      {visible.slice(0, 20).map(lead => {
        const timestamp = lead.next_contact_at ? new Date(lead.next_contact_at).getTime() : NaN
        const isOverdue = Number.isFinite(timestamp) && timestamp < now
        const reason = isOverdue ? 'Просрочен следующий контакт' : lead.status === 'new' ? 'Новый лид' : lead.next_contact_at ? 'Запланирован контакт' : 'Требуется следующее действие'
        const contact = lead.phone || lead.lpr_emails?.[0]
        return <button key={lead.id} onClick={() => onOpenLead(lead)} className="w-full text-left rounded-xl border border-line p-3 md:p-4 hover:border-indigo-400/60 hover:bg-white/5 transition-colors focus-visible:ring-2 focus-visible:ring-indigo-400">
          <div className="flex flex-wrap justify-between gap-3">
            <div className="min-w-0"><div className="font-semibold text-white">{lead.company_name}</div>
              <div className="text-xs text-slate-400 mt-1">{lead.city || 'Город не указан'} · {lead.industry || 'Вид деятельности не указан'}</div>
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
