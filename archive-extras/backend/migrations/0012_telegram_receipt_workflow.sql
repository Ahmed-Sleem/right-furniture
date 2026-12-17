-- New attempts opt into Telegram at INSERT. Historical private-proof attempts remain private.
ALTER TABLE payment_attempts ADD COLUMN receipt_delivery_mode text NOT NULL DEFAULT 'private'
  CHECK (receipt_delivery_mode = 'private' OR (receipt_delivery_mode = 'telegram' AND method = 'instapay'));
CREATE FUNCTION rf_receipt_mode_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.receipt_delivery_mode IS DISTINCT FROM OLD.receipt_delivery_mode THEN
    RAISE EXCEPTION 'receipt delivery mode is immutable' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER receipt_mode_immutable BEFORE UPDATE ON payment_attempts
FOR EACH ROW EXECUTE FUNCTION rf_receipt_mode_immutable();
CREATE FUNCTION rf_private_proof_mode() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM payment_attempts WHERE id = NEW.payment_attempt_id AND receipt_delivery_mode = 'private') THEN
    RAISE EXCEPTION 'private proof is forbidden for Telegram attempt' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER private_proof_mode BEFORE INSERT ON proof_objects FOR EACH ROW EXECUTE FUNCTION rf_private_proof_mode();

-- Single shared SQL authority: all manifest parts accepted, with exactly one acknowledged document.
CREATE FUNCTION rf_telegram_receipt_complete(event uuid, destination_id text) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT EXISTS (
    SELECT 1 FROM telegram_delivery_events e JOIN telegram_delivery_parts p
      ON p.event_id = e.event_id AND p.destination = e.destination
    WHERE e.event_id = event AND e.destination = destination_id
    GROUP BY e.part_count HAVING count(*) = e.part_count AND bool_and(p.state = 'accepted')
      AND count(*) FILTER (WHERE p.kind = 'text') >= 1
      AND count(*) FILTER (WHERE p.kind = 'document' AND p.file_id IS NOT NULL) = 1
  );
$$;
CREATE TABLE telegram_receipts (
  payment_attempt_id uuid PRIMARY KEY REFERENCES payment_attempts(id),
  event_id uuid NOT NULL UNIQUE,
  destination text NOT NULL,
  capability_version integer NOT NULL CHECK (capability_version >= 1),
  capability_expires_at timestamptz NOT NULL,
  byte_size integer NOT NULL CHECK (byte_size BETWEEN 1 AND 2097152),
  transport_sha256 text NOT NULL CHECK (transport_sha256 ~ '^[a-f0-9]{64}$'),
  state text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending', 'accepted')),
  accepted_at timestamptz,
  FOREIGN KEY (event_id, destination) REFERENCES telegram_delivery_events(event_id, destination),
  CHECK ((state = 'accepted') = (accepted_at IS NOT NULL))
);
CREATE FUNCTION rf_telegram_receipt_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'Telegram receipt is immutable' USING ERRCODE = 'P0001'; END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.state <> 'pending' OR NOT EXISTS (
      SELECT 1 FROM payment_attempts a JOIN orders o ON o.id = a.order_id JOIN order_events e ON e.order_id = o.id
      WHERE a.id = NEW.payment_attempt_id AND a.method = 'instapay' AND o.payment_method = 'instapay'
        AND a.receipt_delivery_mode = 'telegram' AND a.state = 'proof_reserved' AND o.payment_state = 'proof_reserved'
        AND a.capability_version = NEW.capability_version + 1 AND a.capability_consumed_at IS NOT NULL
        AND a.capability_expires_at = NEW.capability_expires_at
        AND e.id = NEW.event_id AND e.event_type = 'instapay_receipt_forwarding_requested'
    ) THEN RAISE EXCEPTION 'invalid Telegram receipt binding' USING ERRCODE = 'P0001'; END IF;
    RETURN NEW;
  END IF;
  IF NEW.payment_attempt_id IS DISTINCT FROM OLD.payment_attempt_id OR NEW.event_id IS DISTINCT FROM OLD.event_id
    OR NEW.destination IS DISTINCT FROM OLD.destination OR NEW.capability_version IS DISTINCT FROM OLD.capability_version
    OR NEW.capability_expires_at IS DISTINCT FROM OLD.capability_expires_at OR NEW.byte_size IS DISTINCT FROM OLD.byte_size
    OR NEW.transport_sha256 IS DISTINCT FROM OLD.transport_sha256
    OR OLD.state <> 'pending' OR NEW.state <> 'accepted'
    OR NOT rf_telegram_receipt_complete(NEW.event_id, NEW.destination) THEN
    RAISE EXCEPTION 'invalid Telegram receipt acknowledgement' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER telegram_receipt_guard BEFORE INSERT OR UPDATE OR DELETE ON telegram_receipts
FOR EACH ROW EXECUTE FUNCTION rf_telegram_receipt_guard();
GRANT SELECT, INSERT ON telegram_receipts TO rf_app;
GRANT UPDATE (state, accepted_at) ON telegram_receipts TO rf_app;
GRANT ALL PRIVILEGES ON telegram_receipts TO rf_migrator;

-- Telegram completion is evidence of forwarding only, never payment or fulfilment.
CREATE FUNCTION rf_telegram_manual_check_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.receipt_delivery_mode = 'telegram' AND NEW.state = 'awaiting_manual_check' AND NOT EXISTS (
    SELECT 1 FROM telegram_receipts r WHERE r.payment_attempt_id = NEW.id AND r.state = 'accepted'
      AND rf_telegram_receipt_complete(r.event_id, r.destination)
  ) THEN RAISE EXCEPTION 'Telegram delivery is not complete' USING ERRCODE = 'P0001'; END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER telegram_manual_check_guard BEFORE INSERT OR UPDATE ON payment_attempts
FOR EACH ROW EXECUTE FUNCTION rf_telegram_manual_check_guard();
