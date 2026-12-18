-- Forward native receipt-mode CHECK rebuild. Execute this ENTIRE file in ONE D1 batch.

-- Child-first reconstruction avoids RESTRICT/CASCADE damage; no FK-disable/writable_schema/rename hack.

-- Stage all values, rebuild parent plus BOTH referencing children, verify exact bidirectional data, restore every index/trigger.

CREATE TABLE rf_receipt_stage_payment_attempts AS SELECT * FROM payment_attempts;

CREATE TABLE rf_receipt_stage_payment_provider_callbacks AS SELECT * FROM payment_provider_callbacks;

CREATE TABLE rf_receipt_stage_proof_objects AS SELECT * FROM proof_objects;

DROP TABLE proof_objects;

DROP TABLE payment_provider_callbacks;

DROP TABLE payment_attempts;

CREATE TABLE payment_attempts (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
  method TEXT NOT NULL CHECK (method IN ('cod', 'instapay', 'card')),
  amount_piastres INTEGER NOT NULL
    CHECK (amount_piastres BETWEEN 0 AND 9007199254740991),
  currency TEXT NOT NULL DEFAULT 'EGP' CHECK (currency = 'EGP'),
  state TEXT NOT NULL,
  manual_reference TEXT UNIQUE,
  merchant_reference TEXT UNIQUE,
  provider_order_id TEXT UNIQUE,
  provider_intention_id TEXT UNIQUE,
  provider_transaction_id TEXT UNIQUE,
  capability_version INTEGER NOT NULL DEFAULT 0
    CHECK (capability_version BETWEEN 0 AND 9007199254740991),
  capability_expires_at INTEGER CHECK (capability_expires_at IS NULL OR capability_expires_at BETWEEN 0 AND 9007199254740991),
  capability_consumed_at INTEGER CHECK (capability_consumed_at IS NULL OR capability_consumed_at BETWEEN 0 AND 9007199254740991),
  provider_status TEXT,
  -- A1 is the private-proof profile. A2 adds the Telegram profile by a forward migration.
  receipt_delivery_mode TEXT NOT NULL DEFAULT 'private' CHECK (receipt_delivery_mode = 'private' OR (receipt_delivery_mode = 'telegram' AND method = 'instapay')),
  created_at INTEGER NOT NULL CHECK (created_at BETWEEN 0 AND 9007199254740991),
  updated_at INTEGER NOT NULL CHECK (updated_at BETWEEN 0 AND 9007199254740991), manual_instructions_snapshot TEXT
  CHECK (manual_instructions_snapshot IS NULL OR (
    method = 'instapay' AND json_valid(manual_instructions_snapshot) AND json_type(manual_instructions_snapshot) = 'object'
  )),
  CHECK (
    (method = 'cod' AND state IN ('pay_on_delivery', 'paid')) OR
    (method = 'instapay' AND state IN ('awaiting_proof', 'proof_reserved', 'awaiting_manual_check', 'paid', 'rejected')) OR
    (method = 'card' AND state IN ('gateway_initializing', 'awaiting_gateway', 'gateway_unknown', 'paid', 'failed', 'expired', 'voided', 'refunded'))
  )
) STRICT;

INSERT INTO payment_attempts SELECT * FROM rf_receipt_stage_payment_attempts;

CREATE TABLE payment_provider_callbacks (
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL CHECK (provider = 'paymob'),
  provider_event_id TEXT,
  payment_attempt_id TEXT REFERENCES payment_attempts(id) ON DELETE RESTRICT,
  payload_digest TEXT NOT NULL CHECK (
    length(payload_digest) = 64 AND payload_digest NOT GLOB '*[^0-9a-f]*'
  ),
  hmac_verified INTEGER NOT NULL CHECK (hmac_verified IN (0, 1)),
  decision_code TEXT NOT NULL,
  created_at INTEGER NOT NULL CHECK (created_at BETWEEN 0 AND 9007199254740991)
) STRICT;

INSERT INTO payment_provider_callbacks SELECT * FROM rf_receipt_stage_payment_provider_callbacks;

CREATE TABLE proof_objects (
  id TEXT PRIMARY KEY,
  payment_attempt_id TEXT NOT NULL REFERENCES payment_attempts(id) ON DELETE RESTRICT,
  object_key TEXT NOT NULL UNIQUE,
  media_type TEXT NOT NULL CHECK (media_type IN ('image/jpeg', 'image/png', 'image/webp')),
  byte_size INTEGER NOT NULL CHECK (byte_size > 0 AND byte_size <= 2097152),
  width INTEGER NOT NULL CHECK (width BETWEEN 1 AND 4096),
  height INTEGER NOT NULL CHECK (height BETWEEN 1 AND 4096),
  checksum_sha256 TEXT NOT NULL CHECK (length(checksum_sha256) = 64 AND checksum_sha256 NOT GLOB '*[^0-9a-f]*'),
  state TEXT NOT NULL CHECK (state IN ('reserved', 'accepted', 'abandoned')),
  created_at INTEGER NOT NULL CHECK (created_at BETWEEN 0 AND 9007199254740991),
  accepted_at INTEGER CHECK (accepted_at IS NULL OR accepted_at BETWEEN 0 AND 9007199254740991), reconciliation_after INTEGER
  CHECK (reconciliation_after IS NULL OR reconciliation_after BETWEEN 0 AND 9007199254740991),
  CHECK ((state = 'accepted') = (accepted_at IS NOT NULL)),
  CHECK (width * height <= 12000000)
) STRICT;

INSERT INTO proof_objects SELECT * FROM rf_receipt_stage_proof_objects;

INSERT INTO command_guard(ok,code) SELECT 0,'service_unavailable' WHERE EXISTS (SELECT * FROM payment_attempts EXCEPT SELECT * FROM rf_receipt_stage_payment_attempts) OR EXISTS (SELECT * FROM rf_receipt_stage_payment_attempts EXCEPT SELECT * FROM payment_attempts) OR (SELECT count(*) FROM payment_attempts) <> (SELECT count(*) FROM rf_receipt_stage_payment_attempts);

INSERT INTO command_guard(ok,code) SELECT 0,'service_unavailable' WHERE EXISTS (SELECT * FROM payment_provider_callbacks EXCEPT SELECT * FROM rf_receipt_stage_payment_provider_callbacks) OR EXISTS (SELECT * FROM rf_receipt_stage_payment_provider_callbacks EXCEPT SELECT * FROM payment_provider_callbacks) OR (SELECT count(*) FROM payment_provider_callbacks) <> (SELECT count(*) FROM rf_receipt_stage_payment_provider_callbacks);

INSERT INTO command_guard(ok,code) SELECT 0,'service_unavailable' WHERE EXISTS (SELECT * FROM proof_objects EXCEPT SELECT * FROM rf_receipt_stage_proof_objects) OR EXISTS (SELECT * FROM rf_receipt_stage_proof_objects EXCEPT SELECT * FROM proof_objects) OR (SELECT count(*) FROM proof_objects) <> (SELECT count(*) FROM rf_receipt_stage_proof_objects);

CREATE INDEX payment_attempts_instapay_queue_idx
  ON payment_attempts(created_at DESC, id DESC) WHERE method = 'instapay';

CREATE INDEX payment_attempts_instapay_state_queue_idx
  ON payment_attempts(state, created_at DESC, id DESC) WHERE method = 'instapay';

CREATE UNIQUE INDEX payment_attempts_one_attempt_per_order ON payment_attempts(order_id);

CREATE INDEX payment_attempts_order_id_idx ON payment_attempts(order_id);

CREATE UNIQUE INDEX payment_callbacks_provider_event_unique
  ON payment_provider_callbacks(provider, provider_event_id) WHERE provider_event_id IS NOT NULL;

CREATE UNIQUE INDEX proof_objects_one_accepted_per_attempt
  ON proof_objects(payment_attempt_id) WHERE state = 'accepted';

CREATE INDEX proof_objects_reconciliation_due_idx
  ON proof_objects(COALESCE(reconciliation_after, created_at), id) WHERE state = 'reserved';

CREATE TRIGGER payment_attempts_correlation_immutable
BEFORE UPDATE ON payment_attempts FOR EACH ROW
WHEN (
  NEW.provider_order_id IS NOT OLD.provider_order_id
    AND NOT (OLD.provider_order_id IS NULL AND NEW.provider_order_id IS NOT NULL)
) OR (
  NEW.provider_intention_id IS NOT OLD.provider_intention_id
    AND NOT (OLD.provider_intention_id IS NULL AND NEW.provider_intention_id IS NOT NULL)
) OR (
  NEW.provider_transaction_id IS NOT OLD.provider_transaction_id
    AND NOT (OLD.provider_transaction_id IS NULL AND NEW.provider_transaction_id IS NOT NULL)
)
BEGIN
  SELECT RAISE(ABORT, 'payment correlation is immutable after binding');
END;

CREATE TRIGGER payment_attempts_identity_immutable
BEFORE UPDATE ON payment_attempts FOR EACH ROW
WHEN NEW.id IS NOT OLD.id OR NEW.order_id IS NOT OLD.order_id
  OR NEW.method IS NOT OLD.method OR NEW.amount_piastres IS NOT OLD.amount_piastres
  OR NEW.currency IS NOT OLD.currency OR NEW.merchant_reference IS NOT OLD.merchant_reference
BEGIN
  SELECT RAISE(ABORT, 'payment attempt identity is immutable');
END;

CREATE TRIGGER payment_attempts_manual_instructions_guard
BEFORE UPDATE ON payment_attempts FOR EACH ROW
WHEN (
  (OLD.manual_instructions_snapshot IS NOT NULL AND NEW.manual_instructions_snapshot IS NOT OLD.manual_instructions_snapshot)
  OR (
    OLD.manual_instructions_snapshot IS NULL AND NEW.manual_instructions_snapshot IS NOT NULL AND NOT (
      OLD.capability_version = 0 AND NEW.capability_version = 1
      AND OLD.capability_expires_at IS NULL AND NEW.capability_expires_at IS NOT NULL
      AND OLD.capability_consumed_at IS NULL AND NEW.capability_consumed_at IS NULL
      AND OLD.state = 'awaiting_proof' AND NEW.state = 'awaiting_proof'
    )
  )
)
BEGIN
  SELECT RAISE(ABORT, 'manual instructions snapshot guard failed');
END;

CREATE TRIGGER payment_attempts_receipt_mode_immutable
BEFORE UPDATE ON payment_attempts FOR EACH ROW
WHEN NEW.receipt_delivery_mode IS NOT OLD.receipt_delivery_mode
BEGIN
  SELECT RAISE(ABORT, 'receipt delivery mode is immutable');
END;

CREATE TRIGGER payment_attempts_transfer_reference_immutable
BEFORE UPDATE ON payment_attempts FOR EACH ROW
WHEN NEW.manual_reference IS NOT OLD.manual_reference
  OR NEW.order_id IS NOT OLD.order_id OR NEW.id IS NOT OLD.id
BEGIN
  SELECT RAISE(ABORT, 'transfer reference is immutable');
END;

CREATE TRIGGER payment_attempts_transition_legal
BEFORE UPDATE ON payment_attempts FOR EACH ROW
WHEN NEW.method IS NOT OLD.method OR (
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
)
BEGIN
  SELECT RAISE(ABORT, 'illegal payment transition');
END;

CREATE TRIGGER payment_callbacks_append_only_delete
BEFORE DELETE ON payment_provider_callbacks FOR EACH ROW
BEGIN SELECT RAISE(ABORT, 'payment callbacks are append-only'); END;

CREATE TRIGGER payment_callbacks_append_only_update
BEFORE UPDATE ON payment_provider_callbacks FOR EACH ROW
BEGIN SELECT RAISE(ABORT, 'payment callbacks are append-only'); END;

CREATE TRIGGER proof_objects_accepted_immutable_delete
BEFORE DELETE ON proof_objects FOR EACH ROW WHEN OLD.state = 'accepted'
BEGIN SELECT RAISE(ABORT, 'accepted proof is immutable'); END;

CREATE TRIGGER proof_objects_accepted_immutable_update
BEFORE UPDATE ON proof_objects FOR EACH ROW WHEN OLD.state = 'accepted'
BEGIN SELECT RAISE(ABORT, 'accepted proof is immutable'); END;

CREATE TRIGGER proof_objects_private_mode
BEFORE INSERT ON proof_objects FOR EACH ROW
WHEN NOT EXISTS (
  SELECT 1 FROM payment_attempts
  WHERE id = NEW.payment_attempt_id AND receipt_delivery_mode = 'private'
)
BEGIN
  SELECT RAISE(ABORT, 'private proof is forbidden for this attempt');
END;

CREATE TRIGGER proof_objects_transition_legal
BEFORE UPDATE ON proof_objects FOR EACH ROW
WHEN (
  NEW.id IS NOT OLD.id OR NEW.payment_attempt_id IS NOT OLD.payment_attempt_id
  OR NEW.object_key IS NOT OLD.object_key OR NEW.media_type IS NOT OLD.media_type
  OR NEW.byte_size IS NOT OLD.byte_size OR NEW.width IS NOT OLD.width
  OR NEW.height IS NOT OLD.height OR NEW.checksum_sha256 IS NOT OLD.checksum_sha256
  OR NEW.created_at IS NOT OLD.created_at
) OR (
  NEW.reconciliation_after IS NOT OLD.reconciliation_after AND NOT (
    OLD.state = 'reserved' AND NEW.state = 'reserved'
    AND NEW.accepted_at IS OLD.accepted_at
    AND NEW.reconciliation_after IS NOT NULL
    AND (OLD.reconciliation_after IS NULL OR NEW.reconciliation_after > OLD.reconciliation_after)
  )
) OR (
  NEW.state IS NOT OLD.state AND NOT (
    (OLD.state = 'reserved' AND NEW.state = 'accepted' AND NEW.accepted_at IS NOT NULL)
    OR (OLD.state = 'reserved' AND NEW.state = 'abandoned' AND NEW.accepted_at IS NULL)
  )
) OR (
  NEW.state IS OLD.state AND NEW.accepted_at IS NOT OLD.accepted_at
)
BEGIN
  SELECT RAISE(ABORT, 'illegal proof object transition');
END;

INSERT INTO command_guard(ok,code) SELECT 0,'service_unavailable' WHERE EXISTS(SELECT 1 FROM pragma_foreign_key_check);

DROP TABLE rf_receipt_stage_payment_attempts;

DROP TABLE rf_receipt_stage_payment_provider_callbacks;

DROP TABLE rf_receipt_stage_proof_objects;
