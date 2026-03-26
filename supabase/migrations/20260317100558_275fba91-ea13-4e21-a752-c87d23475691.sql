
-- Backfill perfis_recuperacao from legacy fields for strategies that have empty/default JSONB
-- Safety: only updates when the specific profile key is missing or empty inside perfis_recuperacao

-- Step 1: Backfill conservador.martingale_parcelas from legacy martingale_parcelas
UPDATE public.strategies
SET perfis_recuperacao = jsonb_set(
  COALESCE(perfis_recuperacao, '{}'::jsonb),
  '{conservador}',
  jsonb_build_object('martingale_parcelas', martingale_parcelas)
)
WHERE martingale_parcelas IS NOT NULL
  AND (
    perfis_recuperacao IS NULL
    OR perfis_recuperacao = '{}'::jsonb
    OR NOT (perfis_recuperacao->'conservador' ? 'martingale_parcelas')
  );

-- Step 2: Backfill moderado.percentual_lucro_recuperacao from legacy percentual_lucro_recuperacao
UPDATE public.strategies
SET perfis_recuperacao = jsonb_set(
  COALESCE(perfis_recuperacao, '{}'::jsonb),
  '{moderado}',
  jsonb_build_object('percentual_lucro_recuperacao', percentual_lucro_recuperacao)
)
WHERE percentual_lucro_recuperacao IS NOT NULL
  AND percentual_lucro_recuperacao > 0
  AND (
    perfis_recuperacao IS NULL
    OR perfis_recuperacao = '{}'::jsonb
    OR NOT (perfis_recuperacao->'moderado' ? 'percentual_lucro_recuperacao')
  );

-- Step 3: Backfill agressivo.percentual_lucro_recuperacao from legacy percentual_lucro_recuperacao
-- Uses same source value as moderado (user can adjust later)
UPDATE public.strategies
SET perfis_recuperacao = jsonb_set(
  COALESCE(perfis_recuperacao, '{}'::jsonb),
  '{agressivo}',
  jsonb_build_object('percentual_lucro_recuperacao', percentual_lucro_recuperacao)
)
WHERE percentual_lucro_recuperacao IS NOT NULL
  AND percentual_lucro_recuperacao > 0
  AND (
    perfis_recuperacao IS NULL
    OR perfis_recuperacao = '{}'::jsonb
    OR NOT (perfis_recuperacao->'agressivo' ? 'percentual_lucro_recuperacao')
  );
