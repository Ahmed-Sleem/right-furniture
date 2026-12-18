-- Source-only native A2a: PG0011 delivery ledger, epoch milliseconds, no file bytes or active profile.
-- Receipt-generation authority/recovery/handoff are NOT installed by this migration.
CREATE TABLE telegram_destinations (
  destination TEXT PRIMARY KEY CHECK (length(destination) BETWEEN 2 AND 17 AND substr(destination, 1, 1) = '-'
    AND substr(destination, 2, 1) BETWEEN '1' AND '9' AND substr(destination, 2) NOT GLOB '*[^0-9]*'
    AND CAST(substr(destination, 2) AS INTEGER) <= 9007199254740991),
  next_send_at INTEGER NOT NULL CHECK (next_send_at BETWEEN 0 AND 9007199254740991)
) STRICT;
CREATE TABLE telegram_delivery_events (
  event_id TEXT NOT NULL REFERENCES order_events(id) ON DELETE RESTRICT,
  destination TEXT NOT NULL REFERENCES telegram_destinations(destination) ON DELETE RESTRICT,
  part_count INTEGER NOT NULL CHECK (part_count BETWEEN 1 AND 64),
  PRIMARY KEY (event_id, destination)
) STRICT;
CREATE TABLE telegram_delivery_parts (
  event_id TEXT NOT NULL,
  destination TEXT NOT NULL,
  part INTEGER NOT NULL CHECK (part BETWEEN 0 AND 63),
  kind TEXT NOT NULL CHECK (kind IN ('text', 'document')),
  content TEXT NOT NULL CHECK (length(content) BETWEEN 1 AND 4096),
  state TEXT NOT NULL DEFAULT 'pending' CHECK (state IN ('pending', 'sending', 'accepted', 'retry', 'unknown', 'dead')),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 5),
  due_at INTEGER NOT NULL CHECK (due_at BETWEEN 0 AND 9007199254740991),
  lease_id TEXT,
  lease_until INTEGER CHECK (lease_until IS NULL OR lease_until BETWEEN 0 AND 9007199254740991),
  message_id INTEGER CHECK (message_id BETWEEN 1 AND 9007199254740991),
  file_id TEXT CHECK (length(file_id) BETWEEN 1 AND 512 AND file_id NOT GLOB '*[^A-Za-z0-9_-]*'),
  PRIMARY KEY (event_id, destination, part),
  FOREIGN KEY (event_id, destination) REFERENCES telegram_delivery_events(event_id, destination) ON DELETE RESTRICT,
  CHECK (kind <> 'document' OR length(content) <= 1024),
  CHECK ((state = 'sending' AND lease_id IS NOT NULL AND lease_until IS NOT NULL)
    OR (state <> 'sending' AND lease_id IS NULL AND lease_until IS NULL)),
  CHECK ((state = 'accepted') = (message_id IS NOT NULL)),
  CHECK (file_id IS NULL OR (kind = 'document' AND state = 'accepted')),
  CHECK (state <> 'accepted' OR kind <> 'document' OR file_id IS NOT NULL)
) STRICT;
CREATE INDEX telegram_delivery_due_idx ON telegram_delivery_parts (destination, due_at, event_id, part)
  WHERE state IN ('pending', 'retry', 'unknown', 'sending');
CREATE INDEX telegram_delivery_exhausted_idx ON telegram_delivery_parts (destination, lease_until, event_id, part)
  WHERE attempts = 5 AND state NOT IN ('accepted', 'dead');

CREATE TRIGGER telegram_destination_identity BEFORE UPDATE ON telegram_destinations
WHEN NEW.destination IS NOT OLD.destination OR NEW.next_send_at < OLD.next_send_at
BEGIN SELECT RAISE(ABORT, 'immutable Telegram destination or decreasing cooldown'); END;
CREATE TRIGGER telegram_destination_no_delete BEFORE DELETE ON telegram_destinations
BEGIN SELECT RAISE(ABORT, 'Telegram destination deletion requires reviewed retention'); END;
CREATE TRIGGER telegram_manifest_immutable BEFORE UPDATE ON telegram_delivery_events
BEGIN SELECT RAISE(ABORT, 'immutable Telegram manifest'); END;
CREATE TRIGGER telegram_manifest_no_delete BEFORE DELETE ON telegram_delivery_events
BEGIN SELECT RAISE(ABORT, 'immutable Telegram manifest'); END;
CREATE TRIGGER telegram_part_no_delete BEFORE DELETE ON telegram_delivery_parts
BEGIN SELECT RAISE(ABORT, 'immutable Telegram evidence'); END;
CREATE TRIGGER telegram_delivery_transition BEFORE UPDATE ON telegram_delivery_parts
WHEN NEW.event_id IS NOT OLD.event_id OR NEW.destination IS NOT OLD.destination
  OR NEW.part IS NOT OLD.part OR NEW.kind IS NOT OLD.kind OR NEW.content IS NOT OLD.content
  OR OLD.state IN ('accepted', 'dead') OR NOT (
    (OLD.state = 'sending' AND NEW.state IN ('accepted', 'retry', 'unknown', 'dead') AND NEW.attempts = OLD.attempts)
    OR (NEW.state = 'sending' AND NEW.attempts = OLD.attempts + 1 AND NEW.message_id IS NULL AND NEW.file_id IS NULL)
    OR (NEW.state = 'dead' AND OLD.attempts = 5 AND NEW.attempts = 5)
  )
BEGIN SELECT RAISE(ABORT, 'illegal Telegram delivery mutation'); END;

-- Fail closed until a FORWARD receipt migration supplies current-generation authority and send fencing.
-- This view is the one native sendability predicate; candidate selection and trigger both reuse it.
CREATE VIEW telegram_sendable_events AS
SELECT id AS event_id FROM order_events WHERE event_type <> 'instapay_receipt_forwarding_requested';
CREATE TRIGGER telegram_current_send_guard BEFORE UPDATE ON telegram_delivery_parts
WHEN NEW.state = 'sending' AND NOT EXISTS (
  SELECT 1 FROM telegram_sendable_events WHERE event_id = NEW.event_id
)
BEGIN SELECT RAISE(ABORT, 'Telegram receipt authority is not installed'); END;
