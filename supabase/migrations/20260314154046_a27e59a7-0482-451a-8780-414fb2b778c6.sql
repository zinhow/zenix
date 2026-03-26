ALTER TABLE public.strategies 
  ADD COLUMN IF NOT EXISTS filtros_entrada_pct integer NOT NULL DEFAULT 100,
  ADD COLUMN IF NOT EXISTS filtros_recuperacao_pct integer NOT NULL DEFAULT 100;