-- P4 consultation workflow invariants. These rules complement request-level
-- expected-revision checks and prevent a generic lifecycle shortcut to booking.

CREATE OR REPLACE FUNCTION rf_validate_consultation_transition()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.lifecycle = OLD.lifecycle THEN
    RETURN NEW;
  END IF;

  IF (OLD.lifecycle = 'requested' AND NEW.lifecycle IN ('contacting', 'closed_lost'))
    OR (OLD.lifecycle = 'contacting' AND NEW.lifecycle IN ('follow_up', 'closed_lost'))
    OR (OLD.lifecycle = 'follow_up' AND NEW.lifecycle IN ('contacting', 'booked', 'closed_lost'))
    OR (OLD.lifecycle = 'booked' AND NEW.lifecycle IN ('follow_up', 'completed'))
    OR (OLD.lifecycle = 'completed' AND NEW.lifecycle IN ('closed_won', 'closed_lost')) THEN
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'illegal consultation transition: % -> %', OLD.lifecycle, NEW.lifecycle USING ERRCODE = 'P0001';
END;
$$;

CREATE TRIGGER consultation_transition_legal
BEFORE UPDATE OF lifecycle ON consultation_requests
FOR EACH ROW EXECUTE FUNCTION rf_validate_consultation_transition();
