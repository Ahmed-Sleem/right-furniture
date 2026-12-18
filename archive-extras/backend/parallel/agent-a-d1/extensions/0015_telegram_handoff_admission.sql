-- Fixed database-timed ceilings. Not edge/per-client abuse protection or an account Free-capacity guarantee.
CREATE TABLE telegram_handoff_admission (
  singleton INTEGER PRIMARY KEY CHECK(singleton=1),
  window_ends_at INTEGER NOT NULL CHECK(window_ends_at BETWEEN 0 AND 9007199254740991),
  creations INTEGER NOT NULL CHECK(creations BETWEEN 0 AND 120)
) STRICT;
INSERT INTO telegram_handoff_admission(singleton,window_ends_at,creations)
SELECT 1,now_ms+3600000,(SELECT count(*) FROM (SELECT 1 FROM telegram_recovery_handoffs WHERE created_at>now_ms-3600000 LIMIT 120)) FROM telegram_database_clock;
CREATE INDEX telegram_handoff_expiry_idx ON telegram_recovery_handoffs(expires_at,support_code);
CREATE TRIGGER telegram_handoff_admit BEFORE INSERT ON telegram_recovery_handoffs BEGIN
  DELETE FROM telegram_recovery_handoffs WHERE support_code IN (
    SELECT support_code FROM telegram_recovery_handoffs WHERE expires_at<=(SELECT now_ms FROM telegram_database_clock)
    ORDER BY expires_at,support_code LIMIT 100
  );
  SELECT RAISE(ABORT,'D1_COMMAND_GUARD:service_unavailable') WHERE
    NOT EXISTS(SELECT 1 FROM telegram_handoff_admission WHERE singleton=1 AND (window_ends_at<=(SELECT now_ms FROM telegram_database_clock) OR creations<120))
    OR (SELECT count(*) FROM (SELECT 1 FROM telegram_recovery_handoffs LIMIT 1000))>=1000;
  UPDATE telegram_handoff_admission SET creations=CASE WHEN window_ends_at<=(SELECT now_ms FROM telegram_database_clock) THEN 1 ELSE creations+1 END,
    window_ends_at=CASE WHEN window_ends_at<=(SELECT now_ms FROM telegram_database_clock) THEN (SELECT now_ms+3600000 FROM telegram_database_clock) ELSE window_ends_at END
    WHERE singleton=1;
END;
CREATE TRIGGER telegram_admission_no_insert BEFORE INSERT ON telegram_handoff_admission
BEGIN SELECT RAISE(ABORT,'immutable handoff admission singleton'); END;
CREATE TRIGGER telegram_admission_no_delete BEFORE DELETE ON telegram_handoff_admission
BEGIN SELECT RAISE(ABORT,'immutable handoff admission singleton'); END;
CREATE TRIGGER telegram_admission_update BEFORE UPDATE ON telegram_handoff_admission WHEN NEW.singleton<>OLD.singleton OR NOT (
  (OLD.window_ends_at>(SELECT now_ms FROM telegram_database_clock) AND NEW.window_ends_at=OLD.window_ends_at AND NEW.creations=OLD.creations+1)
  OR (OLD.window_ends_at<=(SELECT now_ms FROM telegram_database_clock) AND NEW.window_ends_at=(SELECT now_ms+3600000 FROM telegram_database_clock) AND NEW.creations=1)
) BEGIN SELECT RAISE(ABORT,'invalid handoff admission change'); END;
