-- Agent A source-only native D1 business schema.
-- SQLite representation of the PG 0001 core model. No remote migration is applied.
-- Timestamps are UTC epoch milliseconds; JSON snapshots are text; money is integer piastres.

CREATE TABLE customers (
  id TEXT PRIMARY KEY,
  primary_mobile_e164 TEXT NOT NULL UNIQUE
    CHECK (
      length(primary_mobile_e164) = 13 AND primary_mobile_e164 GLOB '+20*'
      AND substr(primary_mobile_e164, 4, 2) IN ('10', '11', '12', '15')
      AND substr(primary_mobile_e164, 4) NOT GLOB '*[^0-9]*'
    ),
  latest_name TEXT NOT NULL,
  latest_email TEXT,
  first_activity_at INTEGER NOT NULL CHECK (first_activity_at BETWEEN 0 AND 9007199254740991),
  last_activity_at INTEGER NOT NULL CHECK (last_activity_at BETWEEN 0 AND 9007199254740991)
) STRICT;

CREATE TABLE orders (
  id TEXT PRIMARY KEY,
  public_reference TEXT NOT NULL UNIQUE,
  customer_id TEXT NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
  status TEXT NOT NULL DEFAULT 'new'
    CHECK (status IN ('new', 'contacted', 'confirmed', 'completed', 'cancelled')),
  payment_method TEXT NOT NULL CHECK (payment_method IN ('cod', 'instapay', 'card')),
  payment_state TEXT NOT NULL,
  catalog_version TEXT NOT NULL,
  subtotal_piastres INTEGER NOT NULL
    CHECK (subtotal_piastres BETWEEN 0 AND 9007199254740991),
  delivery_fee_piastres INTEGER NOT NULL DEFAULT 100000
    CHECK (delivery_fee_piastres = 100000),
  total_piastres INTEGER NOT NULL
    CHECK (total_piastres BETWEEN 0 AND 9007199254740991
      AND total_piastres = subtotal_piastres + delivery_fee_piastres),
  contact_snapshot TEXT NOT NULL CHECK (json_valid(contact_snapshot) AND json_type(contact_snapshot) = 'object'),
  delivery_snapshot TEXT NOT NULL CHECK (json_valid(delivery_snapshot) AND json_type(delivery_snapshot) = 'object'),
  revision INTEGER NOT NULL DEFAULT 0
    CHECK (revision BETWEEN 0 AND 9007199254740991),
  created_at INTEGER NOT NULL CHECK (created_at BETWEEN 0 AND 9007199254740991),
  updated_at INTEGER NOT NULL CHECK (updated_at BETWEEN 0 AND 9007199254740991),
  CHECK (
    (payment_method = 'cod' AND payment_state IN ('pay_on_delivery', 'paid')) OR
    (payment_method = 'instapay' AND payment_state IN ('awaiting_proof', 'proof_reserved', 'awaiting_manual_check', 'paid', 'rejected')) OR
    (payment_method = 'card' AND payment_state IN ('gateway_initializing', 'awaiting_gateway', 'gateway_unknown', 'paid', 'failed', 'expired', 'voided', 'refunded'))
  )
) STRICT;

CREATE INDEX orders_customer_created_at_idx ON orders(customer_id, created_at DESC, id DESC);
CREATE INDEX orders_status_created_at_idx ON orders(status, created_at DESC, id DESC);

CREATE TABLE order_lines (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
  product_id TEXT NOT NULL,
  variant_id TEXT NOT NULL,
  product_label TEXT NOT NULL,
  variant_label TEXT NOT NULL,
  unit_price_piastres INTEGER NOT NULL
    CHECK (unit_price_piastres BETWEEN 0 AND 9007199254740991),
  quantity INTEGER NOT NULL CHECK (quantity BETWEEN 1 AND 20),
  catalog_version TEXT NOT NULL CHECK (length(catalog_version) BETWEEN 1 AND 64),
  created_at INTEGER NOT NULL CHECK (created_at BETWEEN 0 AND 9007199254740991)
) STRICT;

CREATE INDEX order_lines_order_id_idx ON order_lines(order_id, created_at, id);
CREATE UNIQUE INDEX order_lines_order_product_variant_unique
  ON order_lines(order_id, product_id, variant_id);

CREATE TABLE order_events (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
  event_type TEXT NOT NULL,
  actor_id TEXT,
  request_id TEXT NOT NULL,
  safe_note TEXT,
  created_at INTEGER NOT NULL CHECK (created_at BETWEEN 0 AND 9007199254740991)
) STRICT;

CREATE INDEX order_events_order_created_at_idx ON order_events(order_id, created_at DESC, id DESC);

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
  receipt_delivery_mode TEXT NOT NULL DEFAULT 'private' CHECK (receipt_delivery_mode = 'private'),
  created_at INTEGER NOT NULL CHECK (created_at BETWEEN 0 AND 9007199254740991),
  updated_at INTEGER NOT NULL CHECK (updated_at BETWEEN 0 AND 9007199254740991),
  CHECK (
    (method = 'cod' AND state IN ('pay_on_delivery', 'paid')) OR
    (method = 'instapay' AND state IN ('awaiting_proof', 'proof_reserved', 'awaiting_manual_check', 'paid', 'rejected')) OR
    (method = 'card' AND state IN ('gateway_initializing', 'awaiting_gateway', 'gateway_unknown', 'paid', 'failed', 'expired', 'voided', 'refunded'))
  )
) STRICT;

CREATE INDEX payment_attempts_order_id_idx ON payment_attempts(order_id);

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

CREATE UNIQUE INDEX payment_callbacks_provider_event_unique
  ON payment_provider_callbacks(provider, provider_event_id) WHERE provider_event_id IS NOT NULL;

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
  accepted_at INTEGER CHECK (accepted_at IS NULL OR accepted_at BETWEEN 0 AND 9007199254740991),
  CHECK ((state = 'accepted') = (accepted_at IS NOT NULL)),
  CHECK (width * height <= 12000000)
) STRICT;

CREATE UNIQUE INDEX proof_objects_one_accepted_per_attempt
  ON proof_objects(payment_attempt_id) WHERE state = 'accepted';

CREATE TABLE consultation_requests (
  id TEXT PRIMARY KEY,
  public_reference TEXT NOT NULL UNIQUE,
  customer_id TEXT REFERENCES customers(id) ON DELETE RESTRICT,
  source TEXT NOT NULL,
  product_context TEXT CHECK (
    product_context IS NULL OR (json_valid(product_context) AND json_type(product_context) = 'object')
  ),
  submitted_contact_snapshot TEXT NOT NULL
    CHECK (json_valid(submitted_contact_snapshot) AND json_type(submitted_contact_snapshot) = 'object'),
  lifecycle TEXT NOT NULL DEFAULT 'requested'
    CHECK (lifecycle IN ('requested', 'contacting', 'follow_up', 'booked', 'completed', 'closed_won', 'closed_lost')),
  follow_up_at INTEGER CHECK (follow_up_at IS NULL OR follow_up_at BETWEEN 0 AND 9007199254740991),
  revision INTEGER NOT NULL DEFAULT 0 CHECK (revision BETWEEN 0 AND 9007199254740991),
  created_at INTEGER NOT NULL CHECK (created_at BETWEEN 0 AND 9007199254740991),
  updated_at INTEGER NOT NULL CHECK (updated_at BETWEEN 0 AND 9007199254740991)
) STRICT;

CREATE INDEX consultation_requests_customer_created_at_idx
  ON consultation_requests(customer_id, created_at DESC, id DESC);
CREATE INDEX consultation_requests_created_at_idx ON consultation_requests(created_at DESC, id DESC);

CREATE TABLE consultation_appointments (
  id TEXT PRIMARY KEY,
  consultation_request_id TEXT NOT NULL REFERENCES consultation_requests(id) ON DELETE RESTRICT,
  starts_at INTEGER NOT NULL CHECK (starts_at BETWEEN 0 AND 9007199254740991),
  ends_at INTEGER CHECK (ends_at IS NULL OR ends_at BETWEEN 0 AND 9007199254740991),
  state TEXT NOT NULL DEFAULT 'active' CHECK (state IN ('active', 'cancelled')),
  booked_actor_id TEXT NOT NULL,
  created_at INTEGER NOT NULL CHECK (created_at BETWEEN 0 AND 9007199254740991),
  CHECK (ends_at IS NULL OR ends_at > starts_at)
) STRICT;

CREATE UNIQUE INDEX consultation_appointments_one_active_per_request
  ON consultation_appointments(consultation_request_id) WHERE state = 'active';

CREATE TABLE consultation_activities (
  id TEXT PRIMARY KEY,
  consultation_request_id TEXT NOT NULL REFERENCES consultation_requests(id) ON DELETE RESTRICT,
  action TEXT NOT NULL,
  actor_id TEXT,
  request_id TEXT NOT NULL,
  safe_note TEXT,
  created_at INTEGER NOT NULL CHECK (created_at BETWEEN 0 AND 9007199254740991)
) STRICT;

CREATE INDEX consultation_activities_request_created_at_idx
  ON consultation_activities(consultation_request_id, created_at, id);

CREATE TABLE phone_list_subscribers (
  id TEXT PRIMARY KEY,
  primary_mobile_e164 TEXT NOT NULL UNIQUE
    CHECK (
      length(primary_mobile_e164) = 13 AND primary_mobile_e164 GLOB '+20*'
      AND substr(primary_mobile_e164, 4, 2) IN ('10', '11', '12', '15')
      AND substr(primary_mobile_e164, 4) NOT GLOB '*[^0-9]*'
    ),
  first_submitted_at INTEGER NOT NULL CHECK (first_submitted_at BETWEEN 0 AND 9007199254740991),
  last_submitted_at INTEGER NOT NULL CHECK (last_submitted_at BETWEEN 0 AND 9007199254740991),
  submit_count INTEGER NOT NULL DEFAULT 1 CHECK (submit_count BETWEEN 1 AND 9007199254740991),
  source TEXT NOT NULL,
  displayed_copy_version TEXT NOT NULL
) STRICT;

CREATE INDEX phone_list_subscribers_last_submitted_idx
  ON phone_list_subscribers(last_submitted_at DESC, id DESC);

CREATE TABLE audit_events (
  id TEXT PRIMARY KEY,
  actor_id TEXT,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT,
  request_id TEXT NOT NULL,
  safe_metadata TEXT NOT NULL DEFAULT '{}'
    CHECK (json_valid(safe_metadata) AND json_type(safe_metadata) = 'object'),
  created_at INTEGER NOT NULL CHECK (created_at BETWEEN 0 AND 9007199254740991)
) STRICT;

CREATE INDEX audit_events_entity_created_at_idx
  ON audit_events(entity_type, entity_id, created_at, id);

CREATE TABLE idempotency_keys (
  id TEXT PRIMARY KEY,
  scope TEXT NOT NULL,
  route TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  request_fingerprint TEXT NOT NULL,
  safe_response_reference TEXT,
  expires_at INTEGER NOT NULL CHECK (expires_at BETWEEN 0 AND 9007199254740991),
  created_at INTEGER NOT NULL CHECK (created_at BETWEEN 0 AND 9007199254740991),
  UNIQUE (scope, route, idempotency_key)
) STRICT;

-- Internal SQL assertion sink. A command inserts a failing row only when a
-- required postcondition is absent; the CHECK rolls back the whole D1 batch.
-- It is never exposed as a business table or used to store request data.
CREATE TABLE command_guard (
  ok INTEGER NOT NULL CHECK (ok = 1),
  code TEXT NOT NULL
) STRICT;

CREATE TRIGGER command_guard_reject
BEFORE INSERT ON command_guard FOR EACH ROW WHEN NEW.ok = 0
BEGIN
  SELECT RAISE(ABORT, 'D1_COMMAND_GUARD:' || NEW.code);
END;
