/**
 * recoveryInputBuilder.ts
 *
 * Production helper that builds a RecoveryInput from runtime + trade result.
 * Extracted from StrategyEngine.evaluateRecoveryPostTrade() so the EXACT
 * same input-building logic can be tested without instantiating the full engine.
 *
 * The StrategyEngine calls this function directly — no duplicated logic.
 */

import { RecoveryInput, InstallmentConfig } from "./recoveryManager";

// ─── Minimal interfaces for the builder inputs ──────────────

export interface RecoveryTradeResult {
  outcome: "win" | "loss";
  profit: number | null;
  payout: number | null;
}

export interface RecoveryExecParams {
  stake: number;
  phase: "entrada" | "recuperacao";
}

export interface RecoveryRuntimeState {
  emRecuperacao: boolean;
  valorRecuperar: number;
  parcelaAtual: number;
  emRecuperacaoParcelada: boolean;
  prejuizoAcumuladoCiclo: number;
  parcelasExecutadas: number;
  consecutiveLossesRecovery: number;
}

export interface BuildRecoveryInputResult {
  input: RecoveryInput;
  perfilRisco: string;
  percentualLucro: number;
  installmentConfig: InstallmentConfig;
}

/**
 * Build a RecoveryInput from strategy config, runtime state, and trade result.
 * This is the EXACT logic used by StrategyEngine — extracted for testability.
 */
export function buildRecoveryInput(
  strategyConfig: Record<string, unknown>,
  runtimeState: RecoveryRuntimeState,
  result: RecoveryTradeResult,
  execParams: RecoveryExecParams,
): BuildRecoveryInputResult {
  const config = strategyConfig || {};
  const perfilRisco = (config.perfil_risco as string) || "fixo";

  const perfisRec = (config.perfis_recuperacao as Record<string, any>) || {};
  const perfilConfig = perfisRec[perfilRisco] || {};

  const parcelasTotais = perfilRisco === "conservador"
    ? (perfilConfig.martingale_parcelas as number) ?? 2
    : 1;
  const percentualLucro = (perfilRisco === "moderado" || perfilRisco === "agressivo")
    ? (perfilConfig.percentual_lucro_recuperacao as number) ?? 0
    : 0;

  const installmentConfig: InstallmentConfig = {
    ativarRecuperacaoParcelada: (perfilConfig.ativar_recuperacao_parcelada as boolean) ?? false,
    parcelamentoAposPerda: (perfilConfig.parcelamento_apos_perda_numero as number) ?? 4,
    quantidadeParcelasRecuperacao:
      (perfilConfig.quantidade_parcelas_recuperacao as number)
      ?? (perfilConfig.percentual_parcela_recuperacao ? Math.ceil(100 / (perfilConfig.percentual_parcela_recuperacao as number)) : 4),
    quantidadeMaxParcelas: (perfilConfig.quantidade_max_parcelas as number) ?? 0,
    lucroAdicionalRecuperacaoPct: (perfilConfig.lucro_adicional_recuperacao_pct as number) ?? percentualLucro,
  };

  const input: RecoveryInput = {
    lastOutcome: result.outcome,
    lastProfit: result.profit ?? 0,
    lastStake: execParams.stake,
    lastPayout: result.payout,
    lastPhase: execParams.phase,

    emRecuperacao: runtimeState.emRecuperacao,
    valorRecuperar: runtimeState.valorRecuperar,
    parcelaAtual: runtimeState.parcelaAtual,

    emRecuperacaoParcelada: runtimeState.emRecuperacaoParcelada,
    prejuizoAcumuladoCiclo: runtimeState.prejuizoAcumuladoCiclo,
    parcelasExecutadas: runtimeState.parcelasExecutadas,
    consecutiveLossesRecovery: runtimeState.consecutiveLossesRecovery,

    recuperacaoAtiva: (config.recuperacao_ativa as boolean) ?? false,
    parcelasTotais,
    valorEntrada: (config.valor_entrada as number) ?? 0,
    perfilRisco,
    percentualLucroRecuperacao: percentualLucro,
    installmentConfig,
  };

  return {
    input,
    perfilRisco,
    percentualLucro,
    installmentConfig,
  };
}
