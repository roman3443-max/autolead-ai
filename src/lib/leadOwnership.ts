export interface LeadAccessUser { email?: string; role?: string }
export interface LeadAccessManager { id?: string; email?: string; active?: boolean }
export interface LeadAccessLead { assigned_manager_id?: string | null }

export function canAccessLead(user: LeadAccessUser | undefined, lead: LeadAccessLead, managers: LeadAccessManager[]): boolean {
  if (user?.role === 'admin') return true
  if (user?.role !== 'manager') return false
  if (!lead.assigned_manager_id) return true
  const email = String(user.email || '').trim().toLowerCase()
  if (!email) return false
  return managers.some(manager =>
    manager.active !== false &&
    String(manager.id || '') === String(lead.assigned_manager_id) &&
    String(manager.email || '').trim().toLowerCase() === email
  )
}
