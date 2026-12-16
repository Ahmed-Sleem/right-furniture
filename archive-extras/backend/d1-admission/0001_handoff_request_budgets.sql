-- Isolated admission metadata, NOT the PostgreSQL business migrations or a file/proof store.
-- One shared D1 primary across public/staff origins. Source only: no migration is applied remotely.
CREATE TABLE handoff_request_budgets (
  kind TEXT PRIMARY KEY CHECK (kind IN ('create','redeem','staff')),
  allowance INTEGER NOT NULL,
  period_seconds INTEGER NOT NULL CHECK (period_seconds = 3600),
  used INTEGER NOT NULL DEFAULT 0 CHECK (used BETWEEN 0 AND allowance),
  window_end INTEGER NOT NULL DEFAULT 0 CHECK (window_end >= 0),
  admitted INTEGER NOT NULL DEFAULT 0 CHECK (admitted IN (0,1)),
  CHECK ((kind = 'create' AND allowance = 120) OR (kind = 'redeem' AND allowance = 3600) OR (kind = 'staff' AND allowance = 120))
) STRICT, WITHOUT ROWID;
INSERT INTO handoff_request_budgets (kind,allowance,period_seconds) VALUES
  ('create',120,3600),('redeem',3600,3600),('staff',120,3600);
