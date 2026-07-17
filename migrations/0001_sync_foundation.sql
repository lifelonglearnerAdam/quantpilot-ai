BEGIN;

CREATE TABLE IF NOT EXISTS user_workspaces (
  id UUID PRIMARY KEY,
  owner_id VARCHAR(128) NOT NULL,
  name VARCHAR(160) NOT NULL,
  base_currency VARCHAR(8) NOT NULL DEFAULT 'CNY',
  settings JSONB NOT NULL DEFAULT '{}'::jsonb,
  version BIGINT NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (owner_id, id)
);

CREATE UNIQUE INDEX IF NOT EXISTS user_workspaces_one_default_per_owner
  ON user_workspaces (owner_id)
  WHERE (settings->>'isDefault')::boolean IS TRUE;

CREATE TABLE IF NOT EXISTS workspace_members (
  id UUID PRIMARY KEY,
  workspace_id UUID NOT NULL REFERENCES user_workspaces(id) ON DELETE CASCADE,
  user_id VARCHAR(128) NOT NULL,
  role VARCHAR(16) NOT NULL CHECK (role IN ('owner', 'editor', 'viewer')),
  invited_by VARCHAR(128),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (workspace_id, user_id)
);

CREATE INDEX IF NOT EXISTS workspace_members_user_idx
  ON workspace_members (user_id, workspace_id);

CREATE TABLE IF NOT EXISTS user_devices (
  id UUID PRIMARY KEY,
  owner_id VARCHAR(128) NOT NULL,
  device_id VARCHAR(128) NOT NULL,
  device_name VARCHAR(160) NOT NULL,
  platform VARCHAR(32) NOT NULL,
  app_version VARCHAR(32),
  capabilities JSONB NOT NULL DEFAULT '{}'::jsonb,
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (owner_id, device_id)
);

CREATE TABLE IF NOT EXISTS sync_documents (
  id UUID PRIMARY KEY,
  workspace_id UUID NOT NULL REFERENCES user_workspaces(id) ON DELETE CASCADE,
  owner_id VARCHAR(128) NOT NULL,
  document_type VARCHAR(48) NOT NULL,
  document_key VARCHAR(160) NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  version BIGINT NOT NULL DEFAULT 1 CHECK (version > 0),
  checksum VARCHAR(128),
  last_device_id VARCHAR(128),
  is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (owner_id, workspace_id, document_type, document_key)
);

CREATE INDEX IF NOT EXISTS sync_documents_owner_updated_idx
  ON sync_documents (owner_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS sync_events (
  event_id BIGSERIAL PRIMARY KEY,
  owner_id VARCHAR(128) NOT NULL,
  workspace_id UUID NOT NULL REFERENCES user_workspaces(id) ON DELETE CASCADE,
  document_id UUID REFERENCES sync_documents(id) ON DELETE SET NULL,
  document_type VARCHAR(48) NOT NULL,
  document_key VARCHAR(160) NOT NULL,
  operation VARCHAR(16) NOT NULL CHECK (operation IN ('create', 'update', 'delete', 'restore')),
  version BIGINT NOT NULL CHECK (version > 0),
  device_id VARCHAR(128),
  changed_fields JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS sync_events_owner_cursor_idx
  ON sync_events (owner_id, event_id);

CREATE TABLE IF NOT EXISTS research_projects (
  id UUID PRIMARY KEY,
  workspace_id UUID NOT NULL REFERENCES user_workspaces(id) ON DELETE CASCADE,
  owner_id VARCHAR(128) NOT NULL,
  title VARCHAR(240) NOT NULL,
  hypothesis TEXT NOT NULL DEFAULT '',
  status VARCHAR(24) NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'researching', 'validation', 'rejected', 'approved', 'paper', 'live', 'retired')),
  visibility VARCHAR(16) NOT NULL DEFAULT 'private'
    CHECK (visibility IN ('private', 'team', 'public')),
  current_version INTEGER NOT NULL DEFAULT 1 CHECK (current_version > 0),
  market_regime JSONB NOT NULL DEFAULT '{}'::jsonb,
  thesis JSONB NOT NULL DEFAULT '{}'::jsonb,
  invalidation_rules JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS research_projects_owner_status_idx
  ON research_projects (owner_id, status, updated_at DESC);

CREATE TABLE IF NOT EXISTS strategy_versions (
  id UUID PRIMARY KEY,
  project_id UUID NOT NULL REFERENCES research_projects(id) ON DELETE CASCADE,
  owner_id VARCHAR(128) NOT NULL,
  version INTEGER NOT NULL CHECK (version > 0),
  strategy_kind VARCHAR(64) NOT NULL,
  parameters JSONB NOT NULL DEFAULT '{}'::jsonb,
  validation_report JSONB NOT NULL DEFAULT '{}'::jsonb,
  validation_status VARCHAR(24) NOT NULL DEFAULT 'untested'
    CHECK (validation_status IN ('untested', 'testing', 'rejected', 'conditional', 'approved')),
  code_hash VARCHAR(128),
  data_snapshot VARCHAR(160),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (project_id, version)
);

CREATE TABLE IF NOT EXISTS evidence_sources (
  id UUID PRIMARY KEY,
  workspace_id UUID NOT NULL REFERENCES user_workspaces(id) ON DELETE CASCADE,
  owner_id VARCHAR(128) NOT NULL,
  source_url TEXT NOT NULL,
  title VARCHAR(500) NOT NULL,
  publisher VARCHAR(240),
  source_type VARCHAR(48) NOT NULL,
  published_at TIMESTAMPTZ,
  retrieved_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  expires_at TIMESTAMPTZ,
  trust_score NUMERIC(5, 2) NOT NULL DEFAULT 50 CHECK (trust_score >= 0 AND trust_score <= 100),
  content_hash VARCHAR(128),
  license_note TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS evidence_sources_owner_time_idx
  ON evidence_sources (owner_id, retrieved_at DESC);

CREATE TABLE IF NOT EXISTS audit_logs (
  audit_id BIGSERIAL PRIMARY KEY,
  owner_id VARCHAR(128) NOT NULL,
  actor_id VARCHAR(128) NOT NULL,
  workspace_id UUID REFERENCES user_workspaces(id) ON DELETE SET NULL,
  action VARCHAR(80) NOT NULL,
  resource_type VARCHAR(64) NOT NULL,
  resource_id VARCHAR(160),
  request_id VARCHAR(128),
  device_id VARCHAR(128),
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS audit_logs_owner_time_idx
  ON audit_logs (owner_id, created_at DESC);

COMMIT;
