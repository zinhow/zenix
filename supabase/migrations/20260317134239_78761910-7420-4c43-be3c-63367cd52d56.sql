ALTER TABLE public.trading_sessions
  ADD COLUMN IF NOT EXISTS consecutive_wins integer DEFAULT 0,
  ADD COLUMN IF NOT EXISTS recovery_normal_losses integer DEFAULT 0,
  ADD COLUMN IF NOT EXISTS last_outcome text DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS last_trade_at timestamptz DEFAULT NULL;