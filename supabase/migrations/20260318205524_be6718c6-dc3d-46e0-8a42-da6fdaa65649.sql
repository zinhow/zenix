CREATE INDEX IF NOT EXISTS idx_engine_logs_session_event_index 
ON public.engine_logs (session_id, event_index ASC NULLS LAST);