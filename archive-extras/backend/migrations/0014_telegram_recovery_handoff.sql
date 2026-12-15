-- A phone-readable correlation code is NOT a customer credential. Only the browser-secret digest is stored.
CREATE TABLE telegram_recovery_handoffs (
  support_code text PRIMARY KEY CHECK (support_code ~ '^[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$'),
  secret_sha256 text NOT NULL UNIQUE CHECK (secret_sha256 ~ '^[a-f0-9]{64}$'),
  order_reference text NOT NULL CHECK (order_reference ~ '^RF-[A-Z0-9-]{8,128}$'),
  created_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL CHECK (expires_at > created_at AND expires_at <= created_at + interval '10 minutes'),
  next_poll_at timestamptz NOT NULL,
  recovery_id uuid UNIQUE REFERENCES telegram_receipt_recoveries(id)
);
CREATE FUNCTION rf_telegram_handoff_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'handoff history is immutable' USING ERRCODE = 'P0001'; END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.recovery_id IS NOT NULL OR NEW.next_poll_at <> NEW.created_at THEN
      RAISE EXCEPTION 'handoff must start pending' USING ERRCODE = 'P0001';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.support_code IS DISTINCT FROM OLD.support_code OR NEW.secret_sha256 IS DISTINCT FROM OLD.secret_sha256
    OR NEW.order_reference IS DISTINCT FROM OLD.order_reference OR NEW.created_at IS DISTINCT FROM OLD.created_at
    OR NEW.expires_at IS DISTINCT FROM OLD.expires_at OR NEW.next_poll_at < OLD.next_poll_at
    OR (OLD.recovery_id IS NOT NULL AND NEW.recovery_id IS DISTINCT FROM OLD.recovery_id) THEN
    RAISE EXCEPTION 'handoff history is immutable' USING ERRCODE = 'P0001';
  END IF;
  IF NEW.recovery_id IS DISTINCT FROM OLD.recovery_id AND NOT EXISTS (
    SELECT 1 FROM telegram_receipt_recoveries r JOIN payment_attempts a ON a.id = r.payment_attempt_id
      JOIN orders o ON o.id = a.order_id WHERE r.id = NEW.recovery_id AND o.public_reference = NEW.order_reference
      AND r.created_at >= NEW.created_at AND r.created_at < NEW.expires_at
      AND a.receipt_delivery_mode = 'telegram' AND a.capability_version = r.next_version
      AND a.capability_consumed_at IS NULL AND a.capability_expires_at = r.expires_at
      AND a.state = 'awaiting_proof' AND o.payment_state = 'awaiting_proof'
  ) THEN RAISE EXCEPTION 'invalid handoff recovery binding' USING ERRCODE = 'P0001'; END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER telegram_handoff_guard BEFORE INSERT OR UPDATE OR DELETE ON telegram_recovery_handoffs
FOR EACH ROW EXECUTE FUNCTION rf_telegram_handoff_guard();
GRANT SELECT, INSERT ON telegram_recovery_handoffs TO rf_app;
GRANT UPDATE (next_poll_at, recovery_id) ON telegram_recovery_handoffs TO rf_app;
GRANT ALL PRIVILEGES ON telegram_recovery_handoffs TO rf_migrator;
