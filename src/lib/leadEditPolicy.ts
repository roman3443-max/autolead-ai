const EDITABLE_FIELDS = new Set([
  'company_name', 'inn', 'domain', 'city', 'industry', 'address', 'phone',
  'lpr', 'lpr_emails', 'email_source', 'brands', 'business_size', 'wholesale',
  'status', 'comments', 'sector_id', 'assigned_manager_id',
])

export function getForbiddenLeadEditFields(body: Record<string, unknown>): string[] {
  return Object.keys(body).filter(field => !EDITABLE_FIELDS.has(field))
}
