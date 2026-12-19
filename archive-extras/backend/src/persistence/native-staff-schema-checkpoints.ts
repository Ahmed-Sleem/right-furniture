/** Exact local sqlite_master deltas for the pinned B schema sources; no customer/session data. */
export const STAFF_AUTH_SCHEMA_DELTAS = [
  {
    "remove": [],
    "put": [
      {
        "type": "index",
        "name": "rf_staff_login_attempts_expiry",
        "tbl_name": "rf_staff_login_attempts",
        "sql": "CREATE INDEX rf_staff_login_attempts_expiry ON rf_staff_login_attempts (expires_at)"
      },
      {
        "type": "index",
        "name": "rf_staff_sessions_account",
        "tbl_name": "rf_staff_sessions",
        "sql": "CREATE INDEX rf_staff_sessions_account ON rf_staff_sessions (github_account_id)"
      },
      {
        "type": "index",
        "name": "rf_staff_sessions_expiry",
        "tbl_name": "rf_staff_sessions",
        "sql": "CREATE INDEX rf_staff_sessions_expiry ON rf_staff_sessions (expires_at)"
      },
      {
        "type": "table",
        "name": "rf_staff_actors",
        "tbl_name": "rf_staff_actors",
        "sql": "CREATE TABLE rf_staff_actors (\n  github_account_id INTEGER PRIMARY KEY CHECK (github_account_id > 0 AND github_account_id <= 9007199254740991),\n  actor_id TEXT GENERATED ALWAYS AS ('github:' || CAST(github_account_id AS TEXT)) STORED NOT NULL UNIQUE,\n  first_seen_at INTEGER NOT NULL DEFAULT (unixepoch()) CHECK (first_seen_at > 0)\n) STRICT, WITHOUT ROWID"
      },
      {
        "type": "table",
        "name": "rf_staff_auth_budgets",
        "tbl_name": "rf_staff_auth_budgets",
        "sql": "CREATE TABLE rf_staff_auth_budgets (\n  kind TEXT PRIMARY KEY CHECK (kind IN ('login_start','login_callback','session_check')),\n  allowance INTEGER NOT NULL CHECK (allowance > 0),\n  period_seconds INTEGER NOT NULL CHECK (period_seconds = 3600),\n  used INTEGER NOT NULL DEFAULT 0 CHECK (used BETWEEN 0 AND allowance),\n  window_end INTEGER NOT NULL DEFAULT 0 CHECK (window_end >= 0),\n  admitted INTEGER NOT NULL DEFAULT 0 CHECK (admitted IN (0,1)),\n  CHECK ((kind = 'login_start' AND allowance = 30) OR (kind = 'login_callback' AND allowance = 60) OR (kind = 'session_check' AND allowance = 6000))\n) STRICT, WITHOUT ROWID"
      },
      {
        "type": "table",
        "name": "rf_staff_login_attempts",
        "tbl_name": "rf_staff_login_attempts",
        "sql": "CREATE TABLE rf_staff_login_attempts (\n  state_hash TEXT PRIMARY KEY CHECK (length(state_hash) = 64 AND state_hash NOT GLOB '*[^0-9a-f]*'),\n  binding_hash TEXT NOT NULL CHECK (length(binding_hash) = 64 AND binding_hash NOT GLOB '*[^0-9a-f]*'),\n  code_verifier TEXT NOT NULL CHECK (length(code_verifier) BETWEEN 43 AND 128 AND code_verifier NOT GLOB '*[^A-Za-z0-9._~-]*'),\n  created_at INTEGER NOT NULL DEFAULT (unixepoch()) CHECK (created_at > 0),\n  expires_at INTEGER NOT NULL CHECK (expires_at > created_at AND expires_at - created_at <= 600),\n  claimed_at INTEGER CHECK (claimed_at IS NULL OR (claimed_at >= created_at AND claimed_at <= expires_at))\n) STRICT, WITHOUT ROWID"
      },
      {
        "type": "table",
        "name": "rf_staff_sessions",
        "tbl_name": "rf_staff_sessions",
        "sql": "CREATE TABLE rf_staff_sessions (\n  session_hash TEXT PRIMARY KEY CHECK (length(session_hash) = 64 AND session_hash NOT GLOB '*[^0-9a-f]*'),\n  github_account_id INTEGER NOT NULL REFERENCES rf_staff_actors(github_account_id),\n  actor_id TEXT GENERATED ALWAYS AS ('github:' || CAST(github_account_id AS TEXT)) STORED NOT NULL,\n  session_version INTEGER NOT NULL CHECK (session_version > 0),\n  created_at INTEGER NOT NULL DEFAULT (unixepoch()) CHECK (created_at > 0),\n  last_seen_at INTEGER NOT NULL CHECK (last_seen_at >= created_at AND last_seen_at <= expires_at),\n  expires_at INTEGER NOT NULL CHECK (expires_at > created_at AND expires_at - created_at <= 2592000),\n  revoked_at INTEGER CHECK (revoked_at IS NULL OR revoked_at >= created_at)\n) STRICT, WITHOUT ROWID"
      },
      {
        "type": "trigger",
        "name": "rf_staff_actors_append_only_delete",
        "tbl_name": "rf_staff_actors",
        "sql": "CREATE TRIGGER rf_staff_actors_append_only_delete BEFORE DELETE ON rf_staff_actors\n  BEGIN SELECT RAISE(ABORT, 'rf_staff_actors is append-only'); END"
      },
      {
        "type": "trigger",
        "name": "rf_staff_actors_append_only_update",
        "tbl_name": "rf_staff_actors",
        "sql": "CREATE TRIGGER rf_staff_actors_append_only_update BEFORE UPDATE ON rf_staff_actors\n  BEGIN SELECT RAISE(ABORT, 'rf_staff_actors is append-only'); END"
      },
      {
        "type": "trigger",
        "name": "rf_staff_login_attempts_claim_permanent",
        "tbl_name": "rf_staff_login_attempts",
        "sql": "CREATE TRIGGER rf_staff_login_attempts_claim_permanent BEFORE UPDATE OF claimed_at ON rf_staff_login_attempts\n  WHEN OLD.claimed_at IS NOT NULL AND NEW.claimed_at IS NOT OLD.claimed_at\n  BEGIN SELECT RAISE(ABORT, 'rf_staff_login_attempts claim is permanent'); END"
      },
      {
        "type": "trigger",
        "name": "rf_staff_login_attempts_identity_immutable",
        "tbl_name": "rf_staff_login_attempts",
        "sql": "CREATE TRIGGER rf_staff_login_attempts_identity_immutable BEFORE UPDATE OF state_hash, binding_hash, code_verifier, created_at, expires_at ON rf_staff_login_attempts\n  BEGIN SELECT RAISE(ABORT, 'rf_staff_login_attempts identity is immutable'); END"
      },
      {
        "type": "trigger",
        "name": "rf_staff_sessions_identity_immutable",
        "tbl_name": "rf_staff_sessions",
        "sql": "CREATE TRIGGER rf_staff_sessions_identity_immutable BEFORE UPDATE OF session_hash, github_account_id, actor_id, session_version, created_at, expires_at ON rf_staff_sessions\n  BEGIN SELECT RAISE(ABORT, 'rf_staff_sessions identity is immutable'); END"
      },
      {
        "type": "trigger",
        "name": "rf_staff_sessions_revocation_permanent",
        "tbl_name": "rf_staff_sessions",
        "sql": "CREATE TRIGGER rf_staff_sessions_revocation_permanent BEFORE UPDATE OF revoked_at ON rf_staff_sessions\n  WHEN OLD.revoked_at IS NOT NULL AND NEW.revoked_at IS NOT OLD.revoked_at\n  BEGIN SELECT RAISE(ABORT, 'rf_staff_sessions revocation is permanent'); END"
      }
    ]
  },
  {
    "remove": [],
    "put": [
      {
        "type": "trigger",
        "name": "rf_staff_actors_row_cap",
        "tbl_name": "rf_staff_actors",
        "sql": "CREATE TRIGGER rf_staff_actors_row_cap BEFORE INSERT ON rf_staff_actors\n  -- Source-only policy: 64 total immutable historical identities, not 64 allowed staff.\n  -- Existing actor upserts must remain possible when the registry is full.\n  WHEN NOT EXISTS (SELECT 1 FROM rf_staff_actors WHERE github_account_id = NEW.github_account_id)\n    AND EXISTS (SELECT 1 FROM rf_staff_actors LIMIT 1 OFFSET 63)\n  BEGIN SELECT RAISE(ABORT, 'Staff auth actor capacity reached.'); END"
      },
      {
        "type": "trigger",
        "name": "rf_staff_login_attempts_row_cap",
        "tbl_name": "rf_staff_login_attempts",
        "sql": "CREATE TRIGGER rf_staff_login_attempts_row_cap BEFORE INSERT ON rf_staff_login_attempts\n  -- Source-only policy: 256 total rows, including expired and claimed attempts.\n  -- Probe at most the ceiling even if a populated legacy database is already oversized.\n  WHEN EXISTS (SELECT 1 FROM rf_staff_login_attempts LIMIT 1 OFFSET 255)\n  BEGIN SELECT RAISE(ABORT, 'Staff auth attempt capacity reached.'); END"
      },
      {
        "type": "trigger",
        "name": "rf_staff_sessions_row_cap",
        "tbl_name": "rf_staff_sessions",
        "sql": "CREATE TRIGGER rf_staff_sessions_row_cap BEFORE INSERT ON rf_staff_sessions\n  -- Source-only policy: 1024 total rows, including expired and revoked sessions.\n  -- ABORT, not IGNORE: a failed insert must fail its native D1 rotation batch.\n  WHEN EXISTS (SELECT 1 FROM rf_staff_sessions LIMIT 1 OFFSET 1023)\n  BEGIN SELECT RAISE(ABORT, 'Staff auth session capacity reached.'); END"
      }
    ]
  }
] as const;
