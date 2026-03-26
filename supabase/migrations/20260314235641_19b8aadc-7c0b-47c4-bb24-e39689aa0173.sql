
-- Create engine_logs table
CREATE TABLE public.engine_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  session_id uuid REFERENCES public.trading_sessions(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  event_type text NOT NULL,
  severity text NOT NULL DEFAULT 'info',
  title text NOT NULL,
  message text NOT NULL DEFAULT '',
  phase text,
  symbol text,
  contract_id text,
  stake numeric,
  payout numeric,
  profit numeric,
  metadata jsonb DEFAULT '{}'::jsonb
);

-- Indexes
CREATE INDEX idx_engine_logs_session_id ON public.engine_logs(session_id);
CREATE INDEX idx_engine_logs_user_id ON public.engine_logs(user_id);
CREATE INDEX idx_engine_logs_created_at ON public.engine_logs(created_at DESC);

-- Enable RLS
ALTER TABLE public.engine_logs ENABLE ROW LEVEL SECURITY;

-- RLS: users can read their own logs
CREATE POLICY "Users can view own engine logs"
ON public.engine_logs FOR SELECT
TO public
USING (auth.uid() = user_id);

-- RLS: service role inserts (worker uses service role key)
-- No INSERT policy needed for authenticated users — worker inserts via service role

-- Enable realtime
ALTER PUBLICATION supabase_realtime ADD TABLE public.engine_logs;
