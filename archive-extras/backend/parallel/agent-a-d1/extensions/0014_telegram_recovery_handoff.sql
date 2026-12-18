-- Browser-secret handoff metadata. A phone code locates a challenge; it never authorizes recovery.
CREATE VIEW telegram_database_clock AS SELECT CAST(unixepoch('subsec')*1000 AS INTEGER) AS now_ms;
CREATE TABLE telegram_recovery_handoffs (
  support_code TEXT PRIMARY KEY CHECK(length(support_code)=14 AND substr(support_code,5,1)='-' AND substr(support_code,10,1)='-'
    AND length(replace(support_code,'-',''))=12 AND replace(support_code,'-','') NOT GLOB '*[^0-9A-HJKMNP-TV-Z]*'),
  secret_sha256 TEXT NOT NULL UNIQUE CHECK(length(secret_sha256)=64 AND secret_sha256 NOT GLOB '*[^a-f0-9]*'),
  order_reference TEXT NOT NULL CHECK(length(order_reference) BETWEEN 11 AND 131 AND substr(order_reference,1,3)='RF-' AND substr(order_reference,4) NOT GLOB '*[^A-Z0-9-]*'),
  created_at INTEGER NOT NULL CHECK(created_at BETWEEN 0 AND 9007199254740991),
  expires_at INTEGER NOT NULL CHECK(expires_at>created_at AND expires_at<=created_at+600000),
  next_poll_at INTEGER NOT NULL CHECK(next_poll_at>=created_at),
  recovery_id TEXT UNIQUE REFERENCES telegram_receipt_recoveries(id) ON DELETE RESTRICT
) STRICT;
CREATE TRIGGER telegram_handoff_insert BEFORE INSERT ON telegram_recovery_handoffs
WHEN NEW.recovery_id IS NOT NULL OR NEW.next_poll_at<>NEW.created_at
BEGIN SELECT RAISE(ABORT,'handoff must start pending'); END;
CREATE TRIGGER telegram_handoff_update BEFORE UPDATE ON telegram_recovery_handoffs WHEN
  NEW.support_code IS NOT OLD.support_code OR NEW.secret_sha256 IS NOT OLD.secret_sha256
  OR NEW.order_reference IS NOT OLD.order_reference OR NEW.created_at IS NOT OLD.created_at
  OR NEW.expires_at IS NOT OLD.expires_at OR NEW.next_poll_at<OLD.next_poll_at
  OR (OLD.recovery_id IS NOT NULL AND NEW.recovery_id IS NOT OLD.recovery_id)
  OR (NEW.recovery_id IS NOT OLD.recovery_id AND NOT EXISTS (
    SELECT 1 FROM telegram_receipt_recoveries r JOIN payment_attempts a ON a.id=r.payment_attempt_id JOIN orders o ON o.id=a.order_id
    WHERE r.id=NEW.recovery_id AND o.public_reference=NEW.order_reference AND r.created_at>=NEW.created_at AND r.created_at<NEW.expires_at
      AND a.receipt_delivery_mode='telegram' AND a.capability_version=r.next_version AND a.capability_consumed_at IS NULL
      AND a.capability_expires_at=r.expires_at AND a.state='awaiting_proof' AND o.payment_state='awaiting_proof'
  ))
BEGIN SELECT RAISE(ABORT,'invalid or immutable handoff binding'); END;
CREATE TRIGGER telegram_handoff_delete BEFORE DELETE ON telegram_recovery_handoffs
WHEN OLD.expires_at>(SELECT now_ms FROM telegram_database_clock)
BEGIN SELECT RAISE(ABORT,'live handoff history is immutable'); END;
