/**
 * contractReconciler — Reconcile orphan contracts after worker restart.
 *
 * RESPONSIBILITY:
 * When the worker restarts and finds a trading_sessions row with a non-null
 * current_contract_id, this module queries the Deriv API to determine
 * the real state of that contract (settled or still open).
 *
 * It does NOT modify runtime counters or evaluate protection/recovery.
 * Those responsibilities belong to the caller (StrategyEngine.handleOrphanContract).
 *
 * LOGS: All emitEngineLog calls follow the ZENIX v2 structured format
 * with context, data, and action fields. Severities use only standard
 * values: "info", "warning", "error".
 */

import { SessionRuntime } from "../../sessions/sessionTypes";
import { getSupabase } from "../../infra/supabaseClient";
import { logger } from "../../infra/logger";
import { ContractResult } from "./contractExecutor";
import { emitEngineLog } from "../../infra/engineLogger";

const CTX = "ContractReconciler";

/** Maximum time (ms) to wait for Deriv to respond during reconciliation */
const RECONCILE_TIMEOUT_MS = 15_000;

export interface ReconcileOutcome {
  /** Whether the contract was successfully reconciled */
  reconciled: boolean;
  /** The contract result if reconciled (null if contract still open or error) */
  result: ContractResult | null;
  /** Whether the contract is still open and needs active monitoring */
  stillOpen: boolean;
  /** Human-readable reason */
  reason: string;
}

// ─── Helper: build structured log context ─────────────────

function logCtx(runtime: SessionRuntime): {
  session_id: string | null;
  timestamp: string;
  phase: "entrada" | "recuperacao" | null;
  mode: string | null;
  contract: string | null;
} {
  return {
    session_id: runtime.sessionId,
    timestamp: new Date().toISOString(),
    phase: runtime.emRecuperacao ? "recuperacao" : "entrada",
    mode: runtime.currentTradingMode,
    contract: runtime.currentContractId ?? null,
  };
}

/**
 * Attempt to reconcile an orphan contract by querying Deriv for its current state.
 *
 * Possible outcomes:
 * 1. Contract already settled (is_sold/is_expired) → return result with win/loss
 * 2. Contract still open → caller should reattach settlement monitoring
 * 3. Deriv error (contract not found, etc.) → clear state and move on
 */
export async function reconcileOpenContract(
  runtime: SessionRuntime,
  contractId: string,
): Promise<ReconcileOutcome> {
  if (!runtime.derivClient || !runtime.derivClient.isReady()) {
    logger.warn(CTX, "Cannot reconcile — Deriv client not ready", {
      sessionId: runtime.sessionId,
      contractId,
    });
    return {
      reconciled: false,
      result: null,
      stillOpen: false,
      reason: "Deriv client not ready",
    };
  }

  logger.info(CTX, "Reconciling orphan contract", {
    sessionId: runtime.sessionId,
    contractId,
  });

  emitEngineLog({
    userId: runtime.userId,
    sessionId: runtime.sessionId,
    eventType: "orphan_reconciliation_started",
    severity: "info",
    title: "Reconciliação de contrato órfão",
    message: `Verificando estado real do contrato ${contractId} na Deriv`,
    contractId,
    context: logCtx(runtime),
    data: { contract_id: contractId, deriv_ready: true },
    action: "Consultar Deriv para estado real do contrato",
  });

  try {
    // One-shot query (no subscribe) to check contract state
    const resp = await Promise.race([
      runtime.derivClient.send({
        proposal_open_contract: 1,
        contract_id: Number(contractId),
      }),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error("Reconciliation timeout")), RECONCILE_TIMEOUT_MS)
      ),
    ]);

    const poc = (resp as Record<string, unknown>).proposal_open_contract as Record<string, unknown> | undefined;

    if (!poc) {
      // Deriv returned no data — contract may not exist
      logger.warn(CTX, "No contract data returned — clearing orphan state", {
        sessionId: runtime.sessionId,
        contractId,
      });

      emitEngineLog({
        userId: runtime.userId,
        sessionId: runtime.sessionId,
        eventType: "orphan_reconciliation_failed",
        severity: "warning",
        title: "Contrato órfão não encontrado",
        message: `Contrato ${contractId} não retornou dados da Deriv — estado limpo`,
        contractId,
        context: logCtx(runtime),
        data: { contract_id: contractId, deriv_response: "empty" },
        action: "Limpar estado do contrato e liberar motor",
      });

      await clearContractState(runtime.sessionId);
      return {
        reconciled: true,
        result: null,
        stillOpen: false,
        reason: "Contract not found — state cleared",
      };
    }

    const isSold = poc.is_sold as number;
    const isExpired = poc.is_expired as number;

    if (isSold === 1 || isExpired === 1) {
      // Contract already settled — build result
      const sellPrice = (poc.sell_price as number) || 0;
      const buyPrice = (poc.buy_price as number) || 0;
      const profit = (poc.profit as number) || 0;
      const payout = (poc.payout as number) || null;
      const outcome: "win" | "loss" = profit >= 0 ? "win" : "loss";

      logger.info(CTX, `Orphan contract already settled: ${outcome}`, {
        sessionId: runtime.sessionId,
        contractId,
        profit,
        sellPrice,
      });

      emitEngineLog({
        userId: runtime.userId,
        sessionId: runtime.sessionId,
        eventType: "orphan_reconciled",
        severity: outcome === "win" ? "info" : "warning",
        title: `Órfão reconciliado: ${outcome.toUpperCase()}`,
        message: `Contrato ${contractId} — lucro: ${profit >= 0 ? "+" : ""}$${Math.abs(profit).toFixed(2)}`,
        contractId,
        profit,
        payout,
        context: logCtx(runtime),
        data: {
          contract_id: contractId,
          outcome,
          profit,
          buy_price: buyPrice,
          sell_price: sellPrice,
          payout,
          balance_after: (poc.account_balance as number) ?? null,
        },
        action: outcome === "win"
          ? "Aplicar resultado positivo e liberar motor"
          : "Aplicar resultado negativo e avaliar recuperação",
      });

      // Resolve phase from runtime state (em_recuperacao was persisted before the trade)
      const resolvedPhase: "entrada" | "recuperacao" = runtime.emRecuperacao ? "recuperacao" : "entrada";

      await clearContractState(runtime.sessionId);

      return {
        reconciled: true,
        result: {
          success: true,
          outcome,
          contractId,
          phase: resolvedPhase,
          stake: buyPrice,
          buyPrice,
          payout,
          sellPrice,
          profit,
          balanceAfter: (poc.account_balance as number) ?? null,
          direction: null,
          symbol: null,
          duration: null,
          durationUnit: null,
          executedAt: null,
          settledAt: Date.now(),
        },
        stillOpen: false,
        reason: `Contract settled as ${outcome} with profit ${profit}`,
      };
    }

    // Contract still open
    logger.info(CTX, "Orphan contract still open — needs monitoring", {
      sessionId: runtime.sessionId,
      contractId,
    });

    return {
      reconciled: false,
      result: null,
      stillOpen: true,
      reason: "Contract still open",
    };
  } catch (err) {
    const errorMsg = (err as Error).message;
    logger.error(CTX, `Reconciliation failed: ${errorMsg}`, {
      sessionId: runtime.sessionId,
      contractId,
    });

    emitEngineLog({
      userId: runtime.userId,
      sessionId: runtime.sessionId,
      eventType: "orphan_reconciliation_failed",
      severity: "error",
      title: "Reconciliação falhou",
      message: `Erro ao consultar contrato ${contractId}: ${errorMsg}`,
      contractId,
      context: logCtx(runtime),
      data: { contract_id: contractId, error: errorMsg },
      action: "Limpar estado do contrato para desbloquear motor",
    });

    // On error, clear state to unblock the session
    await clearContractState(runtime.sessionId);

    return {
      reconciled: false,
      result: null,
      stillOpen: false,
      reason: `Reconciliation error: ${errorMsg} — state cleared`,
    };
  }
}

/**
 * Clear orphan contract columns in trading_sessions.
 */
export async function clearContractState(sessionId: string): Promise<void> {
  try {
    await getSupabase()
      .from("trading_sessions")
      .update({
        current_contract_id: null,
        contract_buy_at: null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", sessionId);
  } catch (err) {
    logger.error(CTX, "Failed to clear contract state", {
      sessionId,
      error: (err as Error).message,
    });
  }
}

/**
 * Persist contract ID to DB immediately after buy.
 */
export async function persistContractBuy(sessionId: string, contractId: string): Promise<void> {
  try {
    await getSupabase()
      .from("trading_sessions")
      .update({
        current_contract_id: contractId,
        contract_buy_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq("id", sessionId);
  } catch (err) {
    logger.error(CTX, "Failed to persist contract buy", {
      sessionId,
      contractId,
      error: (err as Error).message,
    });
  }
}
