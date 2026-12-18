/** Exact local workerd sqlite_master deltas measured after each pinned migration. No customer data. */
export const NATIVE_SCHEMA_DELTAS = [
  {
    "remove": [],
    "put": [
      {
        "type": "index",
        "name": "audit_events_entity_created_at_idx",
        "tbl_name": "audit_events",
        "sql": "CREATE INDEX audit_events_entity_created_at_idx\n  ON audit_events(entity_type, entity_id, created_at, id)"
      },
      {
        "type": "index",
        "name": "consultation_activities_request_created_at_idx",
        "tbl_name": "consultation_activities",
        "sql": "CREATE INDEX consultation_activities_request_created_at_idx\n  ON consultation_activities(consultation_request_id, created_at, id)"
      },
      {
        "type": "index",
        "name": "consultation_appointments_one_active_per_request",
        "tbl_name": "consultation_appointments",
        "sql": "CREATE UNIQUE INDEX consultation_appointments_one_active_per_request\n  ON consultation_appointments(consultation_request_id) WHERE state = 'active'"
      },
      {
        "type": "index",
        "name": "consultation_requests_created_at_idx",
        "tbl_name": "consultation_requests",
        "sql": "CREATE INDEX consultation_requests_created_at_idx ON consultation_requests(created_at DESC, id DESC)"
      },
      {
        "type": "index",
        "name": "consultation_requests_customer_created_at_idx",
        "tbl_name": "consultation_requests",
        "sql": "CREATE INDEX consultation_requests_customer_created_at_idx\n  ON consultation_requests(customer_id, created_at DESC, id DESC)"
      },
      {
        "type": "index",
        "name": "order_events_order_created_at_idx",
        "tbl_name": "order_events",
        "sql": "CREATE INDEX order_events_order_created_at_idx ON order_events(order_id, created_at DESC, id DESC)"
      },
      {
        "type": "index",
        "name": "order_lines_order_id_idx",
        "tbl_name": "order_lines",
        "sql": "CREATE INDEX order_lines_order_id_idx ON order_lines(order_id, created_at, id)"
      },
      {
        "type": "index",
        "name": "order_lines_order_product_variant_unique",
        "tbl_name": "order_lines",
        "sql": "CREATE UNIQUE INDEX order_lines_order_product_variant_unique\n  ON order_lines(order_id, product_id, variant_id)"
      },
      {
        "type": "index",
        "name": "orders_customer_created_at_idx",
        "tbl_name": "orders",
        "sql": "CREATE INDEX orders_customer_created_at_idx ON orders(customer_id, created_at DESC, id DESC)"
      },
      {
        "type": "index",
        "name": "orders_status_created_at_idx",
        "tbl_name": "orders",
        "sql": "CREATE INDEX orders_status_created_at_idx ON orders(status, created_at DESC, id DESC)"
      },
      {
        "type": "index",
        "name": "payment_attempts_order_id_idx",
        "tbl_name": "payment_attempts",
        "sql": "CREATE INDEX payment_attempts_order_id_idx ON payment_attempts(order_id)"
      },
      {
        "type": "index",
        "name": "payment_callbacks_provider_event_unique",
        "tbl_name": "payment_provider_callbacks",
        "sql": "CREATE UNIQUE INDEX payment_callbacks_provider_event_unique\n  ON payment_provider_callbacks(provider, provider_event_id) WHERE provider_event_id IS NOT NULL"
      },
      {
        "type": "index",
        "name": "phone_list_subscribers_last_submitted_idx",
        "tbl_name": "phone_list_subscribers",
        "sql": "CREATE INDEX phone_list_subscribers_last_submitted_idx\n  ON phone_list_subscribers(last_submitted_at DESC, id DESC)"
      },
      {
        "type": "index",
        "name": "proof_objects_one_accepted_per_attempt",
        "tbl_name": "proof_objects",
        "sql": "CREATE UNIQUE INDEX proof_objects_one_accepted_per_attempt\n  ON proof_objects(payment_attempt_id) WHERE state = 'accepted'"
      },
      {
        "type": "table",
        "name": "audit_events",
        "tbl_name": "audit_events",
        "sql": "CREATE TABLE audit_events (\n  id TEXT PRIMARY KEY,\n  actor_id TEXT,\n  action TEXT NOT NULL,\n  entity_type TEXT NOT NULL,\n  entity_id TEXT,\n  request_id TEXT NOT NULL,\n  safe_metadata TEXT NOT NULL DEFAULT '{}'\n    CHECK (json_valid(safe_metadata) AND json_type(safe_metadata) = 'object'),\n  created_at INTEGER NOT NULL CHECK (created_at BETWEEN 0 AND 9007199254740991)\n) STRICT"
      },
      {
        "type": "table",
        "name": "command_guard",
        "tbl_name": "command_guard",
        "sql": "CREATE TABLE command_guard (\n  ok INTEGER NOT NULL CHECK (ok = 1),\n  code TEXT NOT NULL\n) STRICT"
      },
      {
        "type": "table",
        "name": "consultation_activities",
        "tbl_name": "consultation_activities",
        "sql": "CREATE TABLE consultation_activities (\n  id TEXT PRIMARY KEY,\n  consultation_request_id TEXT NOT NULL REFERENCES consultation_requests(id) ON DELETE RESTRICT,\n  action TEXT NOT NULL,\n  actor_id TEXT,\n  request_id TEXT NOT NULL,\n  safe_note TEXT,\n  created_at INTEGER NOT NULL CHECK (created_at BETWEEN 0 AND 9007199254740991)\n) STRICT"
      },
      {
        "type": "table",
        "name": "consultation_appointments",
        "tbl_name": "consultation_appointments",
        "sql": "CREATE TABLE consultation_appointments (\n  id TEXT PRIMARY KEY,\n  consultation_request_id TEXT NOT NULL REFERENCES consultation_requests(id) ON DELETE RESTRICT,\n  starts_at INTEGER NOT NULL CHECK (starts_at BETWEEN 0 AND 9007199254740991),\n  ends_at INTEGER CHECK (ends_at IS NULL OR ends_at BETWEEN 0 AND 9007199254740991),\n  state TEXT NOT NULL DEFAULT 'active' CHECK (state IN ('active', 'cancelled')),\n  booked_actor_id TEXT NOT NULL,\n  created_at INTEGER NOT NULL CHECK (created_at BETWEEN 0 AND 9007199254740991),\n  CHECK (ends_at IS NULL OR ends_at > starts_at)\n) STRICT"
      },
      {
        "type": "table",
        "name": "consultation_requests",
        "tbl_name": "consultation_requests",
        "sql": "CREATE TABLE consultation_requests (\n  id TEXT PRIMARY KEY,\n  public_reference TEXT NOT NULL UNIQUE,\n  customer_id TEXT REFERENCES customers(id) ON DELETE RESTRICT,\n  source TEXT NOT NULL,\n  product_context TEXT CHECK (\n    product_context IS NULL OR (json_valid(product_context) AND json_type(product_context) = 'object')\n  ),\n  submitted_contact_snapshot TEXT NOT NULL\n    CHECK (json_valid(submitted_contact_snapshot) AND json_type(submitted_contact_snapshot) = 'object'),\n  lifecycle TEXT NOT NULL DEFAULT 'requested'\n    CHECK (lifecycle IN ('requested', 'contacting', 'follow_up', 'booked', 'completed', 'closed_won', 'closed_lost')),\n  follow_up_at INTEGER CHECK (follow_up_at IS NULL OR follow_up_at BETWEEN 0 AND 9007199254740991),\n  revision INTEGER NOT NULL DEFAULT 0 CHECK (revision BETWEEN 0 AND 9007199254740991),\n  created_at INTEGER NOT NULL CHECK (created_at BETWEEN 0 AND 9007199254740991),\n  updated_at INTEGER NOT NULL CHECK (updated_at BETWEEN 0 AND 9007199254740991)\n) STRICT"
      },
      {
        "type": "table",
        "name": "customers",
        "tbl_name": "customers",
        "sql": "CREATE TABLE customers (\n  id TEXT PRIMARY KEY,\n  primary_mobile_e164 TEXT NOT NULL UNIQUE\n    CHECK (\n      length(primary_mobile_e164) = 13 AND primary_mobile_e164 GLOB '+20*'\n      AND substr(primary_mobile_e164, 4, 2) IN ('10', '11', '12', '15')\n      AND substr(primary_mobile_e164, 4) NOT GLOB '*[^0-9]*'\n    ),\n  latest_name TEXT NOT NULL,\n  latest_email TEXT,\n  first_activity_at INTEGER NOT NULL CHECK (first_activity_at BETWEEN 0 AND 9007199254740991),\n  last_activity_at INTEGER NOT NULL CHECK (last_activity_at BETWEEN 0 AND 9007199254740991)\n) STRICT"
      },
      {
        "type": "table",
        "name": "idempotency_keys",
        "tbl_name": "idempotency_keys",
        "sql": "CREATE TABLE idempotency_keys (\n  id TEXT PRIMARY KEY,\n  scope TEXT NOT NULL,\n  route TEXT NOT NULL,\n  idempotency_key TEXT NOT NULL,\n  request_fingerprint TEXT NOT NULL,\n  safe_response_reference TEXT,\n  expires_at INTEGER NOT NULL CHECK (expires_at BETWEEN 0 AND 9007199254740991),\n  created_at INTEGER NOT NULL CHECK (created_at BETWEEN 0 AND 9007199254740991),\n  UNIQUE (scope, route, idempotency_key)\n) STRICT"
      },
      {
        "type": "table",
        "name": "order_events",
        "tbl_name": "order_events",
        "sql": "CREATE TABLE order_events (\n  id TEXT PRIMARY KEY,\n  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,\n  event_type TEXT NOT NULL,\n  actor_id TEXT,\n  request_id TEXT NOT NULL,\n  safe_note TEXT,\n  created_at INTEGER NOT NULL CHECK (created_at BETWEEN 0 AND 9007199254740991)\n) STRICT"
      },
      {
        "type": "table",
        "name": "order_lines",
        "tbl_name": "order_lines",
        "sql": "CREATE TABLE order_lines (\n  id TEXT PRIMARY KEY,\n  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,\n  product_id TEXT NOT NULL,\n  variant_id TEXT NOT NULL,\n  product_label TEXT NOT NULL,\n  variant_label TEXT NOT NULL,\n  unit_price_piastres INTEGER NOT NULL\n    CHECK (unit_price_piastres BETWEEN 0 AND 9007199254740991),\n  quantity INTEGER NOT NULL CHECK (quantity BETWEEN 1 AND 20),\n  catalog_version TEXT NOT NULL CHECK (length(catalog_version) BETWEEN 1 AND 64),\n  created_at INTEGER NOT NULL CHECK (created_at BETWEEN 0 AND 9007199254740991)\n) STRICT"
      },
      {
        "type": "table",
        "name": "orders",
        "tbl_name": "orders",
        "sql": "CREATE TABLE orders (\n  id TEXT PRIMARY KEY,\n  public_reference TEXT NOT NULL UNIQUE,\n  customer_id TEXT NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,\n  status TEXT NOT NULL DEFAULT 'new'\n    CHECK (status IN ('new', 'contacted', 'confirmed', 'completed', 'cancelled')),\n  payment_method TEXT NOT NULL CHECK (payment_method IN ('cod', 'instapay', 'card')),\n  payment_state TEXT NOT NULL,\n  catalog_version TEXT NOT NULL,\n  subtotal_piastres INTEGER NOT NULL\n    CHECK (subtotal_piastres BETWEEN 0 AND 9007199254740991),\n  delivery_fee_piastres INTEGER NOT NULL DEFAULT 100000\n    CHECK (delivery_fee_piastres = 100000),\n  total_piastres INTEGER NOT NULL\n    CHECK (total_piastres BETWEEN 0 AND 9007199254740991\n      AND total_piastres = subtotal_piastres + delivery_fee_piastres),\n  contact_snapshot TEXT NOT NULL CHECK (json_valid(contact_snapshot) AND json_type(contact_snapshot) = 'object'),\n  delivery_snapshot TEXT NOT NULL CHECK (json_valid(delivery_snapshot) AND json_type(delivery_snapshot) = 'object'),\n  revision INTEGER NOT NULL DEFAULT 0\n    CHECK (revision BETWEEN 0 AND 9007199254740991),\n  created_at INTEGER NOT NULL CHECK (created_at BETWEEN 0 AND 9007199254740991),\n  updated_at INTEGER NOT NULL CHECK (updated_at BETWEEN 0 AND 9007199254740991),\n  CHECK (\n    (payment_method = 'cod' AND payment_state IN ('pay_on_delivery', 'paid')) OR\n    (payment_method = 'instapay' AND payment_state IN ('awaiting_proof', 'proof_reserved', 'awaiting_manual_check', 'paid', 'rejected')) OR\n    (payment_method = 'card' AND payment_state IN ('gateway_initializing', 'awaiting_gateway', 'gateway_unknown', 'paid', 'failed', 'expired', 'voided', 'refunded'))\n  )\n) STRICT"
      },
      {
        "type": "table",
        "name": "payment_attempts",
        "tbl_name": "payment_attempts",
        "sql": "CREATE TABLE payment_attempts (\n  id TEXT PRIMARY KEY,\n  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,\n  method TEXT NOT NULL CHECK (method IN ('cod', 'instapay', 'card')),\n  amount_piastres INTEGER NOT NULL\n    CHECK (amount_piastres BETWEEN 0 AND 9007199254740991),\n  currency TEXT NOT NULL DEFAULT 'EGP' CHECK (currency = 'EGP'),\n  state TEXT NOT NULL,\n  manual_reference TEXT UNIQUE,\n  merchant_reference TEXT UNIQUE,\n  provider_order_id TEXT UNIQUE,\n  provider_intention_id TEXT UNIQUE,\n  provider_transaction_id TEXT UNIQUE,\n  capability_version INTEGER NOT NULL DEFAULT 0\n    CHECK (capability_version BETWEEN 0 AND 9007199254740991),\n  capability_expires_at INTEGER CHECK (capability_expires_at IS NULL OR capability_expires_at BETWEEN 0 AND 9007199254740991),\n  capability_consumed_at INTEGER CHECK (capability_consumed_at IS NULL OR capability_consumed_at BETWEEN 0 AND 9007199254740991),\n  provider_status TEXT,\n  -- A1 is the private-proof profile. A2 adds the Telegram profile by a forward migration.\n  receipt_delivery_mode TEXT NOT NULL DEFAULT 'private' CHECK (receipt_delivery_mode = 'private'),\n  created_at INTEGER NOT NULL CHECK (created_at BETWEEN 0 AND 9007199254740991),\n  updated_at INTEGER NOT NULL CHECK (updated_at BETWEEN 0 AND 9007199254740991),\n  CHECK (\n    (method = 'cod' AND state IN ('pay_on_delivery', 'paid')) OR\n    (method = 'instapay' AND state IN ('awaiting_proof', 'proof_reserved', 'awaiting_manual_check', 'paid', 'rejected')) OR\n    (method = 'card' AND state IN ('gateway_initializing', 'awaiting_gateway', 'gateway_unknown', 'paid', 'failed', 'expired', 'voided', 'refunded'))\n  )\n) STRICT"
      },
      {
        "type": "table",
        "name": "payment_provider_callbacks",
        "tbl_name": "payment_provider_callbacks",
        "sql": "CREATE TABLE payment_provider_callbacks (\n  id TEXT PRIMARY KEY,\n  provider TEXT NOT NULL CHECK (provider = 'paymob'),\n  provider_event_id TEXT,\n  payment_attempt_id TEXT REFERENCES payment_attempts(id) ON DELETE RESTRICT,\n  payload_digest TEXT NOT NULL CHECK (\n    length(payload_digest) = 64 AND payload_digest NOT GLOB '*[^0-9a-f]*'\n  ),\n  hmac_verified INTEGER NOT NULL CHECK (hmac_verified IN (0, 1)),\n  decision_code TEXT NOT NULL,\n  created_at INTEGER NOT NULL CHECK (created_at BETWEEN 0 AND 9007199254740991)\n) STRICT"
      },
      {
        "type": "table",
        "name": "phone_list_subscribers",
        "tbl_name": "phone_list_subscribers",
        "sql": "CREATE TABLE phone_list_subscribers (\n  id TEXT PRIMARY KEY,\n  primary_mobile_e164 TEXT NOT NULL UNIQUE\n    CHECK (\n      length(primary_mobile_e164) = 13 AND primary_mobile_e164 GLOB '+20*'\n      AND substr(primary_mobile_e164, 4, 2) IN ('10', '11', '12', '15')\n      AND substr(primary_mobile_e164, 4) NOT GLOB '*[^0-9]*'\n    ),\n  first_submitted_at INTEGER NOT NULL CHECK (first_submitted_at BETWEEN 0 AND 9007199254740991),\n  last_submitted_at INTEGER NOT NULL CHECK (last_submitted_at BETWEEN 0 AND 9007199254740991),\n  submit_count INTEGER NOT NULL DEFAULT 1 CHECK (submit_count BETWEEN 1 AND 9007199254740991),\n  source TEXT NOT NULL,\n  displayed_copy_version TEXT NOT NULL\n) STRICT"
      },
      {
        "type": "table",
        "name": "proof_objects",
        "tbl_name": "proof_objects",
        "sql": "CREATE TABLE proof_objects (\n  id TEXT PRIMARY KEY,\n  payment_attempt_id TEXT NOT NULL REFERENCES payment_attempts(id) ON DELETE RESTRICT,\n  object_key TEXT NOT NULL UNIQUE,\n  media_type TEXT NOT NULL CHECK (media_type IN ('image/jpeg', 'image/png', 'image/webp')),\n  byte_size INTEGER NOT NULL CHECK (byte_size > 0 AND byte_size <= 2097152),\n  width INTEGER NOT NULL CHECK (width BETWEEN 1 AND 4096),\n  height INTEGER NOT NULL CHECK (height BETWEEN 1 AND 4096),\n  checksum_sha256 TEXT NOT NULL CHECK (length(checksum_sha256) = 64 AND checksum_sha256 NOT GLOB '*[^0-9a-f]*'),\n  state TEXT NOT NULL CHECK (state IN ('reserved', 'accepted', 'abandoned')),\n  created_at INTEGER NOT NULL CHECK (created_at BETWEEN 0 AND 9007199254740991),\n  accepted_at INTEGER CHECK (accepted_at IS NULL OR accepted_at BETWEEN 0 AND 9007199254740991),\n  CHECK ((state = 'accepted') = (accepted_at IS NOT NULL)),\n  CHECK (width * height <= 12000000)\n) STRICT"
      },
      {
        "type": "trigger",
        "name": "command_guard_reject",
        "tbl_name": "command_guard",
        "sql": "CREATE TRIGGER command_guard_reject\nBEFORE INSERT ON command_guard FOR EACH ROW WHEN NEW.ok = 0\nBEGIN\n  SELECT RAISE(ABORT, 'D1_COMMAND_GUARD:' || NEW.code);\nEND"
      }
    ]
  },
  {
    "remove": [],
    "put": [
      {
        "type": "trigger",
        "name": "audit_events_append_only_delete",
        "tbl_name": "audit_events",
        "sql": "CREATE TRIGGER audit_events_append_only_delete\nBEFORE DELETE ON audit_events FOR EACH ROW\nBEGIN SELECT RAISE(ABORT, 'audit events are append-only'); END"
      },
      {
        "type": "trigger",
        "name": "audit_events_append_only_update",
        "tbl_name": "audit_events",
        "sql": "CREATE TRIGGER audit_events_append_only_update\nBEFORE UPDATE ON audit_events FOR EACH ROW\nBEGIN SELECT RAISE(ABORT, 'audit events are append-only'); END"
      },
      {
        "type": "trigger",
        "name": "consultation_activities_append_only_delete",
        "tbl_name": "consultation_activities",
        "sql": "CREATE TRIGGER consultation_activities_append_only_delete\nBEFORE DELETE ON consultation_activities FOR EACH ROW\nBEGIN SELECT RAISE(ABORT, 'consultation activities are append-only'); END"
      },
      {
        "type": "trigger",
        "name": "consultation_activities_append_only_update",
        "tbl_name": "consultation_activities",
        "sql": "CREATE TRIGGER consultation_activities_append_only_update\nBEFORE UPDATE ON consultation_activities FOR EACH ROW\nBEGIN SELECT RAISE(ABORT, 'consultation activities are append-only'); END"
      },
      {
        "type": "trigger",
        "name": "consultation_booking_requires_appointment",
        "tbl_name": "consultation_requests",
        "sql": "CREATE TRIGGER consultation_booking_requires_appointment\nBEFORE UPDATE OF lifecycle ON consultation_requests FOR EACH ROW\nWHEN NEW.lifecycle = 'booked' AND OLD.lifecycle IS NOT 'booked' AND NOT EXISTS (\n  SELECT 1 FROM consultation_appointments\n  WHERE consultation_request_id = NEW.id AND state = 'active'\n)\nBEGIN\n  SELECT RAISE(ABORT, 'booked consultation requires an active appointment');\nEND"
      },
      {
        "type": "trigger",
        "name": "consultation_snapshot_immutable",
        "tbl_name": "consultation_requests",
        "sql": "CREATE TRIGGER consultation_snapshot_immutable\nBEFORE UPDATE ON consultation_requests FOR EACH ROW\nWHEN NEW.public_reference IS NOT OLD.public_reference\n  OR NEW.customer_id IS NOT OLD.customer_id OR NEW.source IS NOT OLD.source\n  OR NEW.product_context IS NOT OLD.product_context\n  OR NEW.submitted_contact_snapshot IS NOT OLD.submitted_contact_snapshot\nBEGIN\n  SELECT RAISE(ABORT, 'consultation snapshot is immutable');\nEND"
      },
      {
        "type": "trigger",
        "name": "idempotency_keys_append_only_delete",
        "tbl_name": "idempotency_keys",
        "sql": "CREATE TRIGGER idempotency_keys_append_only_delete\nBEFORE DELETE ON idempotency_keys FOR EACH ROW\nBEGIN SELECT RAISE(ABORT, 'idempotency keys are append-only'); END"
      },
      {
        "type": "trigger",
        "name": "idempotency_keys_append_only_update",
        "tbl_name": "idempotency_keys",
        "sql": "CREATE TRIGGER idempotency_keys_append_only_update\nBEFORE UPDATE ON idempotency_keys FOR EACH ROW\nBEGIN SELECT RAISE(ABORT, 'idempotency keys are append-only'); END"
      },
      {
        "type": "trigger",
        "name": "order_events_append_only_delete",
        "tbl_name": "order_events",
        "sql": "CREATE TRIGGER order_events_append_only_delete\nBEFORE DELETE ON order_events FOR EACH ROW\nBEGIN SELECT RAISE(ABORT, 'order_events is append-only'); END"
      },
      {
        "type": "trigger",
        "name": "order_events_append_only_update",
        "tbl_name": "order_events",
        "sql": "CREATE TRIGGER order_events_append_only_update\nBEFORE UPDATE ON order_events FOR EACH ROW\nBEGIN SELECT RAISE(ABORT, 'order_events is append-only'); END"
      },
      {
        "type": "trigger",
        "name": "order_lines_append_only_delete",
        "tbl_name": "order_lines",
        "sql": "CREATE TRIGGER order_lines_append_only_delete\nBEFORE DELETE ON order_lines FOR EACH ROW\nBEGIN SELECT RAISE(ABORT, 'order_lines is append-only'); END"
      },
      {
        "type": "trigger",
        "name": "order_lines_append_only_update",
        "tbl_name": "order_lines",
        "sql": "CREATE TRIGGER order_lines_append_only_update\nBEFORE UPDATE ON order_lines FOR EACH ROW\nBEGIN SELECT RAISE(ABORT, 'order_lines is append-only'); END"
      },
      {
        "type": "trigger",
        "name": "orders_payment_transition_legal",
        "tbl_name": "orders",
        "sql": "CREATE TRIGGER orders_payment_transition_legal\nBEFORE UPDATE OF payment_state ON orders FOR EACH ROW\nWHEN NEW.payment_state IS NOT OLD.payment_state AND NOT (\n  (OLD.payment_method = 'cod' AND OLD.payment_state = 'pay_on_delivery' AND NEW.payment_state = 'paid') OR\n  (OLD.payment_method = 'instapay' AND OLD.payment_state = 'awaiting_proof' AND NEW.payment_state = 'proof_reserved') OR\n  (OLD.payment_method = 'instapay' AND OLD.payment_state = 'proof_reserved' AND NEW.payment_state IN ('awaiting_proof', 'awaiting_manual_check')) OR\n  (OLD.payment_method = 'instapay' AND OLD.payment_state = 'awaiting_manual_check' AND NEW.payment_state IN ('paid', 'rejected')) OR\n  (OLD.payment_method = 'card' AND OLD.payment_state = 'gateway_initializing' AND NEW.payment_state IN ('awaiting_gateway', 'gateway_unknown', 'failed')) OR\n  (OLD.payment_method = 'card' AND OLD.payment_state = 'gateway_unknown' AND NEW.payment_state IN ('awaiting_gateway', 'failed')) OR\n  (OLD.payment_method = 'card' AND OLD.payment_state = 'awaiting_gateway' AND NEW.payment_state IN ('paid', 'failed', 'expired', 'voided')) OR\n  (OLD.payment_method = 'card' AND OLD.payment_state = 'paid' AND NEW.payment_state = 'refunded')\n)\nBEGIN\n  SELECT RAISE(ABORT, 'illegal order payment transition');\nEND"
      },
      {
        "type": "trigger",
        "name": "orders_snapshot_immutable",
        "tbl_name": "orders",
        "sql": "CREATE TRIGGER orders_snapshot_immutable\nBEFORE UPDATE ON orders FOR EACH ROW\nWHEN NEW.public_reference IS NOT OLD.public_reference\n  OR NEW.customer_id IS NOT OLD.customer_id\n  OR NEW.payment_method IS NOT OLD.payment_method\n  OR NEW.catalog_version IS NOT OLD.catalog_version\n  OR NEW.subtotal_piastres IS NOT OLD.subtotal_piastres\n  OR NEW.delivery_fee_piastres IS NOT OLD.delivery_fee_piastres\n  OR NEW.total_piastres IS NOT OLD.total_piastres\n  OR NEW.contact_snapshot IS NOT OLD.contact_snapshot\n  OR NEW.delivery_snapshot IS NOT OLD.delivery_snapshot\nBEGIN\n  SELECT RAISE(ABORT, 'order snapshots are immutable');\nEND"
      },
      {
        "type": "trigger",
        "name": "orders_transition_legal",
        "tbl_name": "orders",
        "sql": "CREATE TRIGGER orders_transition_legal\nBEFORE UPDATE OF status ON orders FOR EACH ROW\nWHEN NEW.status IS NOT OLD.status AND NOT (\n  (OLD.status = 'new' AND NEW.status IN ('contacted', 'cancelled')) OR\n  (OLD.status = 'contacted' AND NEW.status IN ('confirmed', 'cancelled')) OR\n  (OLD.status = 'confirmed' AND NEW.status IN ('completed', 'cancelled'))\n)\nBEGIN\n  SELECT RAISE(ABORT, 'illegal order transition');\nEND"
      },
      {
        "type": "trigger",
        "name": "payment_attempts_correlation_immutable",
        "tbl_name": "payment_attempts",
        "sql": "CREATE TRIGGER payment_attempts_correlation_immutable\nBEFORE UPDATE ON payment_attempts FOR EACH ROW\nWHEN (\n  NEW.provider_order_id IS NOT OLD.provider_order_id\n    AND NOT (OLD.provider_order_id IS NULL AND NEW.provider_order_id IS NOT NULL)\n) OR (\n  NEW.provider_intention_id IS NOT OLD.provider_intention_id\n    AND NOT (OLD.provider_intention_id IS NULL AND NEW.provider_intention_id IS NOT NULL)\n) OR (\n  NEW.provider_transaction_id IS NOT OLD.provider_transaction_id\n    AND NOT (OLD.provider_transaction_id IS NULL AND NEW.provider_transaction_id IS NOT NULL)\n)\nBEGIN\n  SELECT RAISE(ABORT, 'payment correlation is immutable after binding');\nEND"
      },
      {
        "type": "trigger",
        "name": "payment_attempts_receipt_mode_immutable",
        "tbl_name": "payment_attempts",
        "sql": "CREATE TRIGGER payment_attempts_receipt_mode_immutable\nBEFORE UPDATE ON payment_attempts FOR EACH ROW\nWHEN NEW.receipt_delivery_mode IS NOT OLD.receipt_delivery_mode\nBEGIN\n  SELECT RAISE(ABORT, 'receipt delivery mode is immutable');\nEND"
      },
      {
        "type": "trigger",
        "name": "payment_attempts_transition_legal",
        "tbl_name": "payment_attempts",
        "sql": "CREATE TRIGGER payment_attempts_transition_legal\nBEFORE UPDATE ON payment_attempts FOR EACH ROW\nWHEN NEW.method IS NOT OLD.method OR (\n  NEW.state IS NOT OLD.state AND NOT (\n    (OLD.method = 'cod' AND OLD.state = 'pay_on_delivery' AND NEW.state = 'paid') OR\n    (OLD.method = 'instapay' AND OLD.state = 'awaiting_proof' AND NEW.state = 'proof_reserved') OR\n    (OLD.method = 'instapay' AND OLD.state = 'proof_reserved' AND NEW.state IN ('awaiting_proof', 'awaiting_manual_check')) OR\n    (OLD.method = 'instapay' AND OLD.state = 'awaiting_manual_check' AND NEW.state IN ('paid', 'rejected')) OR\n    (OLD.method = 'card' AND OLD.state = 'gateway_initializing' AND NEW.state IN ('awaiting_gateway', 'gateway_unknown', 'failed')) OR\n    (OLD.method = 'card' AND OLD.state = 'gateway_unknown' AND NEW.state IN ('awaiting_gateway', 'failed')) OR\n    (OLD.method = 'card' AND OLD.state = 'awaiting_gateway' AND NEW.state IN ('paid', 'failed', 'expired', 'voided')) OR\n    (OLD.method = 'card' AND OLD.state = 'paid' AND NEW.state = 'refunded')\n  )\n)\nBEGIN\n  SELECT RAISE(ABORT, 'illegal payment transition');\nEND"
      },
      {
        "type": "trigger",
        "name": "payment_callbacks_append_only_delete",
        "tbl_name": "payment_provider_callbacks",
        "sql": "CREATE TRIGGER payment_callbacks_append_only_delete\nBEFORE DELETE ON payment_provider_callbacks FOR EACH ROW\nBEGIN SELECT RAISE(ABORT, 'payment callbacks are append-only'); END"
      },
      {
        "type": "trigger",
        "name": "payment_callbacks_append_only_update",
        "tbl_name": "payment_provider_callbacks",
        "sql": "CREATE TRIGGER payment_callbacks_append_only_update\nBEFORE UPDATE ON payment_provider_callbacks FOR EACH ROW\nBEGIN SELECT RAISE(ABORT, 'payment callbacks are append-only'); END"
      },
      {
        "type": "trigger",
        "name": "phone_list_subscribers_count_monotonic",
        "tbl_name": "phone_list_subscribers",
        "sql": "CREATE TRIGGER phone_list_subscribers_count_monotonic\nBEFORE UPDATE OF submit_count ON phone_list_subscribers FOR EACH ROW\nWHEN NEW.submit_count <> OLD.submit_count + 1\nBEGIN\n  SELECT RAISE(ABORT, 'subscriber count must increase by one');\nEND"
      },
      {
        "type": "trigger",
        "name": "phone_list_subscribers_identity_immutable",
        "tbl_name": "phone_list_subscribers",
        "sql": "CREATE TRIGGER phone_list_subscribers_identity_immutable\nBEFORE UPDATE ON phone_list_subscribers FOR EACH ROW\nWHEN NEW.id IS NOT OLD.id OR NEW.primary_mobile_e164 IS NOT OLD.primary_mobile_e164\n  OR NEW.first_submitted_at IS NOT OLD.first_submitted_at\nBEGIN\n  SELECT RAISE(ABORT, 'subscriber identity is immutable');\nEND"
      },
      {
        "type": "trigger",
        "name": "proof_objects_accepted_immutable_delete",
        "tbl_name": "proof_objects",
        "sql": "CREATE TRIGGER proof_objects_accepted_immutable_delete\nBEFORE DELETE ON proof_objects FOR EACH ROW WHEN OLD.state = 'accepted'\nBEGIN SELECT RAISE(ABORT, 'accepted proof is immutable'); END"
      },
      {
        "type": "trigger",
        "name": "proof_objects_accepted_immutable_update",
        "tbl_name": "proof_objects",
        "sql": "CREATE TRIGGER proof_objects_accepted_immutable_update\nBEFORE UPDATE ON proof_objects FOR EACH ROW WHEN OLD.state = 'accepted'\nBEGIN SELECT RAISE(ABORT, 'accepted proof is immutable'); END"
      },
      {
        "type": "trigger",
        "name": "proof_objects_private_mode",
        "tbl_name": "proof_objects",
        "sql": "CREATE TRIGGER proof_objects_private_mode\nBEFORE INSERT ON proof_objects FOR EACH ROW\nWHEN NOT EXISTS (\n  SELECT 1 FROM payment_attempts\n  WHERE id = NEW.payment_attempt_id AND receipt_delivery_mode = 'private'\n)\nBEGIN\n  SELECT RAISE(ABORT, 'private proof is forbidden for this attempt');\nEND"
      }
    ]
  },
  {
    "remove": [],
    "put": [
      {
        "type": "index",
        "name": "consultation_requests_analytics_created_at_idx",
        "tbl_name": "consultation_requests",
        "sql": "CREATE INDEX consultation_requests_analytics_created_at_idx\n  ON consultation_requests(created_at, lifecycle)"
      },
      {
        "type": "index",
        "name": "orders_analytics_created_at_covering_idx",
        "tbl_name": "orders",
        "sql": "CREATE INDEX orders_analytics_created_at_covering_idx ON orders(\n  created_at, status, payment_method, payment_state, total_piastres\n)"
      },
      {
        "type": "index",
        "name": "phone_list_subscribers_analytics_last_submitted_idx",
        "tbl_name": "phone_list_subscribers",
        "sql": "CREATE INDEX phone_list_subscribers_analytics_last_submitted_idx\n  ON phone_list_subscribers(last_submitted_at, source)"
      }
    ]
  },
  {
    "remove": [],
    "put": [
      {
        "type": "trigger",
        "name": "consultation_transition_legal",
        "tbl_name": "consultation_requests",
        "sql": "CREATE TRIGGER consultation_transition_legal\nBEFORE UPDATE OF lifecycle ON consultation_requests FOR EACH ROW\nWHEN NEW.lifecycle IS NOT OLD.lifecycle AND NOT (\n  (OLD.lifecycle = 'requested' AND NEW.lifecycle IN ('contacting', 'closed_lost')) OR\n  (OLD.lifecycle = 'contacting' AND NEW.lifecycle IN ('follow_up', 'closed_lost')) OR\n  (OLD.lifecycle = 'follow_up' AND NEW.lifecycle IN ('contacting', 'booked', 'closed_lost')) OR\n  (OLD.lifecycle = 'booked' AND NEW.lifecycle IN ('follow_up', 'completed')) OR\n  (OLD.lifecycle = 'completed' AND NEW.lifecycle IN ('closed_won', 'closed_lost'))\n)\nBEGIN\n  SELECT RAISE(ABORT, 'illegal consultation transition');\nEND"
      }
    ]
  },
  {
    "remove": [],
    "put": [
      {
        "type": "trigger",
        "name": "proof_objects_transition_legal",
        "tbl_name": "proof_objects",
        "sql": "CREATE TRIGGER proof_objects_transition_legal\nBEFORE UPDATE ON proof_objects FOR EACH ROW\nWHEN (\n  NEW.id IS NOT OLD.id OR NEW.payment_attempt_id IS NOT OLD.payment_attempt_id\n  OR NEW.object_key IS NOT OLD.object_key OR NEW.media_type IS NOT OLD.media_type\n  OR NEW.byte_size IS NOT OLD.byte_size OR NEW.width IS NOT OLD.width\n  OR NEW.height IS NOT OLD.height OR NEW.checksum_sha256 IS NOT OLD.checksum_sha256\n  OR NEW.created_at IS NOT OLD.created_at\n) OR (\n  NEW.state IS NOT OLD.state AND NOT (\n    (OLD.state = 'reserved' AND NEW.state = 'accepted' AND NEW.accepted_at IS NOT NULL)\n    OR (OLD.state = 'reserved' AND NEW.state = 'abandoned' AND NEW.accepted_at IS NULL)\n  )\n) OR (\n  NEW.state IS OLD.state AND NEW.accepted_at IS NOT OLD.accepted_at\n)\nBEGIN\n  SELECT RAISE(ABORT, 'illegal proof object transition');\nEND"
      }
    ]
  },
  {
    "remove": [],
    "put": [
      {
        "type": "index",
        "name": "payment_attempts_one_attempt_per_order",
        "tbl_name": "payment_attempts",
        "sql": "CREATE UNIQUE INDEX payment_attempts_one_attempt_per_order ON payment_attempts(order_id)"
      }
    ]
  },
  {
    "remove": [],
    "put": [
      {
        "type": "trigger",
        "name": "payment_attempts_identity_immutable",
        "tbl_name": "payment_attempts",
        "sql": "CREATE TRIGGER payment_attempts_identity_immutable\nBEFORE UPDATE ON payment_attempts FOR EACH ROW\nWHEN NEW.id IS NOT OLD.id OR NEW.order_id IS NOT OLD.order_id\n  OR NEW.method IS NOT OLD.method OR NEW.amount_piastres IS NOT OLD.amount_piastres\n  OR NEW.currency IS NOT OLD.currency OR NEW.merchant_reference IS NOT OLD.merchant_reference\nBEGIN\n  SELECT RAISE(ABORT, 'payment attempt identity is immutable');\nEND"
      },
      {
        "type": "trigger",
        "name": "payment_attempts_transfer_reference_immutable",
        "tbl_name": "payment_attempts",
        "sql": "CREATE TRIGGER payment_attempts_transfer_reference_immutable\nBEFORE UPDATE ON payment_attempts FOR EACH ROW\nWHEN NEW.manual_reference IS NOT OLD.manual_reference\n  OR NEW.order_id IS NOT OLD.order_id OR NEW.id IS NOT OLD.id\nBEGIN\n  SELECT RAISE(ABORT, 'transfer reference is immutable');\nEND"
      }
    ]
  },
  {
    "remove": [],
    "put": [
      {
        "type": "table",
        "name": "payment_attempts",
        "tbl_name": "payment_attempts",
        "sql": "CREATE TABLE payment_attempts (\n  id TEXT PRIMARY KEY,\n  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,\n  method TEXT NOT NULL CHECK (method IN ('cod', 'instapay', 'card')),\n  amount_piastres INTEGER NOT NULL\n    CHECK (amount_piastres BETWEEN 0 AND 9007199254740991),\n  currency TEXT NOT NULL DEFAULT 'EGP' CHECK (currency = 'EGP'),\n  state TEXT NOT NULL,\n  manual_reference TEXT UNIQUE,\n  merchant_reference TEXT UNIQUE,\n  provider_order_id TEXT UNIQUE,\n  provider_intention_id TEXT UNIQUE,\n  provider_transaction_id TEXT UNIQUE,\n  capability_version INTEGER NOT NULL DEFAULT 0\n    CHECK (capability_version BETWEEN 0 AND 9007199254740991),\n  capability_expires_at INTEGER CHECK (capability_expires_at IS NULL OR capability_expires_at BETWEEN 0 AND 9007199254740991),\n  capability_consumed_at INTEGER CHECK (capability_consumed_at IS NULL OR capability_consumed_at BETWEEN 0 AND 9007199254740991),\n  provider_status TEXT,\n  -- A1 is the private-proof profile. A2 adds the Telegram profile by a forward migration.\n  receipt_delivery_mode TEXT NOT NULL DEFAULT 'private' CHECK (receipt_delivery_mode = 'private'),\n  created_at INTEGER NOT NULL CHECK (created_at BETWEEN 0 AND 9007199254740991),\n  updated_at INTEGER NOT NULL CHECK (updated_at BETWEEN 0 AND 9007199254740991), manual_instructions_snapshot TEXT\n  CHECK (manual_instructions_snapshot IS NULL OR (\n    method = 'instapay' AND json_valid(manual_instructions_snapshot) AND json_type(manual_instructions_snapshot) = 'object'\n  )),\n  CHECK (\n    (method = 'cod' AND state IN ('pay_on_delivery', 'paid')) OR\n    (method = 'instapay' AND state IN ('awaiting_proof', 'proof_reserved', 'awaiting_manual_check', 'paid', 'rejected')) OR\n    (method = 'card' AND state IN ('gateway_initializing', 'awaiting_gateway', 'gateway_unknown', 'paid', 'failed', 'expired', 'voided', 'refunded'))\n  )\n) STRICT"
      },
      {
        "type": "trigger",
        "name": "payment_attempts_manual_instructions_guard",
        "tbl_name": "payment_attempts",
        "sql": "CREATE TRIGGER payment_attempts_manual_instructions_guard\nBEFORE UPDATE ON payment_attempts FOR EACH ROW\nWHEN (\n  (OLD.manual_instructions_snapshot IS NOT NULL AND NEW.manual_instructions_snapshot IS NOT OLD.manual_instructions_snapshot)\n  OR (\n    OLD.manual_instructions_snapshot IS NULL AND NEW.manual_instructions_snapshot IS NOT NULL AND NOT (\n      OLD.capability_version = 0 AND NEW.capability_version = 1\n      AND OLD.capability_expires_at IS NULL AND NEW.capability_expires_at IS NOT NULL\n      AND OLD.capability_consumed_at IS NULL AND NEW.capability_consumed_at IS NULL\n      AND OLD.state = 'awaiting_proof' AND NEW.state = 'awaiting_proof'\n    )\n  )\n)\nBEGIN\n  SELECT RAISE(ABORT, 'manual instructions snapshot guard failed');\nEND"
      }
    ]
  },
  {
    "remove": [],
    "put": [
      {
        "type": "index",
        "name": "payment_attempts_instapay_queue_idx",
        "tbl_name": "payment_attempts",
        "sql": "CREATE INDEX payment_attempts_instapay_queue_idx\n  ON payment_attempts(created_at DESC, id DESC) WHERE method = 'instapay'"
      },
      {
        "type": "index",
        "name": "payment_attempts_instapay_state_queue_idx",
        "tbl_name": "payment_attempts",
        "sql": "CREATE INDEX payment_attempts_instapay_state_queue_idx\n  ON payment_attempts(state, created_at DESC, id DESC) WHERE method = 'instapay'"
      }
    ]
  },
  {
    "remove": [],
    "put": [
      {
        "type": "index",
        "name": "proof_objects_reconciliation_due_idx",
        "tbl_name": "proof_objects",
        "sql": "CREATE INDEX proof_objects_reconciliation_due_idx\n  ON proof_objects(COALESCE(reconciliation_after, created_at), id) WHERE state = 'reserved'"
      },
      {
        "type": "table",
        "name": "proof_objects",
        "tbl_name": "proof_objects",
        "sql": "CREATE TABLE proof_objects (\n  id TEXT PRIMARY KEY,\n  payment_attempt_id TEXT NOT NULL REFERENCES payment_attempts(id) ON DELETE RESTRICT,\n  object_key TEXT NOT NULL UNIQUE,\n  media_type TEXT NOT NULL CHECK (media_type IN ('image/jpeg', 'image/png', 'image/webp')),\n  byte_size INTEGER NOT NULL CHECK (byte_size > 0 AND byte_size <= 2097152),\n  width INTEGER NOT NULL CHECK (width BETWEEN 1 AND 4096),\n  height INTEGER NOT NULL CHECK (height BETWEEN 1 AND 4096),\n  checksum_sha256 TEXT NOT NULL CHECK (length(checksum_sha256) = 64 AND checksum_sha256 NOT GLOB '*[^0-9a-f]*'),\n  state TEXT NOT NULL CHECK (state IN ('reserved', 'accepted', 'abandoned')),\n  created_at INTEGER NOT NULL CHECK (created_at BETWEEN 0 AND 9007199254740991),\n  accepted_at INTEGER CHECK (accepted_at IS NULL OR accepted_at BETWEEN 0 AND 9007199254740991), reconciliation_after INTEGER\n  CHECK (reconciliation_after IS NULL OR reconciliation_after BETWEEN 0 AND 9007199254740991),\n  CHECK ((state = 'accepted') = (accepted_at IS NOT NULL)),\n  CHECK (width * height <= 12000000)\n) STRICT"
      },
      {
        "type": "trigger",
        "name": "proof_objects_transition_legal",
        "tbl_name": "proof_objects",
        "sql": "CREATE TRIGGER proof_objects_transition_legal\nBEFORE UPDATE ON proof_objects FOR EACH ROW\nWHEN (\n  NEW.id IS NOT OLD.id OR NEW.payment_attempt_id IS NOT OLD.payment_attempt_id\n  OR NEW.object_key IS NOT OLD.object_key OR NEW.media_type IS NOT OLD.media_type\n  OR NEW.byte_size IS NOT OLD.byte_size OR NEW.width IS NOT OLD.width\n  OR NEW.height IS NOT OLD.height OR NEW.checksum_sha256 IS NOT OLD.checksum_sha256\n  OR NEW.created_at IS NOT OLD.created_at\n) OR (\n  NEW.reconciliation_after IS NOT OLD.reconciliation_after AND NOT (\n    OLD.state = 'reserved' AND NEW.state = 'reserved'\n    AND NEW.accepted_at IS OLD.accepted_at\n    AND NEW.reconciliation_after IS NOT NULL\n    AND (OLD.reconciliation_after IS NULL OR NEW.reconciliation_after > OLD.reconciliation_after)\n  )\n) OR (\n  NEW.state IS NOT OLD.state AND NOT (\n    (OLD.state = 'reserved' AND NEW.state = 'accepted' AND NEW.accepted_at IS NOT NULL)\n    OR (OLD.state = 'reserved' AND NEW.state = 'abandoned' AND NEW.accepted_at IS NULL)\n  )\n) OR (\n  NEW.state IS OLD.state AND NEW.accepted_at IS NOT OLD.accepted_at\n)\nBEGIN\n  SELECT RAISE(ABORT, 'illegal proof object transition');\nEND"
      }
    ]
  },
  {
    "remove": [],
    "put": [
      {
        "type": "index",
        "name": "telegram_delivery_due_idx",
        "tbl_name": "telegram_delivery_parts",
        "sql": "CREATE INDEX telegram_delivery_due_idx ON telegram_delivery_parts (destination, due_at, event_id, part)\n  WHERE state IN ('pending', 'retry', 'unknown', 'sending')"
      },
      {
        "type": "index",
        "name": "telegram_delivery_exhausted_idx",
        "tbl_name": "telegram_delivery_parts",
        "sql": "CREATE INDEX telegram_delivery_exhausted_idx ON telegram_delivery_parts (destination, lease_until, event_id, part)\n  WHERE attempts = 5 AND state NOT IN ('accepted', 'dead')"
      },
      {
        "type": "table",
        "name": "telegram_delivery_events",
        "tbl_name": "telegram_delivery_events",
        "sql": "CREATE TABLE telegram_delivery_events (\n  event_id TEXT NOT NULL REFERENCES order_events(id) ON DELETE RESTRICT,\n  destination TEXT NOT NULL REFERENCES telegram_destinations(destination) ON DELETE RESTRICT,\n  part_count INTEGER NOT NULL CHECK (part_count BETWEEN 1 AND 64),\n  PRIMARY KEY (event_id, destination)\n) STRICT"
      },
      {
        "type": "table",
        "name": "telegram_delivery_parts",
        "tbl_name": "telegram_delivery_parts",
        "sql": "CREATE TABLE telegram_delivery_parts (\n  event_id TEXT NOT NULL,\n  destination TEXT NOT NULL,\n  part INTEGER NOT NULL CHECK (part BETWEEN 0 AND 63),\n  kind TEXT NOT NULL CHECK (kind IN ('text', 'document')),\n  content TEXT NOT NULL CHECK (length(content) BETWEEN 1 AND 4096),\n  state TEXT NOT NULL DEFAULT 'pending' CHECK (state IN ('pending', 'sending', 'accepted', 'retry', 'unknown', 'dead')),\n  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 5),\n  due_at INTEGER NOT NULL CHECK (due_at BETWEEN 0 AND 9007199254740991),\n  lease_id TEXT,\n  lease_until INTEGER CHECK (lease_until IS NULL OR lease_until BETWEEN 0 AND 9007199254740991),\n  message_id INTEGER CHECK (message_id BETWEEN 1 AND 9007199254740991),\n  file_id TEXT CHECK (length(file_id) BETWEEN 1 AND 512 AND file_id NOT GLOB '*[^A-Za-z0-9_-]*'),\n  PRIMARY KEY (event_id, destination, part),\n  FOREIGN KEY (event_id, destination) REFERENCES telegram_delivery_events(event_id, destination) ON DELETE RESTRICT,\n  CHECK (kind <> 'document' OR length(content) <= 1024),\n  CHECK ((state = 'sending' AND lease_id IS NOT NULL AND lease_until IS NOT NULL)\n    OR (state <> 'sending' AND lease_id IS NULL AND lease_until IS NULL)),\n  CHECK ((state = 'accepted') = (message_id IS NOT NULL)),\n  CHECK (file_id IS NULL OR (kind = 'document' AND state = 'accepted')),\n  CHECK (state <> 'accepted' OR kind <> 'document' OR file_id IS NOT NULL)\n) STRICT"
      },
      {
        "type": "table",
        "name": "telegram_destinations",
        "tbl_name": "telegram_destinations",
        "sql": "CREATE TABLE telegram_destinations (\n  destination TEXT PRIMARY KEY CHECK (length(destination) BETWEEN 2 AND 17 AND substr(destination, 1, 1) = '-'\n    AND substr(destination, 2, 1) BETWEEN '1' AND '9' AND substr(destination, 2) NOT GLOB '*[^0-9]*'\n    AND CAST(substr(destination, 2) AS INTEGER) <= 9007199254740991),\n  next_send_at INTEGER NOT NULL CHECK (next_send_at BETWEEN 0 AND 9007199254740991)\n) STRICT"
      },
      {
        "type": "trigger",
        "name": "telegram_current_send_guard",
        "tbl_name": "telegram_delivery_parts",
        "sql": "CREATE TRIGGER telegram_current_send_guard BEFORE UPDATE ON telegram_delivery_parts\nWHEN NEW.state = 'sending' AND NOT EXISTS (\n  SELECT 1 FROM telegram_sendable_events WHERE event_id = NEW.event_id\n)\nBEGIN SELECT RAISE(ABORT, 'Telegram receipt authority is not installed'); END"
      },
      {
        "type": "trigger",
        "name": "telegram_delivery_transition",
        "tbl_name": "telegram_delivery_parts",
        "sql": "CREATE TRIGGER telegram_delivery_transition BEFORE UPDATE ON telegram_delivery_parts\nWHEN NEW.event_id IS NOT OLD.event_id OR NEW.destination IS NOT OLD.destination\n  OR NEW.part IS NOT OLD.part OR NEW.kind IS NOT OLD.kind OR NEW.content IS NOT OLD.content\n  OR OLD.state IN ('accepted', 'dead') OR NOT (\n    (OLD.state = 'sending' AND NEW.state IN ('accepted', 'retry', 'unknown', 'dead') AND NEW.attempts = OLD.attempts)\n    OR (NEW.state = 'sending' AND NEW.attempts = OLD.attempts + 1 AND NEW.message_id IS NULL AND NEW.file_id IS NULL)\n    OR (NEW.state = 'dead' AND OLD.attempts = 5 AND NEW.attempts = 5)\n  )\nBEGIN SELECT RAISE(ABORT, 'illegal Telegram delivery mutation'); END"
      },
      {
        "type": "trigger",
        "name": "telegram_destination_identity",
        "tbl_name": "telegram_destinations",
        "sql": "CREATE TRIGGER telegram_destination_identity BEFORE UPDATE ON telegram_destinations\nWHEN NEW.destination IS NOT OLD.destination OR NEW.next_send_at < OLD.next_send_at\nBEGIN SELECT RAISE(ABORT, 'immutable Telegram destination or decreasing cooldown'); END"
      },
      {
        "type": "trigger",
        "name": "telegram_destination_no_delete",
        "tbl_name": "telegram_destinations",
        "sql": "CREATE TRIGGER telegram_destination_no_delete BEFORE DELETE ON telegram_destinations\nBEGIN SELECT RAISE(ABORT, 'Telegram destination deletion requires reviewed retention'); END"
      },
      {
        "type": "trigger",
        "name": "telegram_manifest_immutable",
        "tbl_name": "telegram_delivery_events",
        "sql": "CREATE TRIGGER telegram_manifest_immutable BEFORE UPDATE ON telegram_delivery_events\nBEGIN SELECT RAISE(ABORT, 'immutable Telegram manifest'); END"
      },
      {
        "type": "trigger",
        "name": "telegram_manifest_no_delete",
        "tbl_name": "telegram_delivery_events",
        "sql": "CREATE TRIGGER telegram_manifest_no_delete BEFORE DELETE ON telegram_delivery_events\nBEGIN SELECT RAISE(ABORT, 'immutable Telegram manifest'); END"
      },
      {
        "type": "trigger",
        "name": "telegram_part_no_delete",
        "tbl_name": "telegram_delivery_parts",
        "sql": "CREATE TRIGGER telegram_part_no_delete BEFORE DELETE ON telegram_delivery_parts\nBEGIN SELECT RAISE(ABORT, 'immutable Telegram evidence'); END"
      },
      {
        "type": "view",
        "name": "telegram_sendable_events",
        "tbl_name": "telegram_sendable_events",
        "sql": "CREATE VIEW telegram_sendable_events AS\nSELECT id AS event_id FROM order_events WHERE event_type <> 'instapay_receipt_forwarding_requested'"
      }
    ]
  },
  {
    "remove": [],
    "put": [
      {
        "type": "table",
        "name": "payment_attempts",
        "tbl_name": "payment_attempts",
        "sql": "CREATE TABLE payment_attempts (\n  id TEXT PRIMARY KEY,\n  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,\n  method TEXT NOT NULL CHECK (method IN ('cod', 'instapay', 'card')),\n  amount_piastres INTEGER NOT NULL\n    CHECK (amount_piastres BETWEEN 0 AND 9007199254740991),\n  currency TEXT NOT NULL DEFAULT 'EGP' CHECK (currency = 'EGP'),\n  state TEXT NOT NULL,\n  manual_reference TEXT UNIQUE,\n  merchant_reference TEXT UNIQUE,\n  provider_order_id TEXT UNIQUE,\n  provider_intention_id TEXT UNIQUE,\n  provider_transaction_id TEXT UNIQUE,\n  capability_version INTEGER NOT NULL DEFAULT 0\n    CHECK (capability_version BETWEEN 0 AND 9007199254740991),\n  capability_expires_at INTEGER CHECK (capability_expires_at IS NULL OR capability_expires_at BETWEEN 0 AND 9007199254740991),\n  capability_consumed_at INTEGER CHECK (capability_consumed_at IS NULL OR capability_consumed_at BETWEEN 0 AND 9007199254740991),\n  provider_status TEXT,\n  -- A1 is the private-proof profile. A2 adds the Telegram profile by a forward migration.\n  receipt_delivery_mode TEXT NOT NULL DEFAULT 'private' CHECK (receipt_delivery_mode = 'private' OR (receipt_delivery_mode = 'telegram' AND method = 'instapay')),\n  created_at INTEGER NOT NULL CHECK (created_at BETWEEN 0 AND 9007199254740991),\n  updated_at INTEGER NOT NULL CHECK (updated_at BETWEEN 0 AND 9007199254740991), manual_instructions_snapshot TEXT\n  CHECK (manual_instructions_snapshot IS NULL OR (\n    method = 'instapay' AND json_valid(manual_instructions_snapshot) AND json_type(manual_instructions_snapshot) = 'object'\n  )),\n  CHECK (\n    (method = 'cod' AND state IN ('pay_on_delivery', 'paid')) OR\n    (method = 'instapay' AND state IN ('awaiting_proof', 'proof_reserved', 'awaiting_manual_check', 'paid', 'rejected')) OR\n    (method = 'card' AND state IN ('gateway_initializing', 'awaiting_gateway', 'gateway_unknown', 'paid', 'failed', 'expired', 'voided', 'refunded'))\n  )\n) STRICT"
      }
    ]
  },
  {
    "remove": [],
    "put": [
      {
        "type": "table",
        "name": "telegram_receipt_recoveries",
        "tbl_name": "telegram_receipt_recoveries",
        "sql": "CREATE TABLE telegram_receipt_recoveries (\n  id TEXT PRIMARY KEY REFERENCES order_events(id) ON DELETE RESTRICT,\n  payment_attempt_id TEXT NOT NULL REFERENCES payment_attempts(id) ON DELETE RESTRICT,\n  expected_revision INTEGER NOT NULL CHECK(expected_revision BETWEEN 0 AND 9007199254740990),\n  previous_version INTEGER NOT NULL CHECK(previous_version BETWEEN 1 AND 2147483645),\n  next_version INTEGER NOT NULL CHECK(next_version=previous_version+1),\n  expires_at INTEGER NOT NULL,\n  previous_event_id TEXT REFERENCES telegram_receipts(event_id) ON DELETE RESTRICT,\n  previous_state TEXT NOT NULL CHECK(previous_state IN ('awaiting_proof','proof_reserved','rejected')),\n  reason TEXT NOT NULL CHECK(length(reason) BETWEEN 1 AND 500),\n  actor_id TEXT NOT NULL CHECK(length(actor_id) BETWEEN 1 AND 128 AND actor_id NOT GLOB '*[^A-Za-z0-9:_-]*'),\n  request_id TEXT NOT NULL CHECK(substr(request_id,1,3)='rf_' AND length(request_id) BETWEEN 19 AND 99 AND substr(request_id,4) NOT GLOB '*[^A-Za-z0-9_-]*'),\n  created_at INTEGER NOT NULL CHECK(created_at BETWEEN 0 AND 9007199254740991),\n  UNIQUE(payment_attempt_id,expected_revision), UNIQUE(payment_attempt_id,next_version),\n  CHECK(expires_at>created_at AND expires_at<=created_at+86400000)\n) STRICT"
      },
      {
        "type": "table",
        "name": "telegram_receipts",
        "tbl_name": "telegram_receipts",
        "sql": "CREATE TABLE telegram_receipts (\n  payment_attempt_id TEXT NOT NULL REFERENCES payment_attempts(id) ON DELETE RESTRICT,\n  event_id TEXT NOT NULL UNIQUE REFERENCES order_events(id) ON DELETE RESTRICT,\n  destination TEXT NOT NULL,\n  capability_version INTEGER NOT NULL CHECK (capability_version BETWEEN 1 AND 2147483645),\n  capability_expires_at INTEGER NOT NULL CHECK (capability_expires_at BETWEEN 0 AND 9007199254740991),\n  byte_size INTEGER NOT NULL CHECK (byte_size BETWEEN 1 AND 2097152),\n  transport_sha256 TEXT NOT NULL CHECK (length(transport_sha256)=64 AND transport_sha256 NOT GLOB '*[^a-f0-9]*'),\n  state TEXT NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','accepted')),\n  accepted_at INTEGER CHECK (accepted_at IS NULL OR accepted_at BETWEEN 0 AND 9007199254740991),\n  PRIMARY KEY(payment_attempt_id,capability_version),\n  FOREIGN KEY(event_id,destination) REFERENCES telegram_delivery_events(event_id,destination) ON DELETE RESTRICT,\n  CHECK ((state='accepted')=(accepted_at IS NOT NULL))\n) STRICT"
      },
      {
        "type": "trigger",
        "name": "orders_payment_transition_legal",
        "tbl_name": "orders",
        "sql": "CREATE TRIGGER orders_payment_transition_legal\nBEFORE UPDATE OF payment_state ON orders FOR EACH ROW\nWHEN NOT (NEW.payment_state='awaiting_proof' AND EXISTS(SELECT 1 FROM payment_attempts a JOIN telegram_receipt_recoveries r ON r.payment_attempt_id=a.id\n    WHERE a.order_id=OLD.id AND a.receipt_delivery_mode='telegram' AND a.state='awaiting_proof'\n      AND a.capability_version=r.next_version AND a.capability_expires_at=r.expires_at AND a.capability_consumed_at IS NULL\n      AND r.expected_revision=OLD.revision AND NEW.revision=OLD.revision+1 AND r.previous_state=OLD.payment_state)) AND (NEW.payment_state IS NOT OLD.payment_state AND NOT (\n  (OLD.payment_method = 'cod' AND OLD.payment_state = 'pay_on_delivery' AND NEW.payment_state = 'paid') OR\n  (OLD.payment_method = 'instapay' AND OLD.payment_state = 'awaiting_proof' AND NEW.payment_state = 'proof_reserved') OR\n  (OLD.payment_method = 'instapay' AND OLD.payment_state = 'proof_reserved' AND NEW.payment_state IN ('awaiting_proof', 'awaiting_manual_check')) OR\n  (OLD.payment_method = 'instapay' AND OLD.payment_state = 'awaiting_manual_check' AND NEW.payment_state IN ('paid', 'rejected')) OR\n  (OLD.payment_method = 'card' AND OLD.payment_state = 'gateway_initializing' AND NEW.payment_state IN ('awaiting_gateway', 'gateway_unknown', 'failed')) OR\n  (OLD.payment_method = 'card' AND OLD.payment_state = 'gateway_unknown' AND NEW.payment_state IN ('awaiting_gateway', 'failed')) OR\n  (OLD.payment_method = 'card' AND OLD.payment_state = 'awaiting_gateway' AND NEW.payment_state IN ('paid', 'failed', 'expired', 'voided')) OR\n  (OLD.payment_method = 'card' AND OLD.payment_state = 'paid' AND NEW.payment_state = 'refunded')\n))\nBEGIN\n  SELECT RAISE(ABORT, 'illegal order payment transition');\nEND"
      },
      {
        "type": "trigger",
        "name": "payment_attempts_transition_legal",
        "tbl_name": "payment_attempts",
        "sql": "CREATE TRIGGER payment_attempts_transition_legal\nBEFORE UPDATE ON payment_attempts FOR EACH ROW\nWHEN NOT (OLD.receipt_delivery_mode='telegram' AND NEW.state='awaiting_proof' AND NEW.capability_consumed_at IS NULL\n    AND EXISTS(SELECT 1 FROM telegram_receipt_recoveries r WHERE r.payment_attempt_id=OLD.id\n      AND r.previous_version=OLD.capability_version AND r.next_version=NEW.capability_version\n      AND r.expires_at=NEW.capability_expires_at AND r.previous_state=OLD.state)) AND (NEW.method IS NOT OLD.method OR (\n  NEW.state IS NOT OLD.state AND NOT (\n    (OLD.method = 'cod' AND OLD.state = 'pay_on_delivery' AND NEW.state = 'paid') OR\n    (OLD.method = 'instapay' AND OLD.state = 'awaiting_proof' AND NEW.state = 'proof_reserved') OR\n    (OLD.method = 'instapay' AND OLD.state = 'proof_reserved' AND NEW.state IN ('awaiting_proof', 'awaiting_manual_check')) OR\n    (OLD.method = 'instapay' AND OLD.state = 'awaiting_manual_check' AND NEW.state IN ('paid', 'rejected')) OR\n    (OLD.method = 'card' AND OLD.state = 'gateway_initializing' AND NEW.state IN ('awaiting_gateway', 'gateway_unknown', 'failed')) OR\n    (OLD.method = 'card' AND OLD.state = 'gateway_unknown' AND NEW.state IN ('awaiting_gateway', 'failed')) OR\n    (OLD.method = 'card' AND OLD.state = 'awaiting_gateway' AND NEW.state IN ('paid', 'failed', 'expired', 'voided')) OR\n    (OLD.method = 'card' AND OLD.state = 'paid' AND NEW.state = 'refunded')\n  )\n))\nBEGIN\n  SELECT RAISE(ABORT, 'illegal payment transition');\nEND"
      },
      {
        "type": "trigger",
        "name": "telegram_attempt_authority_guard",
        "tbl_name": "payment_attempts",
        "sql": "CREATE TRIGGER telegram_attempt_authority_guard BEFORE UPDATE ON payment_attempts\nWHEN OLD.receipt_delivery_mode='telegram' AND (\n  NEW.capability_version IS NOT OLD.capability_version OR NEW.capability_expires_at IS NOT OLD.capability_expires_at\n  OR NEW.capability_consumed_at IS NOT OLD.capability_consumed_at\n) AND NOT (\n  (OLD.state='awaiting_proof' AND OLD.capability_version=0 AND OLD.capability_expires_at IS NULL AND OLD.capability_consumed_at IS NULL\n    AND NEW.state='awaiting_proof' AND NEW.capability_version=1 AND NEW.capability_consumed_at IS NULL\n    AND NEW.capability_expires_at>NEW.updated_at AND NEW.capability_expires_at<=NEW.updated_at+86400000)\n  OR (OLD.state='awaiting_proof' AND OLD.capability_version BETWEEN 1 AND 2147483645 AND OLD.capability_consumed_at IS NULL\n    AND NEW.state='proof_reserved' AND NEW.capability_version=OLD.capability_version+1\n    AND NEW.capability_expires_at IS OLD.capability_expires_at AND NEW.capability_consumed_at=NEW.updated_at\n    AND NEW.capability_consumed_at<NEW.capability_expires_at)\n  OR (NEW.state='awaiting_proof' AND NEW.capability_consumed_at IS NULL AND EXISTS (\n    SELECT 1 FROM telegram_receipt_recoveries r JOIN orders o ON o.id=OLD.order_id WHERE r.payment_attempt_id=OLD.id\n      AND r.previous_version=OLD.capability_version AND r.next_version=NEW.capability_version AND r.expires_at=NEW.capability_expires_at\n      AND r.previous_state=OLD.state AND r.expected_revision=o.revision AND r.created_at=NEW.updated_at\n  ))\n) BEGIN SELECT RAISE(ABORT,'invalid Telegram capability authority mutation'); END"
      },
      {
        "type": "trigger",
        "name": "telegram_capability_recovery_guard",
        "tbl_name": "payment_attempts",
        "sql": "CREATE TRIGGER telegram_capability_recovery_guard BEFORE UPDATE ON payment_attempts WHEN\n  OLD.receipt_delivery_mode='telegram' AND OLD.capability_version>0 AND NEW.state='awaiting_proof'\n  AND (NEW.state IS NOT OLD.state OR NEW.capability_version IS NOT OLD.capability_version\n    OR NEW.capability_expires_at IS NOT OLD.capability_expires_at OR NEW.capability_consumed_at IS NOT OLD.capability_consumed_at)\n  AND NOT EXISTS(SELECT 1 FROM telegram_receipt_recoveries r WHERE r.payment_attempt_id=OLD.id\n    AND r.previous_version=OLD.capability_version AND r.next_version=NEW.capability_version\n    AND r.expires_at=NEW.capability_expires_at AND r.previous_state=OLD.state AND NEW.capability_consumed_at IS NULL)\nBEGIN SELECT RAISE(ABORT,'Telegram recovery record required'); END"
      },
      {
        "type": "trigger",
        "name": "telegram_manual_check_guard",
        "tbl_name": "payment_attempts",
        "sql": "CREATE TRIGGER telegram_manual_check_guard BEFORE UPDATE ON payment_attempts WHEN NEW.receipt_delivery_mode='telegram'\n  AND NEW.state='awaiting_manual_check' AND NOT EXISTS(\n    SELECT 1 FROM telegram_receipts r JOIN telegram_complete_manifests c ON c.event_id=r.event_id AND c.destination=r.destination\n    WHERE r.payment_attempt_id=NEW.id AND r.state='accepted' AND r.capability_version+1=NEW.capability_version\n      AND NEW.capability_consumed_at IS NOT NULL AND NEW.capability_expires_at=r.capability_expires_at\n  ) BEGIN SELECT RAISE(ABORT,'Telegram delivery is not complete'); END"
      },
      {
        "type": "trigger",
        "name": "telegram_order_payment_guard",
        "tbl_name": "orders",
        "sql": "CREATE TRIGGER telegram_order_payment_guard BEFORE UPDATE OF payment_state ON orders WHEN NEW.payment_state IS NOT OLD.payment_state\n  AND EXISTS(SELECT 1 FROM payment_attempts WHERE order_id=OLD.id AND receipt_delivery_mode='telegram')\n  AND NOT EXISTS(SELECT 1 FROM payment_attempts WHERE order_id=OLD.id AND state=NEW.payment_state)\nBEGIN SELECT RAISE(ABORT,'Telegram order payment state mismatch'); END"
      },
      {
        "type": "trigger",
        "name": "telegram_payment_insert",
        "tbl_name": "payment_attempts",
        "sql": "CREATE TRIGGER telegram_payment_insert BEFORE INSERT ON payment_attempts WHEN NEW.receipt_delivery_mode='telegram'\n  AND (NEW.state<>'awaiting_proof' OR NEW.capability_version<>0 OR NEW.capability_consumed_at IS NOT NULL OR NEW.capability_expires_at IS NOT NULL)\nBEGIN SELECT RAISE(ABORT,'Telegram attempt must start without authority'); END"
      },
      {
        "type": "trigger",
        "name": "telegram_receipt_ack_guard",
        "tbl_name": "telegram_delivery_parts",
        "sql": "CREATE TRIGGER telegram_receipt_ack_guard BEFORE UPDATE ON telegram_delivery_parts\nWHEN EXISTS(SELECT 1 FROM order_events WHERE id=OLD.event_id AND event_type='instapay_receipt_forwarding_requested')\n  AND NOT EXISTS(SELECT 1 FROM telegram_sendable_events WHERE event_id=OLD.event_id)\nBEGIN SELECT RAISE(ABORT,'superseded Telegram receipt evidence'); END"
      },
      {
        "type": "trigger",
        "name": "telegram_receipt_insert",
        "tbl_name": "telegram_receipts",
        "sql": "CREATE TRIGGER telegram_receipt_insert BEFORE INSERT ON telegram_receipts WHEN NEW.state<>'pending' OR NOT EXISTS (\n  SELECT 1 FROM payment_attempts a JOIN orders o ON o.id=a.order_id JOIN order_events e ON e.order_id=o.id\n  WHERE a.id=NEW.payment_attempt_id AND a.method='instapay' AND o.payment_method='instapay' AND a.receipt_delivery_mode='telegram'\n    AND a.state='proof_reserved' AND o.payment_state=a.state AND a.amount_piastres>0 AND a.amount_piastres=o.total_piastres AND a.currency='EGP'\n    AND a.capability_version=NEW.capability_version+1 AND a.capability_consumed_at IS NOT NULL\n    AND a.capability_expires_at=NEW.capability_expires_at AND a.capability_consumed_at<NEW.capability_expires_at\n    AND e.id=NEW.event_id AND e.event_type='instapay_receipt_forwarding_requested'\n) BEGIN SELECT RAISE(ABORT,'invalid Telegram receipt binding'); END"
      },
      {
        "type": "trigger",
        "name": "telegram_receipt_no_delete",
        "tbl_name": "telegram_receipts",
        "sql": "CREATE TRIGGER telegram_receipt_no_delete BEFORE DELETE ON telegram_receipts\nBEGIN SELECT RAISE(ABORT,'immutable Telegram receipt history'); END"
      },
      {
        "type": "trigger",
        "name": "telegram_receipt_update",
        "tbl_name": "telegram_receipts",
        "sql": "CREATE TRIGGER telegram_receipt_update BEFORE UPDATE ON telegram_receipts WHEN\n  NEW.payment_attempt_id IS NOT OLD.payment_attempt_id OR NEW.event_id IS NOT OLD.event_id OR NEW.destination IS NOT OLD.destination\n  OR NEW.capability_version IS NOT OLD.capability_version OR NEW.capability_expires_at IS NOT OLD.capability_expires_at\n  OR NEW.byte_size IS NOT OLD.byte_size OR NEW.transport_sha256 IS NOT OLD.transport_sha256\n  OR OLD.state<>'pending' OR NEW.state<>'accepted'\n  OR NOT EXISTS(SELECT 1 FROM telegram_current_receipts WHERE event_id=OLD.event_id AND state='pending')\n  OR NOT EXISTS(SELECT 1 FROM telegram_complete_manifests WHERE event_id=NEW.event_id AND destination=NEW.destination)\nBEGIN SELECT RAISE(ABORT,'D1_COMMAND_GUARD:invalid_transition'); END"
      },
      {
        "type": "trigger",
        "name": "telegram_recovery_insert",
        "tbl_name": "telegram_receipt_recoveries",
        "sql": "CREATE TRIGGER telegram_recovery_insert BEFORE INSERT ON telegram_receipt_recoveries WHEN NOT EXISTS (\n  SELECT 1 FROM payment_attempts a JOIN orders o ON o.id=a.order_id JOIN order_events e ON e.order_id=o.id\n  LEFT JOIN telegram_current_receipts r ON r.payment_attempt_id=a.id\n  WHERE a.id=NEW.payment_attempt_id AND e.id=NEW.id AND e.event_type='instapay_receipt_recovery_authorized'\n    AND e.actor_id=NEW.actor_id AND e.request_id=NEW.request_id AND e.created_at=NEW.created_at AND e.safe_note=NEW.reason\n    AND a.method='instapay' AND o.payment_method='instapay' AND a.receipt_delivery_mode='telegram'\n    AND a.state=o.payment_state AND a.state=NEW.previous_state AND o.status NOT IN ('completed','cancelled')\n    AND a.amount_piastres>0 AND a.amount_piastres=o.total_piastres AND a.currency='EGP'\n    AND a.manual_reference IS NOT NULL AND a.manual_instructions_snapshot IS NOT NULL\n    AND a.capability_expires_at IS NOT NULL AND a.capability_version=NEW.previous_version AND o.revision=NEW.expected_revision\n    AND NEW.previous_event_id IS r.event_id\n    AND ((a.state='awaiting_proof' AND a.capability_consumed_at IS NULL AND r.event_id IS NULL)\n      OR (a.state='proof_reserved' AND r.state='pending' AND NOT EXISTS(SELECT 1 FROM telegram_complete_manifests c WHERE c.event_id=r.event_id))\n      OR (a.state='rejected' AND r.state='accepted'))\n    AND NOT EXISTS(SELECT 1 FROM telegram_delivery_parts p WHERE p.event_id=r.event_id AND p.state='sending' AND p.lease_until>NEW.created_at)\n) BEGIN SELECT RAISE(ABORT,'D1_COMMAND_GUARD:invalid_transition'); END"
      },
      {
        "type": "trigger",
        "name": "telegram_recovery_no_delete",
        "tbl_name": "telegram_receipt_recoveries",
        "sql": "CREATE TRIGGER telegram_recovery_no_delete BEFORE DELETE ON telegram_receipt_recoveries\nBEGIN SELECT RAISE(ABORT,'immutable Telegram recovery history'); END"
      },
      {
        "type": "trigger",
        "name": "telegram_recovery_no_update",
        "tbl_name": "telegram_receipt_recoveries",
        "sql": "CREATE TRIGGER telegram_recovery_no_update BEFORE UPDATE ON telegram_receipt_recoveries\nBEGIN SELECT RAISE(ABORT,'immutable Telegram recovery history'); END"
      },
      {
        "type": "view",
        "name": "telegram_complete_manifests",
        "tbl_name": "telegram_complete_manifests",
        "sql": "CREATE VIEW telegram_complete_manifests AS\nSELECT e.event_id,e.destination FROM telegram_delivery_events e JOIN telegram_delivery_parts p\n  ON p.event_id=e.event_id AND p.destination=e.destination\nGROUP BY e.event_id,e.destination,e.part_count\nHAVING count(*)=e.part_count AND sum(p.state='accepted')=e.part_count\n  AND sum(p.kind='text')>=1 AND sum(p.kind='document' AND p.file_id IS NOT NULL)=1"
      },
      {
        "type": "view",
        "name": "telegram_current_receipts",
        "tbl_name": "telegram_current_receipts",
        "sql": "CREATE VIEW telegram_current_receipts AS\nSELECT r.* FROM telegram_receipts r JOIN payment_attempts a ON a.id=r.payment_attempt_id JOIN orders o ON o.id=a.order_id\nWHERE a.method='instapay' AND o.payment_method='instapay' AND a.receipt_delivery_mode='telegram'\n  AND a.state=o.payment_state AND a.amount_piastres>0 AND a.amount_piastres=o.total_piastres AND a.currency='EGP'\n  AND a.capability_consumed_at IS NOT NULL AND a.capability_version=r.capability_version+1\n  AND a.capability_expires_at=r.capability_expires_at\n  AND ((r.state='pending' AND a.state='proof_reserved') OR (r.state='accepted' AND a.state IN ('awaiting_manual_check','paid','rejected')))"
      },
      {
        "type": "view",
        "name": "telegram_sendable_events",
        "tbl_name": "telegram_sendable_events",
        "sql": "CREATE VIEW telegram_sendable_events AS\nSELECT e.id AS event_id FROM order_events e WHERE e.event_type<>'instapay_receipt_forwarding_requested' OR EXISTS (\n  SELECT 1 FROM telegram_current_receipts r JOIN orders o ON o.id=e.order_id\n  WHERE r.event_id=e.id AND r.state='pending' AND o.status NOT IN ('completed','cancelled')\n)"
      }
    ]
  },
  {
    "remove": [],
    "put": [
      {
        "type": "table",
        "name": "telegram_recovery_handoffs",
        "tbl_name": "telegram_recovery_handoffs",
        "sql": "CREATE TABLE telegram_recovery_handoffs (\n  support_code TEXT PRIMARY KEY CHECK(length(support_code)=14 AND substr(support_code,5,1)='-' AND substr(support_code,10,1)='-'\n    AND length(replace(support_code,'-',''))=12 AND replace(support_code,'-','') NOT GLOB '*[^0-9A-HJKMNP-TV-Z]*'),\n  secret_sha256 TEXT NOT NULL UNIQUE CHECK(length(secret_sha256)=64 AND secret_sha256 NOT GLOB '*[^a-f0-9]*'),\n  order_reference TEXT NOT NULL CHECK(length(order_reference) BETWEEN 11 AND 131 AND substr(order_reference,1,3)='RF-' AND substr(order_reference,4) NOT GLOB '*[^A-Z0-9-]*'),\n  created_at INTEGER NOT NULL CHECK(created_at BETWEEN 0 AND 9007199254740991),\n  expires_at INTEGER NOT NULL CHECK(expires_at>created_at AND expires_at<=created_at+600000),\n  next_poll_at INTEGER NOT NULL CHECK(next_poll_at>=created_at),\n  recovery_id TEXT UNIQUE REFERENCES telegram_receipt_recoveries(id) ON DELETE RESTRICT\n) STRICT"
      },
      {
        "type": "trigger",
        "name": "telegram_handoff_delete",
        "tbl_name": "telegram_recovery_handoffs",
        "sql": "CREATE TRIGGER telegram_handoff_delete BEFORE DELETE ON telegram_recovery_handoffs\nWHEN OLD.expires_at>(SELECT now_ms FROM telegram_database_clock)\nBEGIN SELECT RAISE(ABORT,'live handoff history is immutable'); END"
      },
      {
        "type": "trigger",
        "name": "telegram_handoff_insert",
        "tbl_name": "telegram_recovery_handoffs",
        "sql": "CREATE TRIGGER telegram_handoff_insert BEFORE INSERT ON telegram_recovery_handoffs\nWHEN NEW.recovery_id IS NOT NULL OR NEW.next_poll_at<>NEW.created_at\nBEGIN SELECT RAISE(ABORT,'handoff must start pending'); END"
      },
      {
        "type": "trigger",
        "name": "telegram_handoff_update",
        "tbl_name": "telegram_recovery_handoffs",
        "sql": "CREATE TRIGGER telegram_handoff_update BEFORE UPDATE ON telegram_recovery_handoffs WHEN\n  NEW.support_code IS NOT OLD.support_code OR NEW.secret_sha256 IS NOT OLD.secret_sha256\n  OR NEW.order_reference IS NOT OLD.order_reference OR NEW.created_at IS NOT OLD.created_at\n  OR NEW.expires_at IS NOT OLD.expires_at OR NEW.next_poll_at<OLD.next_poll_at\n  OR (OLD.recovery_id IS NOT NULL AND NEW.recovery_id IS NOT OLD.recovery_id)\n  OR (NEW.recovery_id IS NOT OLD.recovery_id AND NOT EXISTS (\n    SELECT 1 FROM telegram_receipt_recoveries r JOIN payment_attempts a ON a.id=r.payment_attempt_id JOIN orders o ON o.id=a.order_id\n    WHERE r.id=NEW.recovery_id AND o.public_reference=NEW.order_reference AND r.created_at>=NEW.created_at AND r.created_at<NEW.expires_at\n      AND a.receipt_delivery_mode='telegram' AND a.capability_version=r.next_version AND a.capability_consumed_at IS NULL\n      AND a.capability_expires_at=r.expires_at AND a.state='awaiting_proof' AND o.payment_state='awaiting_proof'\n  ))\nBEGIN SELECT RAISE(ABORT,'invalid or immutable handoff binding'); END"
      },
      {
        "type": "view",
        "name": "telegram_database_clock",
        "tbl_name": "telegram_database_clock",
        "sql": "CREATE VIEW telegram_database_clock AS SELECT CAST(unixepoch('subsec')*1000 AS INTEGER) AS now_ms"
      }
    ]
  },
  {
    "remove": [],
    "put": [
      {
        "type": "index",
        "name": "telegram_handoff_expiry_idx",
        "tbl_name": "telegram_recovery_handoffs",
        "sql": "CREATE INDEX telegram_handoff_expiry_idx ON telegram_recovery_handoffs(expires_at,support_code)"
      },
      {
        "type": "table",
        "name": "telegram_handoff_admission",
        "tbl_name": "telegram_handoff_admission",
        "sql": "CREATE TABLE telegram_handoff_admission (\n  singleton INTEGER PRIMARY KEY CHECK(singleton=1),\n  window_ends_at INTEGER NOT NULL CHECK(window_ends_at BETWEEN 0 AND 9007199254740991),\n  creations INTEGER NOT NULL CHECK(creations BETWEEN 0 AND 120)\n) STRICT"
      },
      {
        "type": "trigger",
        "name": "telegram_admission_no_delete",
        "tbl_name": "telegram_handoff_admission",
        "sql": "CREATE TRIGGER telegram_admission_no_delete BEFORE DELETE ON telegram_handoff_admission\nBEGIN SELECT RAISE(ABORT,'immutable handoff admission singleton'); END"
      },
      {
        "type": "trigger",
        "name": "telegram_admission_no_insert",
        "tbl_name": "telegram_handoff_admission",
        "sql": "CREATE TRIGGER telegram_admission_no_insert BEFORE INSERT ON telegram_handoff_admission\nBEGIN SELECT RAISE(ABORT,'immutable handoff admission singleton'); END"
      },
      {
        "type": "trigger",
        "name": "telegram_admission_update",
        "tbl_name": "telegram_handoff_admission",
        "sql": "CREATE TRIGGER telegram_admission_update BEFORE UPDATE ON telegram_handoff_admission WHEN NEW.singleton<>OLD.singleton OR NOT (\n  (OLD.window_ends_at>(SELECT now_ms FROM telegram_database_clock) AND NEW.window_ends_at=OLD.window_ends_at AND NEW.creations=OLD.creations+1)\n  OR (OLD.window_ends_at<=(SELECT now_ms FROM telegram_database_clock) AND NEW.window_ends_at=(SELECT now_ms+3600000 FROM telegram_database_clock) AND NEW.creations=1)\n) BEGIN SELECT RAISE(ABORT,'invalid handoff admission change'); END"
      },
      {
        "type": "trigger",
        "name": "telegram_handoff_admit",
        "tbl_name": "telegram_recovery_handoffs",
        "sql": "CREATE TRIGGER telegram_handoff_admit BEFORE INSERT ON telegram_recovery_handoffs BEGIN\n  DELETE FROM telegram_recovery_handoffs WHERE support_code IN (\n    SELECT support_code FROM telegram_recovery_handoffs WHERE expires_at<=(SELECT now_ms FROM telegram_database_clock)\n    ORDER BY expires_at,support_code LIMIT 100\n  );\n  SELECT RAISE(ABORT,'D1_COMMAND_GUARD:service_unavailable') WHERE\n    NOT EXISTS(SELECT 1 FROM telegram_handoff_admission WHERE singleton=1 AND (window_ends_at<=(SELECT now_ms FROM telegram_database_clock) OR creations<120))\n    OR (SELECT count(*) FROM (SELECT 1 FROM telegram_recovery_handoffs LIMIT 1000))>=1000;\n  UPDATE telegram_handoff_admission SET creations=CASE WHEN window_ends_at<=(SELECT now_ms FROM telegram_database_clock) THEN 1 ELSE creations+1 END,\n    window_ends_at=CASE WHEN window_ends_at<=(SELECT now_ms FROM telegram_database_clock) THEN (SELECT now_ms+3600000 FROM telegram_database_clock) ELSE window_ends_at END\n    WHERE singleton=1;\nEND"
      }
    ]
  }
] as const;
