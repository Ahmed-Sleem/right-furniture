-- Telegram delivery metadata/text only. Never store receipt bytes, base64 or token URLs.
-- Source PG profile; no claim of D1 portability or remote migration authorization.
CREATE TABLE telegram_destinations (
  destination text PRIMARY KEY CHECK (destination ~ '^-[1-9][0-9]{0,15}$'),
  next_send_at timestamptz NOT NULL
);
CREATE TABLE telegram_delivery_events (
  event_id uuid NOT NULL REFERENCES order_events(id),
  destination text NOT NULL REFERENCES telegram_destinations(destination),
  part_count integer NOT NULL CHECK (part_count BETWEEN 1 AND 64),
  PRIMARY KEY (event_id, destination)
);
CREATE TABLE telegram_delivery_parts (
  event_id uuid NOT NULL REFERENCES order_events(id),
  destination text NOT NULL REFERENCES telegram_destinations(destination),
  part integer NOT NULL CHECK (part BETWEEN 0 AND 63),
  kind text NOT NULL CHECK (kind IN ('text', 'document')),
  content text NOT NULL CHECK (length(content) BETWEEN 1 AND 4096),
  state text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending', 'sending', 'accepted', 'retry', 'unknown', 'dead')),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 5),
  due_at timestamptz NOT NULL,
  lease_id uuid,
  lease_until timestamptz,
  message_id bigint CHECK (message_id BETWEEN 1 AND 9007199254740991),
  file_id text CHECK (length(file_id) <= 512 AND file_id ~ '^[A-Za-z0-9_-]+$'),
  PRIMARY KEY (event_id, destination, part),
  FOREIGN KEY (event_id, destination) REFERENCES telegram_delivery_events(event_id, destination),
  CHECK (kind <> 'document' OR length(content) <= 1024),
  CHECK ((state = 'sending' AND lease_id IS NOT NULL AND lease_until IS NOT NULL)
    OR (state <> 'sending' AND lease_id IS NULL AND lease_until IS NULL)),
  CHECK ((state = 'accepted') = (message_id IS NOT NULL)),
  CHECK (file_id IS NULL OR (kind = 'document' AND state = 'accepted')),
  CHECK (state <> 'accepted' OR kind <> 'document' OR file_id IS NOT NULL)
);
CREATE INDEX telegram_delivery_due_idx ON telegram_delivery_parts (due_at, event_id, part)
  WHERE state IN ('pending', 'retry', 'unknown', 'sending');
-- No UPDATE privilege for payload columns; evidence of a completed send is immutable.
CREATE FUNCTION rf_telegram_delivery_transition() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.event_id IS DISTINCT FROM OLD.event_id OR NEW.destination IS DISTINCT FROM OLD.destination
    OR NEW.part IS DISTINCT FROM OLD.part OR NEW.kind IS DISTINCT FROM OLD.kind OR NEW.content IS DISTINCT FROM OLD.content
    OR OLD.state IN ('accepted', 'dead') THEN
    RAISE EXCEPTION 'immutable Telegram delivery evidence' USING ERRCODE = 'P0001';
  END IF;
  IF OLD.state = 'sending' AND NEW.state IN ('accepted', 'retry', 'unknown', 'dead') AND NEW.attempts = OLD.attempts THEN
    RETURN NEW;
  END IF;
  IF NEW.state = 'sending' AND NEW.attempts = OLD.attempts + 1 AND NEW.message_id IS NULL AND NEW.file_id IS NULL THEN
    RETURN NEW;
  END IF;
  IF NEW.state = 'dead' AND OLD.attempts = 5 AND NEW.attempts = 5 THEN RETURN NEW; END IF;
  RAISE EXCEPTION 'illegal Telegram delivery transition' USING ERRCODE = 'P0001';
END;
$$;
CREATE TRIGGER telegram_delivery_transition BEFORE UPDATE ON telegram_delivery_parts
FOR EACH ROW EXECUTE FUNCTION rf_telegram_delivery_transition();
GRANT SELECT, INSERT ON telegram_destinations, telegram_delivery_events, telegram_delivery_parts TO rf_app;
GRANT UPDATE (next_send_at) ON telegram_destinations TO rf_app;
GRANT UPDATE (state, attempts, due_at, lease_id, lease_until, message_id, file_id) ON telegram_delivery_parts TO rf_app;
GRANT ALL PRIVILEGES ON telegram_destinations, telegram_delivery_events, telegram_delivery_parts TO rf_migrator;
