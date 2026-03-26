/**
 * sessionLifecycle.ts
 *
 * Extracted from StrategyEngine for testability.
 * Contains session stop/pause logic and runtime state persistence.
 */

import { SessionRuntime } from "../../sessions/sessionTypes";
import { logger } from "../../infra/logger";
import { getSupabase } from "../../infra/supabaseClient";
import { classifyStopReason } from "../../lib/classifyStopReason";
import { EngineLogPayload } from "../../infra/engineLogger";

const CTX = "SessionLifecycle";

/**
 * Build the runtime state snapshot for DB persistence.
 * Pure function — no side effects.
 */
export function runtimeStateSnapshot(runtime: SessionRuntime): Record<string, unknown> {
  return {
    lucro_atual: runtime.lucroAtual,
    lucro_maximo: runtime.lucroMaximo,
    total_trades: runtime.totalTrades,
    total_wins: runtime.totalWins,
    total_losses: runtime.totalLosses,
    losses_recuperacao: runtime.consecutiveLosses,
    em_recuperacao: runtime.emRecuperacao,
    valor_recuperar: runtime.valorRecuperar,
    parcela_atual: runtime.parcelaAtual,
    modo_atual: runtime.currentTradingMode,
    consecutive_wins: runtime.consecutiveWins,
    recovery_normal_losses: runtime.recoveryNormalLosses,
    last_outcome: runtime.lastOutcome,
    last_trade_at: runtime.lastTradeAt ? new Date(runtime.lastTradeAt).toISOString() : null,
    saldo_atual: runtime.derivClient?.accountBalance ?? null,
    // ── Recovery persistence (P0 fix) ──
    next_recovery_stake: runtime.nextRecoveryStake,
    exposure_atual: runtime.exposureAtual,
    em_recuperacao_parcelada: runtime.emRecuperacaoParcelada,
    prejuizo_acumulado_ciclo: runtime.prejuizoAcumuladoCiclo,
    parcelas_executadas: runtime.parcelasExecutadas,
    consecutive_losses_recovery: runtime.consecutiveLossesRecovery,
    // ── Soros / payout estimation persistence ──
    last_trade_stake: runtime.lastTradeStake,
    last_trade_payout: runtime.lastTradePayout,
  };
}

/**
 * Build the session_end log payload.
 * Pure function — returns the payload without emitting.
 */
export function buildSessionEndPayload(
  runtime: SessionRuntime,
  reason: string,
  eventIndex: number,
): EngineLogPayload {
  const endReason = classifyStopReason(reason);
  return {
    userId: runtime.userId,
    sessionId: runtime.sessionId,
    eventType: "session_end",
    severity: endReason === "take_profit" ? "info" : endReason === "error" ? "error" : "warning",
    title: "Sessão Encerrada",
    message: `Motivo: ${reason} | Lucro final: ${runtime.lucroAtual.toFixed(2)}`,
    profit: runtime.lucroAtual,
    context: {
      session_id: runtime.sessionId,
      timestamp: new Date().toISOString(),
      phase: runtime.emRecuperacao ? "recuperacao" : null,
      mode: runtime.currentTradingMode,
      contract: runtime.currentContractId ?? null,
    },
    data: {
      reason: endReason,
      reason_detail: reason,
      final_profit: runtime.lucroAtual,
      total_trades: runtime.totalTrades,
      total_wins: runtime.totalWins,
      total_losses: runtime.totalLosses,
      lucro_maximo: runtime.lucroMaximo,
      balance_final: runtime.derivClient?.accountBalance ?? null,
    },
    action: "Encerrar sessão e persistir estado final",
    eventIndex,
  };
}

/**
 * Persist session stop to database.
 * Side effect: writes to trading_sessions table.
 */
export async function persistSessionStop(
  runtime: SessionRuntime,
): Promise<void> {
  try {
    const { error } = await getSupabase()
      .from("trading_sessions")
      .update({
        status: "stopped",
        ended_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        ...runtimeStateSnapshot(runtime),
      })
      .eq("id", runtime.sessionId);

    if (error) {
      logger.error(CTX, "DB error persisting stop status", {
        sessionId: runtime.sessionId,
        errorMessage: error.message,
        errorCode: error.code,
        errorDetails: error.details,
      });
    }
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    logger.error(CTX, "Failed to persist stop status", {
      sessionId: runtime.sessionId,
      error: msg,
    });
  }
}

/**
 * Persist runtime state to database.
 * Side effect: writes to trading_sessions table.
 */
export async function persistRuntimeState(
  runtime: SessionRuntime,
): Promise<void> {
  try {
    const { error } = await getSupabase()
      .from("trading_sessions")
      .update({
        ...runtimeStateSnapshot(runtime),
        updated_at: new Date().toISOString(),
      })
      .eq("id", runtime.sessionId);

    if (error) {
      logger.error(CTX, "DB error persisting runtime state", {
        sessionId: runtime.sessionId,
        errorMessage: error.message,
        errorCode: error.code,
        errorDetails: error.details,
      });
    }
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    logger.error(CTX, "Failed to persist runtime state", {
      sessionId: runtime.sessionId,
      error: msg,
    });
  }
}
