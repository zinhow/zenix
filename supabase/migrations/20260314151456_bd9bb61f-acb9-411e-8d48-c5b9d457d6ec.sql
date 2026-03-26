
-- Create enum for command types
CREATE TYPE public.engine_command_type AS ENUM ('start', 'pause', 'resume', 'stop');

-- Create enum for command status
CREATE TYPE public.engine_command_status AS ENUM ('pending', 'processing', 'completed', 'failed');

-- Create engine_commands table (command queue between frontend and worker)
CREATE TABLE public.engine_commands (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID NOT NULL,
  session_id UUID REFERENCES public.trading_sessions(id),
  strategy_id UUID REFERENCES public.strategies(id),
  command_type public.engine_command_type NOT NULL,
  payload JSONB DEFAULT '{}'::jsonb,
  status public.engine_command_status NOT NULL DEFAULT 'pending',
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  processed_at TIMESTAMP WITH TIME ZONE,
  error_message TEXT
);

-- Index for worker polling (pending commands)
CREATE INDEX idx_engine_commands_pending ON public.engine_commands (status, created_at) WHERE status = 'pending';

-- Index for user lookup
CREATE INDEX idx_engine_commands_user ON public.engine_commands (user_id, created_at DESC);

-- Enable RLS
ALTER TABLE public.engine_commands ENABLE ROW LEVEL SECURITY;

-- Users can view their own commands
CREATE POLICY "Users can view own commands"
  ON public.engine_commands FOR SELECT
  USING (auth.uid() = user_id);

-- Users can create their own commands
CREATE POLICY "Users can create own commands"
  ON public.engine_commands FOR INSERT
  WITH CHECK (auth.uid() = user_id);

-- Enable Realtime for worker to receive commands instantly
ALTER PUBLICATION supabase_realtime ADD TABLE public.engine_commands;
