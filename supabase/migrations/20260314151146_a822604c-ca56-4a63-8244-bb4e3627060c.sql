
-- Add last_tick_at to detect orphaned sessions
ALTER TABLE public.trading_sessions ADD COLUMN IF NOT EXISTS last_tick_at TIMESTAMP WITH TIME ZONE;

-- Add worker_id to track which worker owns the session
ALTER TABLE public.trading_sessions ADD COLUMN IF NOT EXISTS worker_id TEXT;
