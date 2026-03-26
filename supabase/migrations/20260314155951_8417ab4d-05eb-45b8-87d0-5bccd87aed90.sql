-- Create enum for session types (multi-engine architecture)
CREATE TYPE public.session_type AS ENUM ('strategy', 'agent', 'copy', 'signal');

-- Add session_type column to trading_sessions
ALTER TABLE public.trading_sessions 
ADD COLUMN session_type public.session_type NOT NULL DEFAULT 'strategy';