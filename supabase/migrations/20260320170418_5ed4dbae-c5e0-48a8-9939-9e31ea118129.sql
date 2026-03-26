ALTER TABLE public.trading_sessions
  ADD COLUMN IF NOT EXISTS last_trade_stake numeric NULL DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS last_trade_payout numeric NULL DEFAULT NULL;