-- Recovery Shield — Reference PostgreSQL / Supabase Schema
-- Designed for minimal PII storage and strict user-controlled deletion (ON DELETE CASCADE).

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  preferred_language VARCHAR(16) NOT NULL DEFAULT 'hinglish',
  authentication_method VARCHAR(32) NOT NULL DEFAULT 'anonymous_device',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS cases (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  case_title TEXT NOT NULL,
  loan_app_name TEXT DEFAULT '',
  case_status VARCHAR(32) NOT NULL DEFAULT 'collecting',
  threat_level VARCHAR(16) NOT NULL DEFAULT 'low',
  threat_explanation TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS evidence (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  case_id UUID NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
  evidence_type VARCHAR(32) NOT NULL DEFAULT 'voice_account',
  original_transcript TEXT NOT NULL,
  edited_transcript TEXT NOT NULL,
  incident_category TEXT[] NOT NULL DEFAULT ARRAY['Other'],
  incident_date DATE,
  incident_time VARCHAR(32),
  source_phone_numbers TEXT[] DEFAULT ARRAY[]::TEXT[],
  confidence_score NUMERIC(4, 3) NOT NULL DEFAULT 0.700,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS complaints (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  case_id UUID NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
  complaint_type VARCHAR(32) NOT NULL CHECK (complaint_type IN ('rbi_sachet', 'cyber_crime', 'police')),
  complaint_content TEXT NOT NULL,
  draft_status VARCHAR(32) NOT NULL DEFAULT 'draft',
  read_back_completed BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS followups (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  complaint_id UUID NOT NULL REFERENCES complaints(id) ON DELETE CASCADE,
  reminder_date DATE NOT NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'pending',
  notes TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_cases_user_id ON cases(user_id);
CREATE INDEX IF NOT EXISTS idx_evidence_case_id ON evidence(case_id);
CREATE INDEX IF NOT EXISTS idx_complaints_case_id ON complaints(case_id);
CREATE INDEX IF NOT EXISTS idx_followups_complaint_id ON followups(complaint_id);
