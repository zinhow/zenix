
ALTER TABLE public.trading_sessions
  ADD COLUMN IF NOT EXISTS next_recovery_stake numeric DEFAULT 0,
  ADD COLUMN IF NOT EXISTS exposure_atual numeric DEFAULT 0,
  ADD COLUMN IF NOT EXISTS em_recuperacao_parcelada boolean DEFAULT false,
  ADD COLUMN IF NOT EXISTS prejuizo_acumulado_ciclo numeric DEFAULT 0,
  ADD COLUMN IF NOT EXISTS parcelas_executadas integer DEFAULT 0,
  ADD COLUMN IF NOT EXISTS consecutive_losses_recovery integer DEFAULT 0,
  ADD COLUMN IF NOT EXISTS paused_at timestamp with time zone DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS stop_reason text DEFAULT NULL;
