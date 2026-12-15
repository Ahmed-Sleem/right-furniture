-- Explicit staff recovery generations. No receipt or delivery evidence is deleted/reset.
ALTER TABLE telegram_receipts DROP CONSTRAINT telegram_receipts_pkey;
ALTER TABLE telegram_receipts ADD PRIMARY KEY (payment_attempt_id, capability_version);
CREATE TABLE telegram_receipt_recoveries (
  id uuid PRIMARY KEY REFERENCES order_events(id) DEFERRABLE INITIALLY DEFERRED,
  payment_attempt_id uuid NOT NULL REFERENCES payment_attempts(id),
  expected_revision integer NOT NULL CHECK (expected_revision >= 0),
  previous_version integer NOT NULL CHECK (previous_version >= 1),
  next_version integer NOT NULL CHECK (next_version = previous_version + 1),
  expires_at timestamptz NOT NULL,
  previous_event_id uuid REFERENCES telegram_receipts(event_id),
  previous_state text NOT NULL CHECK (previous_state IN ('awaiting_proof', 'proof_reserved', 'rejected')),
  reason text NOT NULL CHECK (length(reason) BETWEEN 1 AND 500),
  actor_id text NOT NULL CHECK (actor_id ~ '^[A-Za-z0-9:_-]{1,128}$'),
  request_id text NOT NULL CHECK (request_id ~ '^rf_[A-Za-z0-9_-]{16,96}$'),
  created_at timestamptz NOT NULL,
  UNIQUE (payment_attempt_id, expected_revision), UNIQUE (payment_attempt_id, next_version),
  CHECK (expires_at > created_at AND expires_at <= created_at + interval '24 hours')
);
CREATE TRIGGER telegram_recovery_append_only BEFORE UPDATE OR DELETE ON telegram_receipt_recoveries
FOR EACH ROW EXECUTE FUNCTION rf_reject_append_only_mutation();
GRANT SELECT, INSERT ON telegram_receipt_recoveries TO rf_app;
GRANT ALL PRIVILEGES ON telegram_receipt_recoveries TO rf_migrator;

CREATE FUNCTION rf_telegram_event_inflight(event uuid, at_time timestamptz) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT EXISTS (SELECT 1 FROM telegram_delivery_parts WHERE event_id = event AND state = 'sending' AND lease_until > at_time);
$$;

CREATE FUNCTION rf_telegram_recovery_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE a record; r record;
BEGIN
  SELECT p.*, o.payment_method, o.payment_state, o.status, o.revision, o.total_piastres INTO a
    FROM payment_attempts p JOIN orders o ON o.id = p.order_id WHERE p.id = NEW.payment_attempt_id FOR UPDATE OF p, o;
  IF a.id IS NULL OR a.receipt_delivery_mode <> 'telegram' OR a.method <> 'instapay' OR a.payment_method <> 'instapay'
    OR a.state <> a.payment_state OR a.state <> NEW.previous_state OR a.status IN ('completed','cancelled')
    OR a.revision <> NEW.expected_revision OR a.capability_version <> NEW.previous_version
    OR a.amount_piastres <= 0 OR a.amount_piastres <> a.total_piastres OR a.currency <> 'EGP'
    OR a.manual_reference IS NULL OR a.manual_instructions_snapshot IS NULL OR a.capability_expires_at IS NULL THEN
    RAISE EXCEPTION 'invalid Telegram recovery authority' USING ERRCODE = 'P0001';
  END IF;
  SELECT * INTO r FROM telegram_receipts WHERE payment_attempt_id = a.id AND capability_version = a.capability_version - 1
    AND a.capability_consumed_at IS NOT NULL;
  IF NEW.previous_event_id IS DISTINCT FROM r.event_id OR (a.state <> 'awaiting_proof' AND r.event_id IS NULL)
    OR (a.state = 'awaiting_proof' AND a.capability_consumed_at IS NOT NULL)
    OR (a.state = 'proof_reserved' AND (r.state <> 'pending' OR rf_telegram_receipt_complete(r.event_id, r.destination)))
    OR (a.state = 'rejected' AND r.state <> 'accepted')
    OR (r.event_id IS NOT NULL AND r.capability_expires_at <> a.capability_expires_at)
    OR rf_telegram_event_inflight(r.event_id, NEW.created_at) THEN
    RAISE EXCEPTION 'Telegram recovery requires resolved or quiescent evidence' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER telegram_recovery_guard BEFORE INSERT ON telegram_receipt_recoveries
FOR EACH ROW EXECUTE FUNCTION rf_telegram_recovery_guard();

-- Preserve the historical private/card/COD transition rule, extending ONLY authorized Telegram recovery.
CREATE OR REPLACE FUNCTION rf_validate_payment_transition()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.method IS DISTINCT FROM OLD.method THEN
    RAISE EXCEPTION 'payment method is immutable' USING ERRCODE = 'P0001';
  END IF;

  IF OLD.receipt_delivery_mode = 'telegram' AND NEW.state = 'awaiting_proof'
    AND NEW.capability_version = OLD.capability_version + 1 AND NEW.capability_consumed_at IS NULL
    AND EXISTS (SELECT 1 FROM telegram_receipt_recoveries r WHERE r.payment_attempt_id = OLD.id
      AND r.previous_version = OLD.capability_version AND r.next_version = NEW.capability_version
      AND r.expires_at = NEW.capability_expires_at AND r.previous_state = OLD.state) THEN
    RETURN NEW;
  END IF;

  IF NEW.state = OLD.state THEN
    RETURN NEW;
  END IF;

  IF (OLD.method = 'cod' AND OLD.state = 'pay_on_delivery' AND NEW.state = 'paid')
    OR (OLD.method = 'instapay' AND OLD.state = 'awaiting_proof' AND NEW.state = 'proof_reserved')
    OR (OLD.method = 'instapay' AND OLD.state = 'proof_reserved' AND NEW.state IN ('awaiting_proof', 'awaiting_manual_check'))
    OR (OLD.method = 'instapay' AND OLD.state = 'awaiting_manual_check' AND NEW.state IN ('paid', 'rejected'))
    OR (OLD.method = 'card' AND OLD.state = 'gateway_initializing' AND NEW.state IN ('awaiting_gateway', 'gateway_unknown', 'failed'))
    OR (OLD.method = 'card' AND OLD.state = 'gateway_unknown' AND NEW.state IN ('awaiting_gateway', 'failed'))
    OR (OLD.method = 'card' AND OLD.state = 'awaiting_gateway' AND NEW.state IN ('paid', 'failed', 'expired', 'voided'))
    OR (OLD.method = 'card' AND OLD.state = 'paid' AND NEW.state = 'refunded') THEN
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'illegal payment transition: % -> %', OLD.state, NEW.state USING ERRCODE = 'P0001';
END;
$$;

-- Old accepted generations must not authorize new manual-check eligibility.
CREATE OR REPLACE FUNCTION rf_telegram_manual_check_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.receipt_delivery_mode = 'telegram' AND NEW.state = 'awaiting_manual_check' AND NOT EXISTS (
    SELECT 1 FROM telegram_receipts r WHERE r.payment_attempt_id = NEW.id AND r.state = 'accepted'
      AND r.capability_version + 1 = NEW.capability_version AND NEW.capability_consumed_at IS NOT NULL
      AND r.capability_expires_at = NEW.capability_expires_at AND rf_telegram_receipt_complete(r.event_id, r.destination)
  ) THEN RAISE EXCEPTION 'Telegram delivery is not complete' USING ERRCODE = 'P0001'; END IF;
  RETURN NEW;
END;
$$;
CREATE FUNCTION rf_telegram_current_receipt_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM payment_attempts a WHERE a.id = NEW.payment_attempt_id
    AND a.capability_version = NEW.capability_version + 1 AND a.capability_consumed_at IS NOT NULL
    AND a.capability_expires_at = NEW.capability_expires_at AND a.state = 'proof_reserved') THEN
    RAISE EXCEPTION 'superseded Telegram receipt' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER zz_telegram_current_receipt_guard BEFORE UPDATE ON telegram_receipts
FOR EACH ROW EXECUTE FUNCTION rf_telegram_current_receipt_guard();

-- Candidate filtering is not a race fence. The trigger rechecks under the SAME attempt lock as recovery.
CREATE FUNCTION rf_telegram_event_sendable(event uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT NOT EXISTS (SELECT 1 FROM telegram_receipts r JOIN payment_attempts a ON a.id = r.payment_attempt_id
    WHERE r.event_id = event AND (a.capability_consumed_at IS NULL OR a.capability_version <> r.capability_version + 1
      OR a.capability_expires_at <> r.capability_expires_at));
$$;
CREATE FUNCTION rf_telegram_current_send_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM a.id FROM telegram_receipts r JOIN payment_attempts a ON a.id = r.payment_attempt_id
    WHERE r.event_id = NEW.event_id FOR UPDATE OF a;
  IF NOT rf_telegram_event_sendable(NEW.event_id) THEN
    RAISE EXCEPTION 'superseded Telegram send' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER telegram_current_send_guard BEFORE UPDATE ON telegram_delivery_parts
FOR EACH ROW WHEN (NEW.state = 'sending') EXECUTE FUNCTION rf_telegram_current_send_guard();

CREATE FUNCTION rf_telegram_capability_recovery_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.receipt_delivery_mode = 'telegram' AND OLD.capability_version > 0 AND NEW.state = 'awaiting_proof'
    AND (OLD.state <> 'awaiting_proof' OR NEW.capability_version IS DISTINCT FROM OLD.capability_version
      OR NEW.capability_expires_at IS DISTINCT FROM OLD.capability_expires_at
      OR NEW.capability_consumed_at IS DISTINCT FROM OLD.capability_consumed_at)
    AND NOT EXISTS (SELECT 1 FROM telegram_receipt_recoveries r WHERE r.payment_attempt_id = OLD.id
      AND r.previous_version = OLD.capability_version AND r.next_version = NEW.capability_version
      AND r.expires_at = NEW.capability_expires_at AND r.previous_state = OLD.state AND NEW.capability_consumed_at IS NULL) THEN
    RAISE EXCEPTION 'Telegram reauthorization requires recovery record' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER telegram_capability_recovery_guard BEFORE UPDATE ON payment_attempts
FOR EACH ROW EXECUTE FUNCTION rf_telegram_capability_recovery_guard();
