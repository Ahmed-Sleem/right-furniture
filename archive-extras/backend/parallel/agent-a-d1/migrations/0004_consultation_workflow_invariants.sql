-- Native D1 translation of PostgreSQL 0004 consultation lifecycle invariants.

CREATE TRIGGER consultation_transition_legal
BEFORE UPDATE OF lifecycle ON consultation_requests FOR EACH ROW
WHEN NEW.lifecycle IS NOT OLD.lifecycle AND NOT (
  (OLD.lifecycle = 'requested' AND NEW.lifecycle IN ('contacting', 'closed_lost')) OR
  (OLD.lifecycle = 'contacting' AND NEW.lifecycle IN ('follow_up', 'closed_lost')) OR
  (OLD.lifecycle = 'follow_up' AND NEW.lifecycle IN ('contacting', 'booked', 'closed_lost')) OR
  (OLD.lifecycle = 'booked' AND NEW.lifecycle IN ('follow_up', 'completed')) OR
  (OLD.lifecycle = 'completed' AND NEW.lifecycle IN ('closed_won', 'closed_lost'))
)
BEGIN
  SELECT RAISE(ABORT, 'illegal consultation transition');
END;
