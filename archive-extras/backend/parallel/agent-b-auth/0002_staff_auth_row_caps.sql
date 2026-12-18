CREATE TRIGGER rf_staff_actors_row_cap BEFORE INSERT ON rf_staff_actors
  -- Source-only policy: 64 total immutable historical identities, not 64 allowed staff.
  -- Existing actor upserts must remain possible when the registry is full.
  WHEN NOT EXISTS (SELECT 1 FROM rf_staff_actors WHERE github_account_id = NEW.github_account_id)
    AND EXISTS (SELECT 1 FROM rf_staff_actors LIMIT 1 OFFSET 63)
  BEGIN SELECT RAISE(ABORT, 'Staff auth actor capacity reached.'); END;
CREATE TRIGGER rf_staff_login_attempts_row_cap BEFORE INSERT ON rf_staff_login_attempts
  -- Source-only policy: 256 total rows, including expired and claimed attempts.
  -- Probe at most the ceiling even if a populated legacy database is already oversized.
  WHEN EXISTS (SELECT 1 FROM rf_staff_login_attempts LIMIT 1 OFFSET 255)
  BEGIN SELECT RAISE(ABORT, 'Staff auth attempt capacity reached.'); END;
CREATE TRIGGER rf_staff_sessions_row_cap BEFORE INSERT ON rf_staff_sessions
  -- Source-only policy: 1024 total rows, including expired and revoked sessions.
  -- ABORT, not IGNORE: a failed insert must fail its native D1 rotation batch.
  WHEN EXISTS (SELECT 1 FROM rf_staff_sessions LIMIT 1 OFFSET 1023)
  BEGIN SELECT RAISE(ABORT, 'Staff auth session capacity reached.'); END;
