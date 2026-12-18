-- Native receipt generations and staff recovery. Whole file is one ordered atomic source migration.
CREATE TABLE telegram_receipts (
  payment_attempt_id TEXT NOT NULL REFERENCES payment_attempts(id) ON DELETE RESTRICT,
  event_id TEXT NOT NULL UNIQUE REFERENCES order_events(id) ON DELETE RESTRICT,
  destination TEXT NOT NULL,
  capability_version INTEGER NOT NULL CHECK (capability_version BETWEEN 1 AND 2147483645),
  capability_expires_at INTEGER NOT NULL CHECK (capability_expires_at BETWEEN 0 AND 9007199254740991),
  byte_size INTEGER NOT NULL CHECK (byte_size BETWEEN 1 AND 2097152),
  transport_sha256 TEXT NOT NULL CHECK (length(transport_sha256)=64 AND transport_sha256 NOT GLOB '*[^a-f0-9]*'),
  state TEXT NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','accepted')),
  accepted_at INTEGER CHECK (accepted_at IS NULL OR accepted_at BETWEEN 0 AND 9007199254740991),
  PRIMARY KEY(payment_attempt_id,capability_version),
  FOREIGN KEY(event_id,destination) REFERENCES telegram_delivery_events(event_id,destination) ON DELETE RESTRICT,
  CHECK ((state='accepted')=(accepted_at IS NOT NULL))
) STRICT;
CREATE TABLE telegram_receipt_recoveries (
  id TEXT PRIMARY KEY REFERENCES order_events(id) ON DELETE RESTRICT,
  payment_attempt_id TEXT NOT NULL REFERENCES payment_attempts(id) ON DELETE RESTRICT,
  expected_revision INTEGER NOT NULL CHECK(expected_revision BETWEEN 0 AND 9007199254740990),
  previous_version INTEGER NOT NULL CHECK(previous_version BETWEEN 1 AND 2147483645),
  next_version INTEGER NOT NULL CHECK(next_version=previous_version+1),
  expires_at INTEGER NOT NULL,
  previous_event_id TEXT REFERENCES telegram_receipts(event_id) ON DELETE RESTRICT,
  previous_state TEXT NOT NULL CHECK(previous_state IN ('awaiting_proof','proof_reserved','rejected')),
  reason TEXT NOT NULL CHECK(length(reason) BETWEEN 1 AND 500),
  actor_id TEXT NOT NULL CHECK(length(actor_id) BETWEEN 1 AND 128 AND actor_id NOT GLOB '*[^A-Za-z0-9:_-]*'),
  request_id TEXT NOT NULL CHECK(substr(request_id,1,3)='rf_' AND length(request_id) BETWEEN 19 AND 99 AND substr(request_id,4) NOT GLOB '*[^A-Za-z0-9_-]*'),
  created_at INTEGER NOT NULL CHECK(created_at BETWEEN 0 AND 9007199254740991),
  UNIQUE(payment_attempt_id,expected_revision), UNIQUE(payment_attempt_id,next_version),
  CHECK(expires_at>created_at AND expires_at<=created_at+86400000)
) STRICT;

-- The only whole-manifest completion predicate; both commands and schema guards consume this view.
CREATE VIEW telegram_complete_manifests AS
SELECT e.event_id,e.destination FROM telegram_delivery_events e JOIN telegram_delivery_parts p
  ON p.event_id=e.event_id AND p.destination=e.destination
GROUP BY e.event_id,e.destination,e.part_count
HAVING count(*)=e.part_count AND sum(p.state='accepted')=e.part_count
  AND sum(p.kind='text')>=1 AND sum(p.kind='document' AND p.file_id IS NOT NULL)=1;
CREATE VIEW telegram_current_receipts AS
SELECT r.* FROM telegram_receipts r JOIN payment_attempts a ON a.id=r.payment_attempt_id JOIN orders o ON o.id=a.order_id
WHERE a.method='instapay' AND o.payment_method='instapay' AND a.receipt_delivery_mode='telegram'
  AND a.state=o.payment_state AND a.amount_piastres>0 AND a.amount_piastres=o.total_piastres AND a.currency='EGP'
  AND a.capability_consumed_at IS NOT NULL AND a.capability_version=r.capability_version+1
  AND a.capability_expires_at=r.capability_expires_at
  AND ((r.state='pending' AND a.state='proof_reserved') OR (r.state='accepted' AND a.state IN ('awaiting_manual_check','paid','rejected')));
DROP VIEW telegram_sendable_events;
CREATE VIEW telegram_sendable_events AS
SELECT e.id AS event_id FROM order_events e WHERE e.event_type<>'instapay_receipt_forwarding_requested' OR EXISTS (
  SELECT 1 FROM telegram_current_receipts r JOIN orders o ON o.id=e.order_id
  WHERE r.event_id=e.id AND r.state='pending' AND o.status NOT IN ('completed','cancelled')
);
CREATE TRIGGER telegram_receipt_insert BEFORE INSERT ON telegram_receipts WHEN NEW.state<>'pending' OR NOT EXISTS (
  SELECT 1 FROM payment_attempts a JOIN orders o ON o.id=a.order_id JOIN order_events e ON e.order_id=o.id
  WHERE a.id=NEW.payment_attempt_id AND a.method='instapay' AND o.payment_method='instapay' AND a.receipt_delivery_mode='telegram'
    AND a.state='proof_reserved' AND o.payment_state=a.state AND a.amount_piastres>0 AND a.amount_piastres=o.total_piastres AND a.currency='EGP'
    AND a.capability_version=NEW.capability_version+1 AND a.capability_consumed_at IS NOT NULL
    AND a.capability_expires_at=NEW.capability_expires_at AND a.capability_consumed_at<NEW.capability_expires_at
    AND e.id=NEW.event_id AND e.event_type='instapay_receipt_forwarding_requested'
) BEGIN SELECT RAISE(ABORT,'invalid Telegram receipt binding'); END;
CREATE TRIGGER telegram_receipt_update BEFORE UPDATE ON telegram_receipts WHEN
  NEW.payment_attempt_id IS NOT OLD.payment_attempt_id OR NEW.event_id IS NOT OLD.event_id OR NEW.destination IS NOT OLD.destination
  OR NEW.capability_version IS NOT OLD.capability_version OR NEW.capability_expires_at IS NOT OLD.capability_expires_at
  OR NEW.byte_size IS NOT OLD.byte_size OR NEW.transport_sha256 IS NOT OLD.transport_sha256
  OR OLD.state<>'pending' OR NEW.state<>'accepted'
  OR NOT EXISTS(SELECT 1 FROM telegram_current_receipts WHERE event_id=OLD.event_id AND state='pending')
  OR NOT EXISTS(SELECT 1 FROM telegram_complete_manifests WHERE event_id=NEW.event_id AND destination=NEW.destination)
BEGIN SELECT RAISE(ABORT,'D1_COMMAND_GUARD:invalid_transition'); END;
CREATE TRIGGER telegram_receipt_no_delete BEFORE DELETE ON telegram_receipts
BEGIN SELECT RAISE(ABORT,'immutable Telegram receipt history'); END;
CREATE TRIGGER telegram_recovery_no_update BEFORE UPDATE ON telegram_receipt_recoveries
BEGIN SELECT RAISE(ABORT,'immutable Telegram recovery history'); END;
CREATE TRIGGER telegram_recovery_no_delete BEFORE DELETE ON telegram_receipt_recoveries
BEGIN SELECT RAISE(ABORT,'immutable Telegram recovery history'); END;
CREATE TRIGGER telegram_recovery_insert BEFORE INSERT ON telegram_receipt_recoveries WHEN NOT EXISTS (
  SELECT 1 FROM payment_attempts a JOIN orders o ON o.id=a.order_id JOIN order_events e ON e.order_id=o.id
  LEFT JOIN telegram_current_receipts r ON r.payment_attempt_id=a.id
  WHERE a.id=NEW.payment_attempt_id AND e.id=NEW.id AND e.event_type='instapay_receipt_recovery_authorized'
    AND e.actor_id=NEW.actor_id AND e.request_id=NEW.request_id AND e.created_at=NEW.created_at AND e.safe_note=NEW.reason
    AND a.method='instapay' AND o.payment_method='instapay' AND a.receipt_delivery_mode='telegram'
    AND a.state=o.payment_state AND a.state=NEW.previous_state AND o.status NOT IN ('completed','cancelled')
    AND a.amount_piastres>0 AND a.amount_piastres=o.total_piastres AND a.currency='EGP'
    AND a.manual_reference IS NOT NULL AND a.manual_instructions_snapshot IS NOT NULL
    AND a.capability_expires_at IS NOT NULL AND a.capability_version=NEW.previous_version AND o.revision=NEW.expected_revision
    AND NEW.previous_event_id IS r.event_id
    AND ((a.state='awaiting_proof' AND a.capability_consumed_at IS NULL AND r.event_id IS NULL)
      OR (a.state='proof_reserved' AND r.state='pending' AND NOT EXISTS(SELECT 1 FROM telegram_complete_manifests c WHERE c.event_id=r.event_id))
      OR (a.state='rejected' AND r.state='accepted'))
    AND NOT EXISTS(SELECT 1 FROM telegram_delivery_parts p WHERE p.event_id=r.event_id AND p.state='sending' AND p.lease_until>NEW.created_at)
) BEGIN SELECT RAISE(ABORT,'D1_COMMAND_GUARD:invalid_transition'); END;
CREATE TRIGGER telegram_capability_recovery_guard BEFORE UPDATE ON payment_attempts WHEN
  OLD.receipt_delivery_mode='telegram' AND OLD.capability_version>0 AND NEW.state='awaiting_proof'
  AND (NEW.state IS NOT OLD.state OR NEW.capability_version IS NOT OLD.capability_version
    OR NEW.capability_expires_at IS NOT OLD.capability_expires_at OR NEW.capability_consumed_at IS NOT OLD.capability_consumed_at)
  AND NOT EXISTS(SELECT 1 FROM telegram_receipt_recoveries r WHERE r.payment_attempt_id=OLD.id
    AND r.previous_version=OLD.capability_version AND r.next_version=NEW.capability_version
    AND r.expires_at=NEW.capability_expires_at AND r.previous_state=OLD.state AND NEW.capability_consumed_at IS NULL)
BEGIN SELECT RAISE(ABORT,'Telegram recovery record required'); END;
CREATE TRIGGER telegram_manual_check_guard BEFORE UPDATE ON payment_attempts WHEN NEW.receipt_delivery_mode='telegram'
  AND NEW.state='awaiting_manual_check' AND NOT EXISTS(
    SELECT 1 FROM telegram_receipts r JOIN telegram_complete_manifests c ON c.event_id=r.event_id AND c.destination=r.destination
    WHERE r.payment_attempt_id=NEW.id AND r.state='accepted' AND r.capability_version+1=NEW.capability_version
      AND NEW.capability_consumed_at IS NOT NULL AND NEW.capability_expires_at=r.capability_expires_at
  ) BEGIN SELECT RAISE(ABORT,'Telegram delivery is not complete'); END;
CREATE TRIGGER telegram_payment_insert BEFORE INSERT ON payment_attempts WHEN NEW.receipt_delivery_mode='telegram'
  AND (NEW.state<>'awaiting_proof' OR NEW.capability_version<>0 OR NEW.capability_consumed_at IS NOT NULL OR NEW.capability_expires_at IS NOT NULL)
BEGIN SELECT RAISE(ABORT,'Telegram attempt must start without authority'); END;
CREATE TRIGGER telegram_order_payment_guard BEFORE UPDATE OF payment_state ON orders WHEN NEW.payment_state IS NOT OLD.payment_state
  AND EXISTS(SELECT 1 FROM payment_attempts WHERE order_id=OLD.id AND receipt_delivery_mode='telegram')
  AND NOT EXISTS(SELECT 1 FROM payment_attempts WHERE order_id=OLD.id AND state=NEW.payment_state)
BEGIN SELECT RAISE(ABORT,'Telegram order payment state mismatch'); END;

DROP TRIGGER payment_attempts_transition_legal;
CREATE TRIGGER payment_attempts_transition_legal
BEFORE UPDATE ON payment_attempts FOR EACH ROW
WHEN NOT (OLD.receipt_delivery_mode='telegram' AND NEW.state='awaiting_proof' AND NEW.capability_consumed_at IS NULL
    AND EXISTS(SELECT 1 FROM telegram_receipt_recoveries r WHERE r.payment_attempt_id=OLD.id
      AND r.previous_version=OLD.capability_version AND r.next_version=NEW.capability_version
      AND r.expires_at=NEW.capability_expires_at AND r.previous_state=OLD.state)) AND (NEW.method IS NOT OLD.method OR (
  NEW.state IS NOT OLD.state AND NOT (
    (OLD.method = 'cod' AND OLD.state = 'pay_on_delivery' AND NEW.state = 'paid') OR
    (OLD.method = 'instapay' AND OLD.state = 'awaiting_proof' AND NEW.state = 'proof_reserved') OR
    (OLD.method = 'instapay' AND OLD.state = 'proof_reserved' AND NEW.state IN ('awaiting_proof', 'awaiting_manual_check')) OR
    (OLD.method = 'instapay' AND OLD.state = 'awaiting_manual_check' AND NEW.state IN ('paid', 'rejected')) OR
    (OLD.method = 'card' AND OLD.state = 'gateway_initializing' AND NEW.state IN ('awaiting_gateway', 'gateway_unknown', 'failed')) OR
    (OLD.method = 'card' AND OLD.state = 'gateway_unknown' AND NEW.state IN ('awaiting_gateway', 'failed')) OR
    (OLD.method = 'card' AND OLD.state = 'awaiting_gateway' AND NEW.state IN ('paid', 'failed', 'expired', 'voided')) OR
    (OLD.method = 'card' AND OLD.state = 'paid' AND NEW.state = 'refunded')
  )
))
BEGIN
  SELECT RAISE(ABORT, 'illegal payment transition');
END;

DROP TRIGGER orders_payment_transition_legal;
CREATE TRIGGER orders_payment_transition_legal
BEFORE UPDATE OF payment_state ON orders FOR EACH ROW
WHEN NOT (NEW.payment_state='awaiting_proof' AND EXISTS(SELECT 1 FROM payment_attempts a JOIN telegram_receipt_recoveries r ON r.payment_attempt_id=a.id
    WHERE a.order_id=OLD.id AND a.receipt_delivery_mode='telegram' AND a.state='awaiting_proof'
      AND a.capability_version=r.next_version AND a.capability_expires_at=r.expires_at AND a.capability_consumed_at IS NULL
      AND r.expected_revision=OLD.revision AND NEW.revision=OLD.revision+1 AND r.previous_state=OLD.payment_state)) AND (NEW.payment_state IS NOT OLD.payment_state AND NOT (
  (OLD.payment_method = 'cod' AND OLD.payment_state = 'pay_on_delivery' AND NEW.payment_state = 'paid') OR
  (OLD.payment_method = 'instapay' AND OLD.payment_state = 'awaiting_proof' AND NEW.payment_state = 'proof_reserved') OR
  (OLD.payment_method = 'instapay' AND OLD.payment_state = 'proof_reserved' AND NEW.payment_state IN ('awaiting_proof', 'awaiting_manual_check')) OR
  (OLD.payment_method = 'instapay' AND OLD.payment_state = 'awaiting_manual_check' AND NEW.payment_state IN ('paid', 'rejected')) OR
  (OLD.payment_method = 'card' AND OLD.payment_state = 'gateway_initializing' AND NEW.payment_state IN ('awaiting_gateway', 'gateway_unknown', 'failed')) OR
  (OLD.payment_method = 'card' AND OLD.payment_state = 'gateway_unknown' AND NEW.payment_state IN ('awaiting_gateway', 'failed')) OR
  (OLD.payment_method = 'card' AND OLD.payment_state = 'awaiting_gateway' AND NEW.payment_state IN ('paid', 'failed', 'expired', 'voided')) OR
  (OLD.payment_method = 'card' AND OLD.payment_state = 'paid' AND NEW.payment_state = 'refunded')
))
BEGIN
  SELECT RAISE(ABORT, 'illegal order payment transition');
END;

-- Recovery freezes superseded receipt evidence; a late callback cannot change history or current authority.
CREATE TRIGGER telegram_receipt_ack_guard BEFORE UPDATE ON telegram_delivery_parts
WHEN EXISTS(SELECT 1 FROM order_events WHERE id=OLD.event_id AND event_type='instapay_receipt_forwarding_requested')
  AND NOT EXISTS(SELECT 1 FROM telegram_sendable_events WHERE event_id=OLD.event_id)
BEGIN SELECT RAISE(ABORT,'superseded Telegram receipt evidence'); END;

-- Prevent raw capability rollback/expiry substitution from reviving superseded generations.
-- Initialization, exact one-time consume and evidenced staff recovery are the only authority mutations.
CREATE TRIGGER telegram_attempt_authority_guard BEFORE UPDATE ON payment_attempts
WHEN OLD.receipt_delivery_mode='telegram' AND (
  NEW.capability_version IS NOT OLD.capability_version OR NEW.capability_expires_at IS NOT OLD.capability_expires_at
  OR NEW.capability_consumed_at IS NOT OLD.capability_consumed_at
) AND NOT (
  (OLD.state='awaiting_proof' AND OLD.capability_version=0 AND OLD.capability_expires_at IS NULL AND OLD.capability_consumed_at IS NULL
    AND NEW.state='awaiting_proof' AND NEW.capability_version=1 AND NEW.capability_consumed_at IS NULL
    AND NEW.capability_expires_at>NEW.updated_at AND NEW.capability_expires_at<=NEW.updated_at+86400000)
  OR (OLD.state='awaiting_proof' AND OLD.capability_version BETWEEN 1 AND 2147483645 AND OLD.capability_consumed_at IS NULL
    AND NEW.state='proof_reserved' AND NEW.capability_version=OLD.capability_version+1
    AND NEW.capability_expires_at IS OLD.capability_expires_at AND NEW.capability_consumed_at=NEW.updated_at
    AND NEW.capability_consumed_at<NEW.capability_expires_at)
  OR (NEW.state='awaiting_proof' AND NEW.capability_consumed_at IS NULL AND EXISTS (
    SELECT 1 FROM telegram_receipt_recoveries r JOIN orders o ON o.id=OLD.order_id WHERE r.payment_attempt_id=OLD.id
      AND r.previous_version=OLD.capability_version AND r.next_version=NEW.capability_version AND r.expires_at=NEW.capability_expires_at
      AND r.previous_state=OLD.state AND r.expected_revision=o.revision AND r.created_at=NEW.updated_at
  ))
) BEGIN SELECT RAISE(ABORT,'invalid Telegram capability authority mutation'); END;
