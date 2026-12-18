-- Agent B — isolated GitHub staff-auth D1 schema (rf_staff_* tables only).
-- NOT the PostgreSQL migrations/ directory, NOT a business/file store and NOT applied remotely by this package.
-- Forward-only: never edit after an approved application. Every mutation is an explicit command/batch.
-- Table order is dependency order: rf_staff_actors must exist before rf_staff_sessions (foreign key).
CREATE TABLE rf_staff_actors (
  github_account_id INTEGER PRIMARY KEY CHECK (github_account_id > 0 AND github_account_id <= 9007199254740991),
  actor_id TEXT GENERATED ALWAYS AS ('github:' || CAST(github_account_id AS TEXT)) STORED NOT NULL UNIQUE,
  first_seen_at INTEGER NOT NULL DEFAULT (unixepoch()) CHECK (first_seen_at > 0)
) STRICT, WITHOUT ROWID;
CREATE TRIGGER rf_staff_actors_append_only_update BEFORE UPDATE ON rf_staff_actors
  BEGIN SELECT RAISE(ABORT, 'rf_staff_actors is append-only'); END;
CREATE TRIGGER rf_staff_actors_append_only_delete BEFORE DELETE ON rf_staff_actors
  BEGIN SELECT RAISE(ABORT, 'rf_staff_actors is append-only'); END;
CREATE TABLE rf_staff_login_attempts (
  state_hash TEXT PRIMARY KEY CHECK (length(state_hash) = 64 AND state_hash NOT GLOB '*[^0-9a-f]*'),
  binding_hash TEXT NOT NULL CHECK (length(binding_hash) = 64 AND binding_hash NOT GLOB '*[^0-9a-f]*'),
  code_verifier TEXT NOT NULL CHECK (length(code_verifier) BETWEEN 43 AND 128 AND code_verifier NOT GLOB '*[^A-Za-z0-9._~-]*'),
  created_at INTEGER NOT NULL DEFAULT (unixepoch()) CHECK (created_at > 0),
  expires_at INTEGER NOT NULL CHECK (expires_at > created_at AND expires_at - created_at <= 600),
  claimed_at INTEGER CHECK (claimed_at IS NULL OR (claimed_at >= created_at AND claimed_at <= expires_at))
) STRICT, WITHOUT ROWID;
CREATE INDEX rf_staff_login_attempts_expiry ON rf_staff_login_attempts (expires_at);
CREATE TRIGGER rf_staff_login_attempts_identity_immutable BEFORE UPDATE OF state_hash, binding_hash, code_verifier, created_at, expires_at ON rf_staff_login_attempts
  BEGIN SELECT RAISE(ABORT, 'rf_staff_login_attempts identity is immutable'); END;
CREATE TRIGGER rf_staff_login_attempts_claim_permanent BEFORE UPDATE OF claimed_at ON rf_staff_login_attempts
  WHEN OLD.claimed_at IS NOT NULL AND NEW.claimed_at IS NOT OLD.claimed_at
  BEGIN SELECT RAISE(ABORT, 'rf_staff_login_attempts claim is permanent'); END;
CREATE TABLE rf_staff_sessions (
  session_hash TEXT PRIMARY KEY CHECK (length(session_hash) = 64 AND session_hash NOT GLOB '*[^0-9a-f]*'),
  github_account_id INTEGER NOT NULL REFERENCES rf_staff_actors(github_account_id),
  actor_id TEXT GENERATED ALWAYS AS ('github:' || CAST(github_account_id AS TEXT)) STORED NOT NULL,
  session_version INTEGER NOT NULL CHECK (session_version > 0),
  created_at INTEGER NOT NULL DEFAULT (unixepoch()) CHECK (created_at > 0),
  last_seen_at INTEGER NOT NULL CHECK (last_seen_at >= created_at AND last_seen_at <= expires_at),
  expires_at INTEGER NOT NULL CHECK (expires_at > created_at AND expires_at - created_at <= 2592000),
  revoked_at INTEGER CHECK (revoked_at IS NULL OR revoked_at >= created_at)
) STRICT, WITHOUT ROWID;
CREATE INDEX rf_staff_sessions_expiry ON rf_staff_sessions (expires_at);
CREATE INDEX rf_staff_sessions_account ON rf_staff_sessions (github_account_id);
CREATE TRIGGER rf_staff_sessions_identity_immutable BEFORE UPDATE OF session_hash, github_account_id, actor_id, session_version, created_at, expires_at ON rf_staff_sessions
  BEGIN SELECT RAISE(ABORT, 'rf_staff_sessions identity is immutable'); END;
CREATE TRIGGER rf_staff_sessions_revocation_permanent BEFORE UPDATE OF revoked_at ON rf_staff_sessions
  WHEN OLD.revoked_at IS NOT NULL AND NEW.revoked_at IS NOT OLD.revoked_at
  BEGIN SELECT RAISE(ABORT, 'rf_staff_sessions revocation is permanent'); END;
CREATE TABLE rf_staff_auth_budgets (
  kind TEXT PRIMARY KEY CHECK (kind IN ('login_start','login_callback','session_check')),
  allowance INTEGER NOT NULL CHECK (allowance > 0),
  period_seconds INTEGER NOT NULL CHECK (period_seconds = 3600),
  used INTEGER NOT NULL DEFAULT 0 CHECK (used BETWEEN 0 AND allowance),
  window_end INTEGER NOT NULL DEFAULT 0 CHECK (window_end >= 0),
  admitted INTEGER NOT NULL DEFAULT 0 CHECK (admitted IN (0,1)),
  CHECK ((kind = 'login_start' AND allowance = 30) OR (kind = 'login_callback' AND allowance = 60) OR (kind = 'session_check' AND allowance = 6000))
) STRICT, WITHOUT ROWID;
INSERT INTO rf_staff_auth_budgets (kind, allowance, period_seconds) VALUES
  ('login_start', 30, 3600), ('login_callback', 60, 3600), ('session_check', 6000, 3600);
