import { SessionRuntime } from "../../sessions/sessionTypes";
import { TradeDecision } from "./decisionEngine";
import { resolveDerivSymbol } from "../../deriv/marketSymbols";
import { getSupabase } from "../../infra/supabaseClient";
import { logger } from "../../infra/logger";
import { persistContractBuy, clearContractState } from "./contractReconciler";

const CTX = "ContractExecutor";

/** Maximum time (ms) to wait for a contract to settle before force-releasing the lock */
const SETTLEMENT_TIMEOUT_MS = 120_000; // 2 minutes

/** Duration unit mapping: DB enum → Deriv API */
const DURATION_UNIT_MAP: Record<string, string> = {
  ticks: "t",
  segundos: "s",
  minutos: "m",
};

// ─── Types ─────────────────────────────────────────────────

/**
 * Parameters explicitly provided by the caller.
 * The executor never reads stake or phase from strategyConfig — the caller decides.
 */
export interface ExecutionParams {
  phase: "entrada" | "recuperacao";
  stake: number;
  tradingMode: string | null;
  /** Override config suffix. When copiar_params=true, recovery reads _entrada fields. */
  configSuffix?: string;
  /** Origin of the stake: base, recovery, soros, or fallback */
  stakeSource?: "base" | "recovery" | "soros" | "fallback";
}

export interface ContractResult {
  // ─── Status ─────────────────────────
  success: boolean;
  outcome: "win" | "loss" | "error" | "timeout";
  errorMessage?: string;

  // ─── Identity ───────────────────────
  contractId: string | null;
  phase: "entrada" | "recuperacao";

  // ─── Financial ──────────────────────
  stake: number | null;
  buyPrice: number | null;
  payout: number | null;
  sellPrice: number | null;
  profit: number | null;

  /** Real account balance reported by Deriv after settlement. null if unavailable. */
  balanceAfter: number | null;

  // ─── Execution context ──────────────
  direction: string | null;
  symbol: string | null;
  duration: number | null;
  durationUnit: string | null;

  // ─── Temporal ───────────────────────
  /** Timestamp of successful buy. null if contract was never purchased (pre-buy error). */
  executedAt: number | null;
  settledAt: number | null;
}

interface ProposalParams {
  proposal: 1;
  contract_type: string;
  symbol: string;
  duration: number;
  duration_unit: string;
  amount: number;
  basis: "stake";
  currency: string;
  barrier?: string;
}

export interface SettlementResult {
  sellPrice: number;
  profit: number;
  /** Real account balance from Deriv after settlement, if available */
  balanceAfter: number | null;
  /** Market price shown as ENTRADA in the monitor history */
  entrySpot: number | null;
  /** Market price shown as SAÍDA in the monitor history */
  exitSpot: number | null;
  /** Last digit derived from the real exit spot */
  exitDigit: number | null;
}

// ─── Abort Controller ──────────────────────────────────────

const activeAbortControllers = new Map<string, AbortController>();

function toNullableNumber(value: unknown): number | null {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : null;
  }

  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }

  return null;
}

function extractLastDigitFromPrice(price: number | null): number | null {
  if (price == null) return null;
  const formatted = price.toFixed(2);
  const digit = Number.parseInt(formatted[formatted.length - 1], 10);
  return Number.isNaN(digit) ? null : digit;
}

function extractAuditTick(collection: unknown, pick: "first" | "last"): number | null {
  if (!Array.isArray(collection) || collection.length === 0) return null;

  const ticks = collection
    .map((item) => {
      if (!item || typeof item !== "object") return null;
      return toNullableNumber((item as Record<string, unknown>).tick);
    })
    .filter((value): value is number => value != null);

  if (ticks.length === 0) return null;
  return pick === "first" ? ticks[0] : ticks[ticks.length - 1];
}

function getAuditDetails(poc: Record<string, unknown>): Record<string, unknown> | null {
  const audit = poc.audit_details;
  return audit && typeof audit === "object" ? (audit as Record<string, unknown>) : null;
}

function resolveEntrySpot(poc: Record<string, unknown>): number | null {
  const direct = toNullableNumber(poc.entry_spot) ?? toNullableNumber(poc.entry_tick);
  if (direct != null) return direct;
  const audit = getAuditDetails(poc);
  return extractAuditTick(audit?.contract_start, "first");
}

function resolveExitSpot(poc: Record<string, unknown>): number | null {
  const direct = toNullableNumber(poc.exit_spot) ?? toNullableNumber(poc.exit_tick);
  if (direct != null) return direct;
  const audit = getAuditDetails(poc);
  return extractAuditTick(audit?.contract_end, "last");
}

export function buildSettlementResultFromOpenContract(poc: Record<string, unknown>): SettlementResult {
  const entrySpot = resolveEntrySpot(poc);
  const exitSpot = resolveExitSpot(poc);

  // Debug: log available spot fields for traceability
  logger.debug(CTX, "Settlement spot resolution", {
    entry_spot_raw: poc.entry_spot ?? null,
    entry_tick_raw: poc.entry_tick ?? null,
    exit_spot_raw: poc.exit_spot ?? null,
    exit_tick_raw: poc.exit_tick ?? null,
    entry_spot_resolved: entrySpot,
    exit_spot_resolved: exitSpot,
    has_audit: !!poc.audit_details,
  });

  return {
    sellPrice: toNullableNumber(poc.sell_price) ?? 0,
    profit: toNullableNumber(poc.profit) ?? 0,
    balanceAfter: toNullableNumber(poc.account_balance),
    entrySpot,
    exitSpot,
    exitDigit: extractLastDigitFromPrice(exitSpot),
  };
}

/** Call this from StrategyEngine.stop() to force-abort a pending settlement. */
export function abortSettlement(sessionId: string): void {
  const controller = activeAbortControllers.get(sessionId);
  if (controller) {
    controller.abort();
    activeAbortControllers.delete(sessionId);
  }
}

/**
 * Re-subscribe to proposal_open_contract for an active contract after WebSocket reconnect.
 * This is called from the onReady callback to restore settlement monitoring.
 * The existing message listener (attached to DerivClient, not the raw socket) will
 * pick up the new subscription's messages automatically.
 */
export function resubscribeSettlement(runtime: SessionRuntime): void {
  const contractId = runtime.currentContractId;
  if (!contractId || !runtime.tradeLock) return;
  if (!runtime.derivClient?.isReady()) return;

  logger.info(CTX, "Re-subscribing to proposal_open_contract after reconnect", {
    sessionId: runtime.sessionId,
    contractId,
  });

  // Fire-and-forget: the existing message listener will catch settlement
  runtime.derivClient.sendRaw({
    proposal_open_contract: 1,
    contract_id: Number(contractId),
    subscribe: 1,
  });
}

/**
 * Attach a NEW settlement listener + subscription for a contract that was found
 * still open during orphan reconciliation. Returns a Promise that resolves when
 * the contract settles, exactly like the original waitForSettlement.
 */
export function attachSettlementMonitor(
  runtime: SessionRuntime,
  contractId: string,
): Promise<ContractResult> {
  return new Promise((resolve, reject) => {
    if (!runtime.derivClient) {
      reject(new Error("DerivClient not available"));
      return;
    }

    let settled = false;
    let subscriptionId: string | null = null;

    const abortController = new AbortController();
    activeAbortControllers.set(runtime.sessionId, abortController);

    const finish = (result: ContractResult | null, error?: Error): void => {
      if (settled) return;
      settled = true;
      cleanup();
      if (result) resolve(result);
      else reject(error || new Error("Settlement monitor failed"));
    };

    const cleanup = (): void => {
      clearTimeout(timeoutHandle);
      runtime.derivClient?.removeMessageListener(listener);
      if (subscriptionId && runtime.derivClient?.isReady()) {
        runtime.derivClient.sendRaw({ forget: subscriptionId });
      }
      activeAbortControllers.delete(runtime.sessionId);
    };

    const timeoutHandle = setTimeout(() => {
      logger.error(CTX, "Orphan settlement timeout", {
        sessionId: runtime.sessionId,
        contractId,
        timeoutMs: SETTLEMENT_TIMEOUT_MS,
      });
      finish(null, new Error(`Orphan settlement timeout for contract ${contractId}`));
    }, SETTLEMENT_TIMEOUT_MS);

    abortController.signal.addEventListener("abort", () => {
      finish(null, new Error("Orphan settlement aborted — session stopped"));
    });

    const listener = (msg: Record<string, unknown>): void => {
      if (msg.msg_type !== "proposal_open_contract") return;
      const poc = msg.proposal_open_contract as Record<string, unknown> | undefined;
      if (!poc || String(poc.contract_id) !== contractId) return;

      const isSold = poc.is_sold as number;
      const isExpired = poc.is_expired as number;

      if (isSold === 1 || isExpired === 1) {
        const sellPrice = (poc.sell_price as number) || 0;
        const buyPrice = (poc.buy_price as number) || 0;
        const profit = (poc.profit as number) || 0;
        const payout = (poc.payout as number) || null;
        const outcome: "win" | "loss" = profit >= 0 ? "win" : "loss";

        // Resolve phase from runtime state (em_recuperacao persisted before the trade)
        const resolvedPhase: "entrada" | "recuperacao" = runtime.emRecuperacao ? "recuperacao" : "entrada";

        finish({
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
        });
      }
    };

    runtime.derivClient.addMessageListener(listener);

    logger.info(CTX, "Orphan settlement monitor attached", {
      sessionId: runtime.sessionId,
      contractId,
    });

    // Subscribe to contract updates
    runtime.derivClient
      .send({ proposal_open_contract: 1, contract_id: Number(contractId), subscribe: 1 })
      .then((resp) => {
        const sub = resp.subscription as Record<string, unknown> | undefined;
        subscriptionId = (sub?.id as string) || null;

        // Check if already settled in initial response
        const poc = resp.proposal_open_contract as Record<string, unknown> | undefined;
        if (poc) {
          const isSold = poc.is_sold as number;
          const isExpired = poc.is_expired as number;
          if (isSold === 1 || isExpired === 1) {
            const sellPrice = (poc.sell_price as number) || 0;
            const buyPrice = (poc.buy_price as number) || 0;
            const profit = (poc.profit as number) || 0;
            const payout = (poc.payout as number) || null;
            const outcome: "win" | "loss" = profit >= 0 ? "win" : "loss";

            const resolvedPhase2: "entrada" | "recuperacao" = runtime.emRecuperacao ? "recuperacao" : "entrada";

            finish({
              success: true,
              outcome,
              contractId,
              phase: resolvedPhase2,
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
            });
          }
        }
      })
      .catch((err: unknown) => {
        finish(null, err instanceof Error ? err : new Error(String(err)));
      });
  });
}

// ─── Main Execute Function ─────────────────────────────────

export async function executeContract(
  runtime: SessionRuntime,
  params: ExecutionParams,
  decision: TradeDecision,
): Promise<ContractResult> {
  const config = runtime.strategyConfig || {};
  const isRecovery = params.phase === "recuperacao";
  const suffix = params.configSuffix ?? (isRecovery ? "_recuperacao" : "_entrada");

  // ── Pre-lock guards (no lock acquired yet) ──────────────

  if (runtime.tradeLock) {
    logger.warn(CTX, "Trade lock active — skipping", { sessionId: runtime.sessionId });
    return errorResult("Trade lock active", params.phase);
  }

  if (!runtime.derivClient || !runtime.derivClient.isReady()) {
    logger.error(CTX, "Deriv client not ready", { sessionId: runtime.sessionId });
    return errorResult("Deriv not connected", params.phase);
  }

  // Validate stake — must be explicit and > 0, no silent fallback
  if (!params.stake || params.stake <= 0) {
    logger.error(CTX, "Invalid stake — missing or <= 0", {
      sessionId: runtime.sessionId,
      stake: params.stake,
    });
    return errorResult("Invalid stake: missing or <= 0", params.phase);
  }

  // Validate duration — must be present and > 0, no silent fallback
  const duration = config[`duration${suffix}`] as number | null | undefined;
  if (!duration || duration <= 0) {
    logger.error(CTX, "Invalid duration — missing or <= 0", {
      sessionId: runtime.sessionId,
      duration: duration ?? null,
      field: `duration${suffix}`,
    });
    return errorResult(`Invalid duration: duration${suffix} is missing or <= 0`, params.phase);
  }

  // Validate barrier for digit contracts that require it
  const contractType = decision.resolvedDirection;
  if (contractType && requiresBarrier(contractType)) {
    const digitFromDecision = decision.resolvedDigit;
    const digitFromStrategy = config[`digit_prediction${suffix}`] as string | null;
    const hasBarrier = (digitFromDecision !== null && digitFromDecision !== undefined) || !!digitFromStrategy;
    if (!hasBarrier) {
      logger.error(CTX, "Barrier required but missing for contract type", {
        sessionId: runtime.sessionId,
        contractType,
      });
      return errorResult(`Barrier required for ${contractType} but not provided`, params.phase);
    }
  }

  // ── Acquire lock ────────────────────────────────────────
  runtime.tradeLock = true;
  runtime.currentContractId = null;

  // Track proposal-level data for enriched result
  let resolvedSymbol: string | null = null;
  let resolvedDuration: number | null = null;
  let resolvedDurationUnit: string | null = null;
  let resolvedPayout: number | null = null;

  let executedAt: number | null = null;

  try {
    // ── 1. Build proposal params ──────────────────────────
    const currency = runtime.derivClient.accountCurrency || "USD";
    const proposalParams = buildProposalParams(config, suffix, decision, runtime, currency, params.stake);
    if (!proposalParams) {
      throw new Error("Failed to build proposal — missing required strategy fields");
    }

    resolvedSymbol = proposalParams.symbol;
    resolvedDuration = proposalParams.duration;
    resolvedDurationUnit = proposalParams.duration_unit;

    logger.info(CTX, "Sending proposal", {
      sessionId: runtime.sessionId,
      contractType: proposalParams.contract_type,
      symbol: proposalParams.symbol,
      duration: proposalParams.duration,
      durationUnit: proposalParams.duration_unit,
      amount: proposalParams.amount,
      currency,
      barrier: proposalParams.barrier,
    });

    // ── 2. Request proposal ───────────────────────────────
    const proposalResp = await runtime.derivClient.send(proposalParams as unknown as Record<string, unknown>);
    const proposal = proposalResp.proposal as Record<string, unknown> | undefined;

    if (!proposal || !proposal.id) {
      throw new Error(`Proposal rejected: ${JSON.stringify(proposalResp.error || "no proposal returned")}`);
    }

    // ── 3. Validate payout/precision ──────────────────────
    const payout = proposal.payout as number;
    const askPrice = proposal.ask_price as number;
    const proposalId = proposal.id as string;
    resolvedPayout = payout;

    const validationError = validateProposal(config, payout, askPrice);
    if (validationError) {
      logger.warn(CTX, `Proposal validation failed: ${validationError}`, { sessionId: runtime.sessionId });
      runtime.derivClient.sendRaw({ forget: proposalId });
      throw new Error(validationError);
    }

    logger.info(CTX, "Proposal accepted", {
      sessionId: runtime.sessionId,
      proposalId,
      payout,
      askPrice,
    });

    // ── 4. Buy contract ───────────────────────────────────
    logger.info(CTX, "Buy sent", {
      sessionId: runtime.sessionId,
      proposalId,
      askPrice,
    });

    const buyResp = await runtime.derivClient.send({ buy: proposalId, price: askPrice });
    const buyData = buyResp.buy as Record<string, unknown> | undefined;

    if (!buyData || !buyData.contract_id) {
      throw new Error(`Buy failed: ${JSON.stringify(buyResp.error || "no buy data")}`);
    }

    const contractId = Number(buyData.contract_id);
    const buyPrice = buyData.buy_price as number;
    executedAt = Date.now();
    runtime.currentContractId = String(contractId);

    // Update account balance from buy response (Deriv returns balance_after)
    const balanceAfterBuy = buyData.balance_after as number | undefined;
    if (balanceAfterBuy != null && runtime.derivClient) {
      runtime.derivClient.accountBalance = balanceAfterBuy;
    }

    // ── Persist contract ID to DB (critical for orphan recovery) ──
    await persistContractBuy(runtime.sessionId, String(contractId));

    logger.info(CTX, "Contract purchased", {
      sessionId: runtime.sessionId,
      contractId,
      buyPrice,
    });

    // ── 5. Monitor contract until settlement ──────────────
    // Settlement is resilient to reconnects: resubscribeSettlement() in onReady
    // re-subscribes proposal_open_contract, and the message listener (attached to
    // DerivClient, not raw socket) picks up the new subscription automatically.
    const settlement = await waitForSettlement(runtime, contractId);
    const settledAt = Date.now();

    // ── 6. Persist results ────────────────────────────────
    const profit = settlement.profit;
    const outcome: "win" | "loss" = profit >= 0 ? "win" : "loss";

    await persistTradeResult(runtime, params, decision, {
      contractId: String(contractId),
      buyPrice,
      sellPrice: settlement.sellPrice,
      profit,
      outcome,
      isRecovery,
      entrySpot: settlement.entrySpot,
      exitSpot: settlement.exitSpot,
      exitDigit: settlement.exitDigit,
    });

    logger.info(CTX, `Contract settled: ${outcome}`, {
      sessionId: runtime.sessionId,
      contractId,
      profit,
      outcome,
    });

    return {
      success: true,
      outcome,
      contractId: String(contractId),
      phase: params.phase,
      stake: params.stake,
      buyPrice,
      payout: resolvedPayout,
      sellPrice: settlement.sellPrice,
      profit,
      balanceAfter: settlement.balanceAfter,
      direction: decision.resolvedDirection || null,
      symbol: resolvedSymbol,
      duration: resolvedDuration,
      durationUnit: resolvedDurationUnit,
      executedAt,
      settledAt,
    };
  } catch (err) {
    const errorMessage = (err as Error).message;
    logger.error(CTX, `Contract execution failed: ${errorMessage}`, {
      sessionId: runtime.sessionId,
    });

    return {
      success: false,
      outcome: errorMessage.includes("timeout") ? "timeout" : "error",
      errorMessage,
      contractId: runtime.currentContractId,
      phase: params.phase,
      stake: params.stake,
      buyPrice: null,
      payout: resolvedPayout,
      sellPrice: null,
      profit: null,
      balanceAfter: null,
      direction: decision.resolvedDirection || null,
      symbol: resolvedSymbol,
      duration: resolvedDuration,
      durationUnit: resolvedDurationUnit,
      executedAt,
      settledAt: null,
    };
  } finally {
    // ── Always release lock and clear contract state ──────
    runtime.tradeLock = false;
    runtime.currentContractId = null;
    activeAbortControllers.delete(runtime.sessionId);
    // Clear DB contract tracking (non-blocking)
    clearContractState(runtime.sessionId).catch(() => {});
    logger.debug(CTX, "Cleanup completed", { sessionId: runtime.sessionId });
  }
}

// ─── Proposal Builder ──────────────────────────────────────

function buildProposalParams(
  config: Record<string, unknown>,
  suffix: string,
  decision: TradeDecision,
  runtime: SessionRuntime,
  currency: string,
  stake: number,
): ProposalParams | null {
  // Market → symbol
  // INTENTIONAL: recovery phase falls back to mercado_entrada when mercado_recuperacao is not set.
  // This is by design — recovery often trades the same market as the entry.
  const marketName = (config[`mercado${suffix}`] as string) || (config.mercado_entrada as string) || "";
  const symbol = resolveDerivSymbol(marketName);
  if (!symbol) {
    logger.error(CTX, `Unknown market: ${marketName}`, { sessionId: runtime.sessionId });
    return null;
  }

  // Contract type — resolved direction from decisionEngine
  const contractType = decision.resolvedDirection;
  if (!contractType) {
    logger.error(CTX, "No resolved direction", { sessionId: runtime.sessionId });
    return null;
  }

  // Duration — already validated by pre-lock guard, no fallback
  const duration = config[`duration${suffix}`] as number;
  // INTENTIONAL DEFAULT: when duration_unit is not set, defaults to "ticks" → "t".
  // This is the standard unit for Deriv synthetic indices and the most common use case.
  const durationUnitRaw = (config[`duration_unit${suffix}`] as string) || "ticks";
  const durationUnit = DURATION_UNIT_MAP[durationUnitRaw] || "t";

  const params: ProposalParams = {
    proposal: 1,
    contract_type: contractType,
    symbol,
    duration,
    duration_unit: durationUnit,
    amount: stake,
    basis: "stake",
    currency,
  };

  // Barrier (digit prediction for digit contracts)
  const digitFromDecision = decision.resolvedDigit;
  const digitFromStrategy = config[`digit_prediction${suffix}`] as string | null;

  if (isDigitContract(contractType)) {
    const barrier = digitFromDecision !== null && digitFromDecision !== undefined
      ? String(digitFromDecision)
      : digitFromStrategy || undefined;

    if (barrier !== undefined) {
      params.barrier = barrier;
    }
  }

  return params;
}

// ─── Proposal Validation ───────────────────────────────────

function validateProposal(
  config: Record<string, unknown>,
  payout: number,
  askPrice: number,
): string | null {
  if (!payout || !askPrice || askPrice <= 0) {
    return "Invalid proposal: missing payout or askPrice";
  }

  // Precision = payout percentage = (payout / askPrice - 1) * 100
  const precision = ((payout / askPrice) - 1) * 100;

  const precisaoMin = config.precisao_min as number | null;
  const precisaoMax = config.precisao_max as number | null;

  if (precisaoMin !== null && precisaoMin !== undefined && precision < precisaoMin) {
    return `Precision ${precision.toFixed(1)}% below minimum ${precisaoMin}%`;
  }
  if (precisaoMax !== null && precisaoMax !== undefined && precision > precisaoMax) {
    return `Precision ${precision.toFixed(1)}% above maximum ${precisaoMax}%`;
  }

  // retorno_min / retorno_max are informational-only fields (UI reference).
  // They do NOT influence trade execution decisions.

  return null;
}

// ─── Settlement Monitoring ─────────────────────────────────

function waitForSettlement(
  runtime: SessionRuntime,
  contractId: number,
): Promise<SettlementResult> {
  return new Promise((resolve, reject) => {
    let settled = false;
    let subscriptionId: string | null = null;

    const abortController = new AbortController();
    activeAbortControllers.set(runtime.sessionId, abortController);

    const finish = (result: SettlementResult | null, error?: Error) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (result) resolve(result);
      else reject(error || new Error("Settlement failed"));
    };

    const cleanup = () => {
      clearTimeout(timeoutHandle);
      runtime.derivClient?.removeMessageListener(listener);
      if (subscriptionId && runtime.derivClient?.isReady()) {
        runtime.derivClient.sendRaw({ forget: subscriptionId });
      }
      activeAbortControllers.delete(runtime.sessionId);
    };

    const timeoutHandle = setTimeout(() => {
      logger.error(CTX, "Settlement timeout", {
        sessionId: runtime.sessionId,
        contractId,
        timeoutMs: SETTLEMENT_TIMEOUT_MS,
      });
      finish(null, new Error(`Settlement timeout after ${SETTLEMENT_TIMEOUT_MS}ms for contract ${contractId}`));
    }, SETTLEMENT_TIMEOUT_MS);

    abortController.signal.addEventListener("abort", () => {
      finish(null, new Error("Settlement aborted — session stopped"));
    });

    const listener = (msg: Record<string, unknown>) => {
      if (msg.msg_type !== "proposal_open_contract") return;

      const poc = msg.proposal_open_contract as Record<string, unknown> | undefined;
      if (!poc || Number(poc.contract_id) !== contractId) return;

      const isSold = poc.is_sold as number;
      const isExpired = poc.is_expired as number;

      if (isSold === 1 || isExpired === 1) {
        finish(buildSettlementResultFromOpenContract(poc));
      }
    };

    if (!runtime.derivClient) {
      finish(null, new Error("DerivClient not available for contract monitoring"));
      return;
    }

    runtime.derivClient.addMessageListener(listener);

    logger.info(CTX, "Contract monitoring started", {
      sessionId: runtime.sessionId,
      contractId,
    });

    runtime.derivClient
      .send({ proposal_open_contract: 1, contract_id: contractId, subscribe: 1 })
      .then((resp) => {
        const sub = resp.subscription as Record<string, unknown> | undefined;
        subscriptionId = (sub?.id as string) || null;

        const poc = resp.proposal_open_contract as Record<string, unknown> | undefined;
        if (poc) {
          const isSold = poc.is_sold as number;
          const isExpired = poc.is_expired as number;
          if (isSold === 1 || isExpired === 1) {
            finish(buildSettlementResultFromOpenContract(poc));
          }
        }
      })
      .catch((err) => {
        finish(null, err instanceof Error ? err : new Error(String(err)));
      });
  });
}

// ─── Persistence ───────────────────────────────────────────

interface TradeResultData {
  contractId: string;
  buyPrice: number;
  sellPrice: number;
  profit: number;
  outcome: "win" | "loss";
  isRecovery: boolean;
  entrySpot: number | null;
  exitSpot: number | null;
  exitDigit: number | null;
}

/**
 * Persist trade to trade_history table ONLY.
 *
 * IMPORTANT — SINGLE SOURCE OF TRUTH FOR SESSION STATE:
 * This function writes ONLY to `trade_history`. It does NOT update
 * `trading_sessions` counters (lucro_atual, total_trades, etc.).
 *
 * The SOLE authoritative writer for session runtime state is
 * `persistRuntimeState()` in StrategyEngine (index.ts), which is called
 * AFTER all post-trade evaluations (protection, recovery, mode transitions)
 * are complete. This ensures the monitor always sees a consistent,
 * fully-evaluated state rather than a transient intermediate value.
 *
 * WHY NOT HERE:
 * Previously, this function also updated trading_sessions counters,
 * causing a "double-write" where persistTradeResult would write
 * partial state, and then persistRuntimeState would overwrite it
 * moments later. This created transient inconsistencies visible in
 * the monitor (flickering values, incorrect recovery state).
 */
async function persistTradeResult(
  runtime: SessionRuntime,
  params: ExecutionParams,
  decision: TradeDecision,
  result: TradeResultData,
): Promise<void> {
  const sb = getSupabase();
  const config = runtime.strategyConfig || {};
  const suffix = result.isRecovery ? "_recuperacao" : "_entrada";

  try {
    await sb.from("trade_history").insert({
      user_id: runtime.userId,
      session_id: runtime.sessionId,
      contract_id: result.contractId,
      tipo: (config[`tipo${suffix}`] as string) || null,
      mercado: (config[`mercado${suffix}`] as string) || (config.mercado_entrada as string) || null,
      direcao: decision.resolvedDirection || null,
      duration_value: (config[`duration${suffix}`] as number) || null,
      duration_unit: (config[`duration_unit${suffix}`] as string) || null,
      valor_investido: params.stake,
      preco_entrada: result.entrySpot,
      preco_saida: result.exitSpot,
      lucro: result.profit,
      resultado: result.outcome,
      is_recuperacao: result.isRecovery,
      ultimo_digito: result.exitDigit,
      modo: params.tradingMode || null,
      stake_source: params.stakeSource || "base",
    });

    logger.info(CTX, "Trade persisted to trade_history", {
      sessionId: runtime.sessionId,
      contractId: result.contractId,
      outcome: result.outcome,
      profit: result.profit,
      entrySpot: result.entrySpot,
      exitSpot: result.exitSpot,
      exitDigit: result.exitDigit,
    });
  } catch (err) {
    logger.error(CTX, "Failed to persist trade to trade_history", {
      sessionId: runtime.sessionId,
      error: (err as Error).message,
    });
  }
}

// ─── Helpers ───────────────────────────────────────────────

function isDigitContract(contractType: string): boolean {
  return [
    "DIGITOVER",
    "DIGITUNDER",
    "DIGITEVEN",
    "DIGITODD",
    "DIGITMATCH",
    "DIGITDIFF",
  ].includes(contractType);
}

/** Contracts that MUST have a barrier (digit prediction) to be accepted by Deriv */
function requiresBarrier(contractType: string): boolean {
  return ["DIGITMATCH", "DIGITDIFF", "DIGITOVER", "DIGITUNDER"].includes(contractType);
}

function errorResult(message: string, phase: "entrada" | "recuperacao"): ContractResult {
  return {
    success: false,
    outcome: "error",
    errorMessage: message,
    contractId: null,
    phase,
    stake: null,
    buyPrice: null,
    payout: null,
    sellPrice: null,
    profit: null,
    balanceAfter: null,
    direction: null,
    symbol: null,
    duration: null,
    durationUnit: null,
    executedAt: null,
    settledAt: null,
  };
}
