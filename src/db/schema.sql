-- Схема БД Lead Pipeline (идемпотентная, выполняется при каждом старте)
CREATE TABLE IF NOT EXISTS leads (
  id TEXT PRIMARY KEY,
  domain TEXT,
  status TEXT DEFAULT 'new',
  lead_tier TEXT,
  lead_score INT DEFAULT 0,
  search_task_id TEXT,
  sector_id TEXT,
  assigned_manager_id TEXT,
  created_at TIMESTAMPTZ DEFAULT now(),
  data JSONB NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS idx_leads_status ON leads(status);
CREATE INDEX IF NOT EXISTS idx_leads_tier ON leads(lead_tier);
CREATE INDEX IF NOT EXISTS idx_leads_task ON leads(search_task_id);

CREATE TABLE IF NOT EXISTS search_tasks (
  id TEXT PRIMARY KEY,
  status TEXT DEFAULT 'draft',
  created_at TIMESTAMPTZ DEFAULT now(),
  data JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS jobs (
  id TEXT PRIMARY KEY,
  status TEXT DEFAULT 'running',
  created_at TIMESTAMPTZ DEFAULT now(),
  data JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS pipeline_locks (
  lock_key TEXT PRIMARY KEY,
  owner_job_id TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS managers (
  id TEXT PRIMARY KEY,
  data JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS sectors (
  id TEXT PRIMARY KEY,
  data JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  data JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS users (
  email TEXT PRIMARY KEY,
  name TEXT DEFAULT '',
  password_hash TEXT NOT NULL,
  role TEXT DEFAULT 'manager',
  created_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS kp_files (
  filename TEXT PRIMARY KEY,
  lead_id TEXT,
  content TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT now()
);

ALTER TABLE leads ADD COLUMN IF NOT EXISTS revision BIGINT NOT NULL DEFAULT 0;

-- Каноническая компания отделена от её филиалов и точек присутствия.
-- Текущая таблица leads сохраняется как рабочая карточка воронки.
CREATE TABLE IF NOT EXISTS organizations (
  id TEXT PRIMARY KEY,
  inn TEXT,
  ogrn TEXT,
  legal_name TEXT NOT NULL,
  normalized_name TEXT NOT NULL,
  status TEXT DEFAULT 'unknown',
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now(),
  data JSONB NOT NULL DEFAULT '{}'::jsonb
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_organizations_inn_unique ON organizations(inn) WHERE inn IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_organizations_name ON organizations(normalized_name);

CREATE TABLE IF NOT EXISTS organization_okved (
  organization_id TEXT REFERENCES organizations(id) ON DELETE CASCADE,
  provider TEXT NOT NULL,
  code TEXT NOT NULL,
  is_primary BOOLEAN DEFAULT false,
  name TEXT,
  PRIMARY KEY (organization_id, provider, code)
);
CREATE INDEX IF NOT EXISTS idx_organization_okved_code ON organization_okved(code);

CREATE TABLE IF NOT EXISTS lead_locations (
  id TEXT PRIMARY KEY,
  organization_id TEXT REFERENCES organizations(id) ON DELETE SET NULL,
  lead_id TEXT REFERENCES leads(id) ON DELETE SET NULL,
  city TEXT,
  address TEXT,
  latitude DOUBLE PRECISION,
  longitude DOUBLE PRECISION,
  verification_status TEXT DEFAULT 'unknown',
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now(),
  data JSONB NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS idx_lead_locations_org ON lead_locations(organization_id);
CREATE INDEX IF NOT EXISTS idx_lead_locations_lead ON lead_locations(lead_id);
CREATE INDEX IF NOT EXISTS idx_lead_locations_city ON lead_locations(city);

CREATE TABLE IF NOT EXISTS evidence_records (
  id TEXT PRIMARY KEY,
  lead_id TEXT REFERENCES leads(id) ON DELETE CASCADE,
  organization_id TEXT REFERENCES organizations(id) ON DELETE CASCADE,
  location_id TEXT REFERENCES lead_locations(id) ON DELETE CASCADE,
  provider TEXT NOT NULL,
  external_id TEXT,
  source_url TEXT,
  fact_type TEXT NOT NULL,
  retrieved_at TIMESTAMPTZ DEFAULT now(),
  data JSONB NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS idx_evidence_lead ON evidence_records(lead_id);
CREATE INDEX IF NOT EXISTS idx_evidence_org ON evidence_records(organization_id);
CREATE INDEX IF NOT EXISTS idx_evidence_location ON evidence_records(location_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_evidence_provider_external ON evidence_records(provider, external_id, fact_type) WHERE external_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS source_records (
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  external_id TEXT NOT NULL,
  organization_id TEXT REFERENCES organizations(id) ON DELETE CASCADE,
  location_id TEXT REFERENCES lead_locations(id) ON DELETE SET NULL,
  content_hash TEXT NOT NULL,
  first_seen_at TIMESTAMPTZ DEFAULT now(),
  last_seen_at TIMESTAMPTZ DEFAULT now(),
  source_updated_at TIMESTAMPTZ,
  data JSONB NOT NULL DEFAULT '{}'::jsonb,
  UNIQUE(provider, external_id)
);
CREATE INDEX IF NOT EXISTS idx_source_records_org ON source_records(organization_id);
CREATE INDEX IF NOT EXISTS idx_source_records_location ON source_records(location_id);

CREATE TABLE IF NOT EXISTS registry_import_runs (
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  status TEXT NOT NULL,
  started_at TIMESTAMPTZ DEFAULT now(),
  finished_at TIMESTAMPTZ,
  data JSONB NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS idx_registry_runs_provider ON registry_import_runs(provider, started_at);
