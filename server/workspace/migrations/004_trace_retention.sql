-- Event rows remain immutable while their parent exists. Explicitly deleting
-- a trace is the retention boundary and cascades to its spans and events.
CREATE OR REPLACE FUNCTION reject_agent_trace_event_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' AND NOT EXISTS (
    SELECT 1 FROM agent_traces WHERE trace_id = OLD.trace_id
  ) THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'agent_trace_events is append-only';
END;
$$;
