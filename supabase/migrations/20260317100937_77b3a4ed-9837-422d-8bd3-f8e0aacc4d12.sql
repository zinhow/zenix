
-- Drop legacy columns that have been migrated to perfis_recuperacao JSONB
ALTER TABLE public.strategies DROP COLUMN IF EXISTS martingale_parcelas;
ALTER TABLE public.strategies DROP COLUMN IF EXISTS percentual_lucro_recuperacao;
