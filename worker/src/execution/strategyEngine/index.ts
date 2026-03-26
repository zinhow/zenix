import { SessionEngine, SessionRuntime, SessionType } from "../../sessions/sessionTypes";
import { shutdownInProgress } from "../../infra/shutdownFlag";
import { Tick } from "../../infra/circularBuffer";
import { logger } from "../../infra/logger";
import { DerivClient } from "../../deriv/derivClient";
import { TickStream } from "../../deriv/tickStream";
import { resolveDerivSymbol } from "../../deriv/marketSymbols";
import { getSupabase } from "../../infra/supabaseClient";
import {
  buildPipelineContext,
  calculateRequiredTicks,
  FilterTickRequirement,
} from "./tickProcessor";
import { makeTradeDecision } from "./decisionEngine";
import { executeContract, abortSettlement, resubscribeSettlement, attachSettlementMonitor, ExecutionParams, ContractResult } from "./contractExecutor";
import { getFilterRequiredTicks, isVelozBypassFilter, getFilterName } from "../../filters/registry";
import { evaluateFilters } from "../../filters/filterEngine";
import { evaluateProtection, ProtectionInput } from "./protectionManager";
import { evaluateRecovery, RecoveryInput } from "./recoveryManager";
import { buildRecoveryInput } from "./recoveryInputBuilder";
import { resolveStake, StakeInput } from "./stakeManager";
import { adjustStake, estimatePayoutRate, AdjustmentInput } from "./stakeAdjuster";

import { reconcileOpenContract } from "./contractReconciler";
import { evaluateRisk, RiskInput } from "./riskEngine";
import { emitEngineLog, emitThrottledLog } from "../../infra/engineLogger";
import * as Z from "../../infra/zenixLogs";
import { classifyStopReason } from "../../lib/classifyStopReason";
import { evaluateTickGuards, acquireTickGuard, releaseTickGuard } from "./tickPipeline";
import { runtimeStateSnapshot as extractedRuntimeStateSnapshot, buildSessionEndPayload } from "./sessionLifecycle";
import { validateSessionConfigs, ValidationViolation } from "../../filters/configValidator";

const CTX = "StrategyEngine";

/** How often to flush last_tick_at to DB (ms) */
const DB_HEARTBEAT_INTERVAL_MS = 10_000;

/** How often to emit heartbeat log */
const HEARTBEAT_LOG_INTERVAL_MS = 60_000;

/**
 * Strategy Engine — IAs de investimento.
 * Pipeline: tick → tickProcessor → filterEngine → decisionEngine → contractExecutor
 */
export class StrategyEngine implements SessionEngine {
  readonly engineType = "strategy" as const;

  /** Cached minimum ticks needed for current filter set */
  private requiredTicksEntrada: number = 0;
  private requiredTicksRecuperacao: number = 0;

  /** Heartbeat log tracking */
  private lastHeartbeatLogAt: number = 0;
  private engineStartAt: number = Date.now();

  // ─── Helper: build context for structured logs ───────────
  private logCtx(runtime: SessionRuntime, phase?: "entrada" | "recuperacao" | null): {
    session_id: string | null;
    timestamp: string;
    phase: "entrada" | "recuperacao" | null;
    mode: string | null;
    contract: string | null;
  } {
    return {
      session_id: runtime.sessionId,
      timestamp: new Date().toISOString(),
      phase: phase ?? (runtime.emRecuperacao ? "recuperacao" : "entrada"),
      mode: runtime.currentTradingMode,
      contract: runtime.currentContractId ?? null,
    };
  }

  /** Returns the next event_index for this runtime (monotonically incrementing) */
  private nextEventIndex(runtime: SessionRuntime): number {
    return ++runtime.eventIndex;
  }

  /** Emit log with auto-incrementing eventIndex */
  private emit(runtime: SessionRuntime, payload: Omit<import("../../infra/engineLogger").EngineLogPayload, "eventIndex">): void {
    emitEngineLog({ ...payload, eventIndex: this.nextEventIndex(runtime) });
  }

  /** Emit throttled log with auto-incrementing eventIndex */
  private emitThrottled(runtime: SessionRuntime, payload: Omit<import("../../infra/engineLogger").EngineLogPayload, "eventIndex">): void {
    emitThrottledLog({ ...payload, eventIndex: this.nextEventIndex(runtime) });
  }

  async initialize(runtime: SessionRuntime): Promise<void> {
    logger.info(CTX, `Initializing strategy engine`, {
      sessionId: runtime.sessionId,
      strategyId: runtime.strategyId,
    });

    // ── S3 OBSERVABILITY: Recovery continuation after restart ──
    if (runtime.__recoveredFromDb) {
      logger.info(CTX, "RECOVERY CONTINUATION AFTER RESTART", {
        sessionId: runtime.sessionId,
        emRecuperacao: runtime.emRecuperacao,
        nextRecoveryStake: runtime.nextRecoveryStake,
        valorRecuperar: runtime.valorRecuperar,
        exposureAtual: runtime.exposureAtual,
        saldoInicial: runtime.saldoInicial,
        parcelasExecutadas: runtime.parcelasExecutadas,
      });
    }

    // Calculate required ticks for active filters (mode-aware)
    this.computeRequiredTicks(runtime);
    this.engineStartAt = Date.now();

    // ── RUNTIME BLINDAGEM: validate & sanitize filter configs ──
    this.validateFilterConfigs(runtime);

    logger.info(CTX, `Strategy engine initialized`, {
      sessionId: runtime.sessionId,
      requiredTicksEntrada: this.requiredTicksEntrada,
      requiredTicksRecuperacao: this.requiredTicksRecuperacao,
    });

    // Connect to Deriv and subscribe to ticks
    await this.connectDeriv(runtime);

    // ── saldo_inicial capture moved to onReady callback in connectDeriv() ──
    // This ensures accountBalance is available (set during authorize response).

    // Reconcile orphan contract if present (after Deriv is connected)
    if (runtime.currentContractId) {
      await this.handleOrphanContract(runtime);
    }

    // Start DB heartbeat (periodic last_tick_at update)
    this.startDbHeartbeat(runtime);
  }

  // ─── Orphan Contract Reconciliation ───────────────────────

  private async handleOrphanContract(runtime: SessionRuntime): Promise<void> {
    const contractId = runtime.currentContractId!;
    logger.info(CTX, "Attempting orphan contract reconciliation", {
      sessionId: runtime.sessionId,
      contractId,
    });

    const outcome = await reconcileOpenContract(runtime, contractId);

    if (outcome.reconciled && outcome.result) {
      logger.info(CTX, "Orphan contract reconciled — applying settlement", {
        sessionId: runtime.sessionId,
        contractId,
        tradeOutcome: outcome.result.outcome,
        profit: outcome.result.profit,
      });

      this.updateRuntimePostTrade(runtime, outcome.result);
      const shouldContinue = await this.evaluateProtectionPostTrade(runtime, outcome.result);
      if (shouldContinue) {
        const execParams: ExecutionParams = {
          phase: outcome.result.phase,
          stake: outcome.result.stake ?? 0,
          tradingMode: null,
        };
        this.evaluateRecoveryPostTrade(runtime, outcome.result, execParams);
        await this.persistRuntimeState(runtime);
      }
      runtime.tradeLock = false;
      runtime.currentContractId = null;

      // LOG 05I — Trade Lock Off
      const l05I = Z.log05I(contractId, "Órfão reconciliado");
      this.emit(runtime, {
        userId: runtime.userId,
        sessionId: runtime.sessionId,
        eventType: "trade_lock_off",
        title: l05I.title,
        message: l05I.message,
        context: this.logCtx(runtime),
        data: l05I.data,
        action: l05I.action,
        contractId,
      });
    } else if (outcome.stillOpen) {
      logger.info(CTX, "Orphan contract still open — attaching settlement monitor", {
        sessionId: runtime.sessionId,
        contractId,
      });

      this.emit(runtime, {
        userId: runtime.userId,
        sessionId: runtime.sessionId,
        eventType: "orphan_reattach",
        title: "Re-monitorando contrato órfão",
        message: `Contrato ${contractId} ainda aberto — monitorando liquidação`,
        context: this.logCtx(runtime),
        data: { contract_id: contractId, still_open: true },
        action: "Monitorar liquidação do contrato órfão",
        contractId,
      });

      (async () => {
        try {
          const settlementResult = await attachSettlementMonitor(runtime, contractId);

          logger.info(CTX, "Orphan contract settled via reattach", {
            sessionId: runtime.sessionId,
            contractId,
            outcome: settlementResult.outcome,
            profit: settlementResult.profit,
          });

          this.emit(runtime, {
            userId: runtime.userId,
            sessionId: runtime.sessionId,
            eventType: "orphan_settled",
            severity: settlementResult.outcome === "win" ? "info" : "warning",
            title: `Órfão liquidado: ${settlementResult.outcome}`,
            message: `Contrato ${contractId} — lucro: ${(settlementResult.profit ?? 0).toFixed(2)}`,
            context: this.logCtx(runtime),
            data: { contract_id: contractId, outcome: settlementResult.outcome, profit: settlementResult.profit, payout: settlementResult.payout },
            action: "Aplicar resultado e liberar motor",
            contractId,
            profit: settlementResult.profit,
            payout: settlementResult.payout,
          });

          this.updateRuntimePostTrade(runtime, settlementResult);
          const shouldContinue = await this.evaluateProtectionPostTrade(runtime, settlementResult);
          if (shouldContinue) {
            const execParams: ExecutionParams = {
              phase: settlementResult.phase,
              stake: settlementResult.stake ?? 0,
              tradingMode: null,
            };
            this.evaluateRecoveryPostTrade(runtime, settlementResult, execParams);
            await this.persistRuntimeState(runtime);
          }

          runtime.tradeLock = false;
          runtime.currentContractId = null;
        } catch (err: unknown) {
          const errMsg = err instanceof Error ? err.message : String(err);
          logger.error(CTX, "Orphan settlement monitor failed", {
            sessionId: runtime.sessionId,
            contractId,
            error: errMsg,
          });

          runtime.tradeLock = false;
          runtime.currentContractId = null;
        }
      })();
    } else {
      logger.warn(CTX, `Orphan reconciliation inconclusive: ${outcome.reason}`, {
        sessionId: runtime.sessionId,
        contractId,
      });
      runtime.tradeLock = false;
      runtime.currentContractId = null;
    }
  }

  // ─── Deriv Connection ────────────────────────────────────

  private async connectDeriv(runtime: SessionRuntime): Promise<void> {
    if (!runtime.derivToken) {
      logger.error(CTX, "No Deriv token available", { sessionId: runtime.sessionId });
      return;
    }

    const marketDisplayName = (runtime.strategyConfig?.mercado_entrada as string) || "";
    if (!marketDisplayName) {
      logger.error(CTX, "No market configured", { sessionId: runtime.sessionId });
      return;
    }

    const symbol = resolveDerivSymbol(marketDisplayName);
    if (!symbol) {
      logger.error(CTX, "Unknown market — no Deriv symbol mapping", {
        sessionId: runtime.sessionId,
        market: marketDisplayName,
      });
      return;
    }

    logger.info(CTX, "Resolved market symbol", {
      sessionId: runtime.sessionId,
      displayName: marketDisplayName,
      symbol,
    });

    const client = new DerivClient(runtime.derivToken, runtime.sessionId, {
      onReady: () => {
        logger.info(CTX, "Deriv connection ready — subscribing to ticks", {
          sessionId: runtime.sessionId,
          symbol,
        });

        // ── Capture saldo_inicial HERE — accountBalance is now available ──
        this.captureInitialBalance(runtime).catch((err: unknown) => {
          const errMsg = err instanceof Error ? err.message : String(err);
          logger.error(CTX, "Failed to capture initial balance in onReady", {
            sessionId: runtime.sessionId,
            error: errMsg,
          });
        });

        const stream = runtime.tickStream;
        if (stream) {
          stream.resubscribe().catch((err: unknown) => {
            const errMsg = err instanceof Error ? err.message : String(err);
            logger.error(CTX, "Failed to (re)subscribe to ticks", {
              sessionId: runtime.sessionId,
              error: errMsg,
            });
          });
        }

        resubscribeSettlement(runtime);
      },
      onMessage: (msg) => {
        runtime.tickStream?.handleMessage(msg);
      },
      onDisconnect: (reason) => {
        logger.warn(CTX, "Deriv disconnected", {
          sessionId: runtime.sessionId,
          reason,
        });
      },
      onFatalError: (error) => {
        logger.error(CTX, "Deriv fatal error — stopping session", {
          sessionId: runtime.sessionId,
          error,
        });

        (async () => {
          try {
            // LOG 30 — Forced Shutdown
            const l30 = Z.log30(`Erro fatal Deriv: ${error}`, runtime.derivClient?.accountBalance ?? null, runtime.lucroAtual);
            this.emit(runtime, {
              userId: runtime.userId,
              sessionId: runtime.sessionId,
              eventType: "forced_shutdown",
              severity: "error",
              title: l30.title,
              message: l30.message,
              context: this.logCtx(runtime),
              data: { ...l30.data, error },
              action: l30.action,
            });
            await this.stopSession(runtime, `Fatal Deriv error: ${error}`);
          } catch (stopErr: unknown) {
            const msg = stopErr instanceof Error ? stopErr.message : String(stopErr);
            logger.error(CTX, "Failed to stop session after fatal error", {
              sessionId: runtime.sessionId,
              error: msg,
            });
          }
        })();
      },
    });

    const tickStream = new TickStream(client, runtime.sessionId, (tick: Tick) => {
      this.onTick(tick, runtime).catch((err) => {
        logger.error(CTX, "Error processing tick", {
          sessionId: runtime.sessionId,
          error: (err as Error).message,
        });
      });
    });

    runtime.derivClient = client;
    runtime.tickStream = tickStream;

    tickStream.setSymbol(symbol);

    try {
      await client.connect();
    } catch (err) {
      logger.error(CTX, "Failed to connect to Deriv", {
        sessionId: runtime.sessionId,
        error: (err as Error).message,
      });
    }
  }

  // ─── DB Heartbeat ────────────────────────────────────────

  private startDbHeartbeat(runtime: SessionRuntime): void {
    this.stopDbHeartbeat(runtime);

    runtime.heartbeatTimer = setInterval(async () => {
      try {
        const { error } = await getSupabase()
          .from("trading_sessions")
          .update({
            last_tick_at: new Date(runtime.lastActivityAt).toISOString(),
            updated_at: new Date().toISOString(),
          })
          .eq("id", runtime.sessionId);

        if (error) {
          logger.warn(CTX, "DB error updating heartbeat", {
            sessionId: runtime.sessionId,
            errorMessage: error.message,
            errorCode: error.code,
          });
        }

        // LOG 31 — Heartbeat (once per minute, piggyback on DB heartbeat)
        const now = Date.now();
        if (now - this.lastHeartbeatLogAt >= HEARTBEAT_LOG_INTERVAL_MS) {
          this.lastHeartbeatLogAt = now;
          const uptimeMs = now - this.engineStartAt;
          const l31 = Z.log31(uptimeMs, runtime.tickBuffer.size, runtime.derivClient?.accountBalance ?? null);
          this.emit(runtime, {
            userId: runtime.userId,
            sessionId: runtime.sessionId,
            eventType: "heartbeat",
            title: l31.title,
            message: l31.message,
            context: this.logCtx(runtime),
            data: { ...l31.data, lucro_atual: runtime.lucroAtual, total_trades: runtime.totalTrades },
            action: l31.action,
          });
        }
      } catch (err) {
        logger.warn(CTX, "Failed to update last_tick_at", {
          sessionId: runtime.sessionId,
          error: (err as Error).message,
        });
      }
    }, DB_HEARTBEAT_INTERVAL_MS);
  }

  private stopDbHeartbeat(runtime: SessionRuntime): void {
    if (runtime.heartbeatTimer) {
      clearInterval(runtime.heartbeatTimer);
      runtime.heartbeatTimer = null;
    }
  }

  // ─── Initial Balance Capture ─────────────────────────────

  /**
   * Capture the real Deriv account balance and persist it as saldo_inicial.
   * Called ONCE during initialize(), after Deriv authorization.
   * This value is NEVER overwritten during the session lifecycle.
   */
  private async captureInitialBalance(runtime: SessionRuntime): Promise<void> {
    // ── P0 FIX: Skip if session was recovered from DB (saldoInicial already set) ──
    if (runtime.__recoveredFromDb && runtime.saldoInicial > 0) {
      logger.info(CTX, "Skipping captureInitialBalance — restored from DB", {
        sessionId: runtime.sessionId,
        saldoInicial: runtime.saldoInicial,
        recoveredFromDb: runtime.__recoveredFromDb,
      });
      return;
    }

    const balance = runtime.derivClient?.accountBalance ?? null;

    if (balance == null) {
      logger.warn(CTX, "Could not capture initial balance — Deriv balance not available yet", {
        sessionId: runtime.sessionId,
      });
      return;
    }

    logger.info(CTX, "Captured initial balance from Deriv", {
      sessionId: runtime.sessionId,
      saldoInicial: balance,
    });

    // Store on runtime for risk engine (fixed reference — never changes)
    runtime.saldoInicial = balance;

    try {
      const { error } = await getSupabase()
        .from("trading_sessions")
        .update({
          saldo_inicial: balance,
          saldo_atual: balance,
          updated_at: new Date().toISOString(),
        })
        .eq("id", runtime.sessionId);

      if (error) {
        logger.error(CTX, "DB error persisting initial balance", {
          sessionId: runtime.sessionId,
          errorMessage: error.message,
          errorCode: error.code,
        });
      }
    } catch (err) {
      logger.error(CTX, "Failed to persist initial balance", {
        sessionId: runtime.sessionId,
        error: (err as Error).message,
      });
    }
  }

  // ─── Risk Verdict Handler (extracted for testability) ──────

  /**
   * Evaluates risk constraints and handles the verdict.
   * Returns { shouldProceed: true } if execution should continue.
   * Handles logging, events, and session state changes for all verdicts.
   * 
   * Extracted from onTick to enable real integration testing.
   */
  async handleRiskVerdict(
    runtime: SessionRuntime,
    finalStake: number,
    phase: "entrada" | "recuperacao",
  ): Promise<{ shouldProceed: boolean }> {
    const currentBalance = runtime.derivClient?.accountBalance || 0;
    const strategyConfig = runtime.strategyConfig || {};

    const riskInput: RiskInput = {
      stake: finalStake,
      banca: currentBalance,
      initialBankroll: runtime.saldoInicial || currentBalance,
      lossAcumulado: Math.abs(Math.min(runtime.lucroAtual, 0)),
      exposureAtual: runtime.exposureAtual,
      consecutiveLosses: runtime.consecutiveLosses,
      emRecuperacao: runtime.emRecuperacao,
      riskProfileMode: (strategyConfig.perfil_risco as string) || "moderado",
    };
    const riskVerdict = evaluateRisk(riskInput);

    if (riskVerdict.action === "allow_with_warning") {
      const warning = (riskVerdict as any).warning || "Risk warning";
      logger.warn(CTX, "RISK_WARNING", {
        warning,
        stake: finalStake,
        banca: currentBalance,
        exposureAtual: runtime.exposureAtual,
        timestamp: Date.now(),
      });
      this.emit(runtime, {
        userId: runtime.userId,
        sessionId: runtime.sessionId,
        eventType: "risk_warning",
        severity: "warning",
        title: "Alerta de risco",
        message: warning,
        phase,
        stake: finalStake,
        context: this.logCtx(runtime, phase),
        data: { risk_action: "allow_with_warning", warning },
        action: "Trade permitido com alerta",
      });
      // Allow execution to continue — warning only
      return { shouldProceed: true };
    }

    if (riskVerdict.action === "allow_trade") {
      return { shouldProceed: true };
    }

    // ── Non-allow verdicts: block/pause/stop ──
    const reason = (riskVerdict as any).reason || "Risk check failed";

    // Structured risk log
    logger.warn(CTX, "RISK_EVENT", {
      action: riskVerdict.action,
      reason,
      stake: finalStake,
      banca: currentBalance,
      initialBankroll: runtime.saldoInicial,
      exposureAtual: runtime.exposureAtual,
      lossAcumulado: riskInput.lossAcumulado,
      consecutiveLosses: runtime.consecutiveLosses,
      timestamp: Date.now(),
    });

    this.emit(runtime, {
      userId: runtime.userId,
      sessionId: runtime.sessionId,
      eventType: riskVerdict.action === "stop_session" ? "risk_stop" : riskVerdict.action === "pause_session" ? "risk_pause" : "risk_block",
      severity: riskVerdict.action === "stop_session" ? "error" : "warning",
      title: riskVerdict.action === "stop_session" ? "Sessão encerrada — risco" : riskVerdict.action === "pause_session" ? "Sessão pausada — risco" : "Trade bloqueado — risco",
      message: reason,
      phase,
      stake: finalStake,
      context: this.logCtx(runtime, phase),
      data: {
        risk_action: riskVerdict.action,
        reason,
        stake: finalStake,
        banca: currentBalance,
        initial_bankroll: runtime.saldoInicial,
        exposure_atual: runtime.exposureAtual,
        loss_acumulado: riskInput.lossAcumulado,
        consecutive_losses: runtime.consecutiveLosses,
      },
      action: riskVerdict.action === "stop_session" ? "Encerrar sessão" : riskVerdict.action === "pause_session" ? "Pausar sessão" : "Bloquear trade",
    });

    if (riskVerdict.action === "stop_session") {
      await this.stopSession(runtime, `Risk Engine: ${reason}`);
      return { shouldProceed: false };
    }
    if (riskVerdict.action === "pause_session") {
      // Sanitize pause duration: must be finite positive number, fallback to 2 min
      const DEFAULT_PAUSE_MINUTES = 2;
      const rawDuracao = (runtime.strategyConfig as any)?.pausa_duracao;
      const parsed = Number(rawDuracao);
      const pausaDuracaoMinutos = (Number.isFinite(parsed) && parsed > 0)
        ? parsed
        : DEFAULT_PAUSE_MINUTES;
      const pausaDuracaoSeconds = pausaDuracaoMinutos * 60;
      logger.warn(CTX, "Risk engine triggered REAL pause", {
        sessionId: runtime.sessionId,
        reason,
        pausaDuracaoSeconds,
        rawPausaDuracao: rawDuracao,
      });
      await this.pauseSession(runtime, pausaDuracaoSeconds);
      return { shouldProceed: false };
    }
    // block_trade — skip this tick, do NOT continue to executor
    logger.warn(CTX, "Risk engine blocked trade — skipping tick", { sessionId: runtime.sessionId, reason });
    return { shouldProceed: false };
  }

  // ─── Required Ticks ──────────────────────────────────────

  private computeRequiredTicks(runtime: SessionRuntime): void {
    const config = runtime.strategyConfig || {};
    const tradingMode = runtime.currentTradingMode || (config.modo_negociacao as string) || "normal";

    const entradaFilters = (config.filtros_entrada as string[]) || [];
    const recuperacaoFilters = (config.filtros_recuperacao as string[]) || [];
    const entradaConfig = (config.filtros_entrada_config as Record<string, Record<string, unknown>>) || {};
    const recuperacaoConfig = (config.filtros_recuperacao_config as Record<string, Record<string, unknown>>) || {};

    this.requiredTicksEntrada = this.computeEffectiveRequired(
      entradaFilters, entradaConfig, tradingMode
    );
    this.requiredTicksRecuperacao = this.computeEffectiveRequired(
      recuperacaoFilters, recuperacaoConfig, tradingMode
    );
  }

  private computeEffectiveRequired(
    filterIds: string[],
    filtersConfig: Record<string, Record<string, unknown>>,
    tradingMode: string,
  ): number {
    // VELOZ mode: bypass ALL filters → no tick requirement
    if (tradingMode === "veloz") {
      logger.info(CTX, "VELOZ mode — all filters bypassed, requiredTicks = 0");
      return 0;
    }

    const reqs: FilterTickRequirement[] = [];

    for (const id of filterIds) {
      reqs.push({
        filterId: id,
        requiredTicks: getFilterRequiredTicks(id),
      });
    }

    return calculateRequiredTicks(reqs);
  }

  // ─── Runtime Config Blindagem ────────────────────────────

  private validateFilterConfigs(runtime: SessionRuntime): void {
    const config = runtime.strategyConfig || {};
    const tradingMode = runtime.currentTradingMode || (config.modo_negociacao as string) || "normal";

    const entradaFilters = (config.filtros_entrada as string[]) || [];
    const recuperacaoFilters = (config.filtros_recuperacao as string[]) || [];
    const entradaRaw = (config.filtros_entrada_config as Record<string, unknown>) || {};
    const recuperacaoRaw = (config.filtros_recuperacao_config as Record<string, unknown>) || {};

    const allViolations: ValidationViolation[] = [];

    const resolveAndValidate = (filterIds: string[], rawConfigs: Record<string, unknown>, phase: string) => {
      const resolved: Record<string, Record<string, unknown>> = {};
      for (const [filterId, cfg] of Object.entries(rawConfigs)) {
        if (!cfg || typeof cfg !== "object") { resolved[filterId] = {}; continue; }
        const c = cfg as Record<string, unknown>;
        const modeConfigs = c.modeConfigs as Record<string, Record<string, unknown>> | undefined;
        const modeValues = modeConfigs?.[tradingMode] || {};

        // Collect top-level fields as fallback (legacy/flat configs without modeConfigs)
        const topLevelFields: Record<string, unknown> = {};
        const reservedKeys = new Set(["modeConfigs", "bypassVeloz", "mode"]);
        for (const [key, val] of Object.entries(c)) {
          if (!reservedKeys.has(key)) {
            topLevelFields[key] = val;
          }
        }

        // modeConfigs values take priority over top-level (flat) values
        resolved[filterId] = { ...topLevelFields, ...modeValues, bypassVeloz: c.bypassVeloz };
      }
      const violations = validateSessionConfigs(resolved, filterIds, runtime.sessionId || "unknown");
      allViolations.push(...violations.map(v => ({ ...v, detail: `[${phase}] ${v.detail}` })));
    };

    resolveAndValidate(entradaFilters, entradaRaw, "entrada");
    resolveAndValidate(recuperacaoFilters, recuperacaoRaw, "recuperacao");

    // Persist blindagem result to engine_logs (observable in DB)
    if (allViolations.length > 0) {
      this.emit(runtime, {
        userId: runtime.userId,
        sessionId: runtime.sessionId,
        eventType: "config_blindagem",
        severity: "warning",
        title: "Blindagem Runtime",
        message: `${allViolations.length} violação(ões) corrigidas na config dos filtros`,
        data: {
          totalViolations: allViolations.length,
          violations: allViolations.map(v => ({
            filterId: v.filterId,
            field: v.field,
            type: v.type,
            detail: v.detail,
          })),
        },
        action: "Configs sanitizadas automaticamente — sessão prossegue com valores corrigidos",
      });
    } else {
      this.emit(runtime, {
        userId: runtime.userId,
        sessionId: runtime.sessionId,
        eventType: "config_blindagem",
        severity: "info",
        title: "Blindagem Runtime",
        message: "Todas as configs de filtros validadas — nenhuma violação",
        data: { totalViolations: 0 },
        action: "Configs íntegras — sessão prossegue normalmente",
      });
    }
  }

  // ─── Tick Processing ─────────────────────────────────────

  async onTick(tick: Tick, runtime: SessionRuntime): Promise<void> {
    // ── REENTRANCE GUARD (delegated to tickPipeline.ts) ──
    if (!acquireTickGuard(runtime)) {
      return; // silently drop — tradeLock log already covers contract-phase skips
    }
    try {
      await this._processTickInner(tick, runtime);
    } finally {
      releaseTickGuard(runtime);
    }
  }

  private async _processTickInner(tick: Tick, runtime: SessionRuntime): Promise<void> {
    // 1. Store tick in circular buffer
    runtime.tickBuffer.push(tick);
    runtime.lastActivityAt = Date.now();

    // LOG: tick_received — every tick is logged (throttled to avoid DB flood)
    this.emitThrottled(runtime, {
      userId: runtime.userId,
      sessionId: runtime.sessionId,
      eventType: "tick_received",
      severity: "info",
      title: "Tick Recebido",
      message: `Preço: ${tick.price} | Dígito: ${tick.digit}`,
      phase: runtime.emRecuperacao ? "recuperacao" : "entrada",
      context: this.logCtx(runtime),
      data: {
        price: tick.price,
        lastDigit: tick.digit,
        timestamp: tick.timestamp,
        buffer_size: runtime.tickBuffer.size,
      },
      action: "Processar tick no pipeline",
    });

    // 2. Determine phase early (needed for requiredTicks)
    const strategyConfig = runtime.strategyConfig || {};
    const phase = runtime.emRecuperacao ? "recuperacao" : "entrada";
    const copiarParams = !!strategyConfig.copiar_params;
    const configPhase: "entrada" | "recuperacao" =
      copiarParams && phase === "recuperacao" ? "entrada" : phase;

    const requiredTicks = configPhase === "entrada"
      ? this.requiredTicksEntrada
      : this.requiredTicksRecuperacao;

    // 3. UNIFIED TICK GUARDS — single source of truth (tickPipeline.ts)
    const guardResult = evaluateTickGuards(runtime, requiredTicks);

    if (guardResult.action === "skip") {
      // Emit observability event per guard reason
      switch (guardResult.reason) {
        case "paused":
          this.emitThrottled(runtime, {
            userId: runtime.userId,
            sessionId: runtime.sessionId,
            eventType: "paused_tick_skipped",
            severity: "info",
            title: "Tick ignorado — sessão pausada",
            message: `Tick descartado: sessão em pausa`,
            phase,
            context: this.logCtx(runtime),
            data: {
              tick_timestamp: tick.timestamp,
              current_status: runtime.status,
              pause_reason: "session_paused",
            },
            action: "Aguardando retorno da pausa para processar ticks",
          });
          break;

        case "trade_lock":
          this.emitThrottled(runtime, {
            userId: runtime.userId,
            sessionId: runtime.sessionId,
            eventType: "trade_lock_tick_skipped",
            severity: "info",
            title: "Tick ignorado — trade lock ativo",
            message: `Tick descartado: contrato aberto aguardando liquidação`,
            phase,
            context: this.logCtx(runtime),
            data: {
              tick_timestamp: tick.timestamp,
              trade_lock: true,
              open_contract_id: runtime.currentContractId ?? null,
            },
            action: "Aguardando liquidação do contrato para liberar motor",
          });
          break;

        case "delay":
          this.emitThrottled(runtime, {
            userId: runtime.userId,
            sessionId: runtime.sessionId,
            eventType: "delay_active",
            title: "Delay ativo",
            message: guardResult.detail ?? "Delay between trades",
            phase,
            context: this.logCtx(runtime, phase),
            data: { remaining_ms: guardResult.remainingMs },
            action: "Aguardando fim do delay",
          });
          break;

        case "insufficient_ticks": {
          const l02 = Z.log02(requiredTicks, runtime.tickBuffer.size);
          this.emitThrottled(runtime, {
            userId: runtime.userId,
            sessionId: runtime.sessionId,
            eventType: "data_collection",
            title: l02.title,
            message: l02.message,
            phase,
            context: this.logCtx(runtime, phase),
            data: l02.data,
            action: l02.action,
          });
          break;
        }
      }
      return;
    }

    // 4. Build pipeline context
    const recentTicks = runtime.tickBuffer.toArray();
    const context = buildPipelineContext(tick, recentTicks, strategyConfig, phase, configPhase, runtime.currentTradingMode);

    // LOG 03 — Análise Iniciada (throttled)
    const configSuffix03 = configPhase === "entrada" ? "_entrada" : "_recuperacao";
    const contractType03 = (strategyConfig[`tipo${configSuffix03}`] as string) || null;
    const l03 = Z.log03(phase, context.tradingMode, contractType03, runtime.tickBuffer.size);
    this.emitThrottled(runtime, {
      userId: runtime.userId,
      sessionId: runtime.sessionId,
      eventType: "analysis_started",
      title: l03.title,
      message: l03.message,
      phase,
      context: this.logCtx(runtime, phase),
      data: l03.data,
      action: l03.action,
    });

    // 5. Run filter engine
    const filterResults = evaluateFilters(context);

    // 6. Decision engine
    const decision = makeTradeDecision(filterResults, context);

    // 7. Contract executor — execute if decision approved
    if (decision.shouldTrade) {
      logger.info(CTX, `Decision approved — executing contract`, {
        sessionId: runtime.sessionId,
        reason: decision.reason,
        direction: decision.resolvedDirection,
        digit: decision.resolvedDigit,
        phase,
      });

      // ── filters_passed — detail per filter before signal ──
      const filtersDetail = decision.filterResults.map((r, idx) => {
        const cfg = context.filtersConfig[r.filterId] ?? {};
        return {
          // ── Public layer (visible to user) ──
          filter_id: r.filterId,
          filter_name: getFilterName(r.filterId),
          passed: r.passed,
          bypassed: r.bypassed,
          phase,
          trade_mode: context.tradingMode,
          resolved_direction: r.suggestedDirection ?? null,
          // ── Audit layer (internal only) ──
          reason_internal: r.reason,
          suggestedDirection: r.suggestedDirection ?? null,
          suggestedDigit: r.suggestedDigit ?? null,
          filterOrder: idx,
          operator: cfg.operador ?? null,
          expected_value: cfg.frequencia ?? null,
          observed_value: r.reason.match(/(\d+)\s+virtual/)?.[1] ?? null,
          window_size: cfg.janelaAnalise ?? null,
          frequency: cfg.frequencia ?? null,
          decision: cfg.decisaoCompra ?? null,
          digit_prediction: cfg.strategyDigitPrediction ?? null,
          effectiveConfig: cfg,
        };
      });

      // Build PUBLIC human-readable per-filter messages (no formula details)
      const filterMessagesPublic = decision.filterResults.map(r => {
        const status = r.passed ? "aprovado" : "bloqueou";
        const dir = r.suggestedDirection ? `\nDireção liberada: ${r.suggestedDirection}` : "";
        return `Filtro ${getFilterName(r.filterId)} (${r.filterId.toUpperCase()}) ${status}\nModo: ${String(context.tradingMode).toUpperCase()}\nFase: ${phase.toUpperCase()}\n${r.passed ? "Condição estatística atendida" : "Condição estatística não atendida"}${dir}`;
      }).join("\n\n");

      const passedCount = decision.filterResults.filter(r => r.passed).length;
      const totalCount = decision.filterResults.length;

      this.emit(runtime, {
        userId: runtime.userId,
        sessionId: runtime.sessionId,
        eventType: "filters_passed",
        title: "Filtros Aprovados",
        message: `${passedCount}/${totalCount} filtros aprovados\n\n${filterMessagesPublic}`,
        phase,
        context: this.logCtx(runtime, phase),
        data: {
          trade_mode: context.tradingMode,
          analysis_phase: phase,
          contract: (strategyConfig[`tipo${configPhase === "entrada" ? "_entrada" : "_recuperacao"}`] as string) || null,
          pass_rate: decision.passedPct,
          required_pass_rate: context.filtersPct,
          resolved_direction: decision.resolvedDirection,
          resolved_digit: decision.resolvedDigit,
          filters: filtersDetail,
        },
        action: "Prosseguir para geração de sinal",
      });

      // LOG 05 — Sinal de Entrada Gerado
      const configSuffix05 = configPhase === "entrada" ? "_entrada" : "_recuperacao";
      const contractType05 = (strategyConfig[`tipo${configSuffix05}`] as string) || null;
      const l05 = Z.log05(phase, context.tradingMode, decision.resolvedDirection, decision.passedPct, contractType05);
      this.emit(runtime, {
        userId: runtime.userId,
        sessionId: runtime.sessionId,
        eventType: "signal_generated",
        title: l05.title,
        message: l05.message,
        phase,
        context: this.logCtx(runtime, phase),
        data: { ...l05.data, passed_pct: decision.passedPct },
        action: l05.action,
      });

      const stakeInput: StakeInput = {
        emRecuperacao: runtime.emRecuperacao,
        nextRecoveryStake: runtime.nextRecoveryStake,
        valorEntrada: (strategyConfig.valor_entrada as number) || 0,
        perfilRisco: (strategyConfig.perfil_risco as string) || "fixo",
        sorosLevel: (strategyConfig.soros_level as number | null) ?? 0,
        consecutiveWins: runtime.consecutiveWins,
        lastTradeStake: runtime.lastTradeStake,
        lastTradePayout: runtime.lastTradePayout,
      };
      const stakeVerdict = resolveStake(stakeInput);

      if (stakeVerdict.stake <= 0) {
        const stopReason = `Stake inválida (${stakeVerdict.source}): ${stakeVerdict.reason}`;
        logger.warn(CTX, `Stopping session — no valid stake`, {
          sessionId: runtime.sessionId,
          source: stakeVerdict.source,
          reason: stakeVerdict.reason,
          phase,
        });

        this.emit(runtime, {
          userId: runtime.userId,
          sessionId: runtime.sessionId,
          eventType: "stake_blocked",
          severity: "error",
          title: "Sessão encerrada — stake inválida",
          message: stopReason,
          phase,
          context: this.logCtx(runtime, phase),
          data: { source: stakeVerdict.source, raw_stake: stakeVerdict.stake, reason: stakeVerdict.reason },
          action: "Encerrar sessão por stake inválida",
          stake: stakeVerdict.stake,
        });

        await this.stopSession(runtime, stopReason);
        return;
      }

      // Soros cycle complete — reset consecutiveWins to start fresh cycle
      if (stakeVerdict.sorosCycleComplete) {
        const sorosLvl = (strategyConfig.soros_level as number | null) ?? 0;
        logger.info(CTX, `Soros cycle complete (level=${sorosLvl}), resetting consecutiveWins`, {
          sessionId: runtime.sessionId,
          previousWins: runtime.consecutiveWins,
        });
        this.emit(runtime, {
          userId: runtime.userId,
          sessionId: runtime.sessionId,
          eventType: "soros_cycle_complete",
          title: "Soros — ciclo completo",
          message: `Ciclo Soros completo (nível ${sorosLvl}). Retornando à stake base: $${stakeVerdict.stake.toFixed(2)}`,
          phase,
          stake: stakeVerdict.stake,
          context: this.logCtx(runtime, phase),
          data: { soros_level: sorosLvl, wins_at_reset: runtime.consecutiveWins, base_stake: stakeVerdict.stake },
          action: "Resetar ciclo Soros e usar stake base",
        });
        runtime.consecutiveWins = 0;
      }

      // LOG 07 — Soros applied
      if (stakeVerdict.source === "soros") {
        const baseStake = (strategyConfig.valor_entrada as number) || 0;
        const lastProfit = runtime.lastTradePayout ? (runtime.lastTradePayout - (runtime.lastTradeStake || 0)) : 0;
        const l07 = Z.log07(baseStake, lastProfit, stakeVerdict.stake);
        this.emit(runtime, {
          userId: runtime.userId,
          sessionId: runtime.sessionId,
          eventType: "soros_applied",
          title: l07.title,
          message: l07.message,
          phase,
          stake: stakeVerdict.stake,
          context: this.logCtx(runtime, phase),
          data: { ...l07.data, consecutive_wins: runtime.consecutiveWins, soros_level: (strategyConfig.soros_level as number | null) ?? 0 },
          action: l07.action,
        });
      } else if (!stakeVerdict.sorosCycleComplete) {
        this.emit(runtime, {
          userId: runtime.userId,
          sessionId: runtime.sessionId,
          eventType: "stake_resolved",
          title: "Stake definido",
          message: `Stake definido — origem: ${stakeVerdict.source.toUpperCase()} — valor: $${stakeVerdict.stake.toFixed(2)}`,
          phase,
          stake: stakeVerdict.stake,
          context: this.logCtx(runtime, phase),
          data: { source: stakeVerdict.source, stake: stakeVerdict.stake },
          action: "Prosseguir para validação pré-ordem",
        });
      }

      // ── LOG 05A — Validação Pré-Ordem ──
      const alvoLucro05A = (strategyConfig.alvo_lucro as number | null) ?? null;
      const limitePerda05A = (strategyConfig.limite_perda as number | null) ?? null;
      const blindado05A = (strategyConfig.stop_blindado as boolean) ?? false;
      const balance05A = runtime.derivClient?.accountBalance ?? null;
      const l05A = Z.log05A({
        cooldownStatus: "OK",
        pauseStatus: "OK",
        profitTargetStatus: alvoLucro05A != null && runtime.lucroAtual >= alvoLucro05A ? "Atingida" : "OK",
        stoplossStatus: limitePerda05A != null && runtime.lucroAtual <= -limitePerda05A ? "Atingido" : "OK",
        blindadoFloorStatus: blindado05A ? "Monitorando" : "Desativado",
        balanceAvailable: balance05A,
        stakePre: stakeVerdict.stake,
      });
      this.emit(runtime, {
        userId: runtime.userId,
        sessionId: runtime.sessionId,
        eventType: "pre_order_validation",
        title: l05A.title,
        message: l05A.message,
        phase,
        stake: stakeVerdict.stake,
        context: this.logCtx(runtime, phase),
        data: l05A.data,
        action: l05A.action,
      });

      // ── Stake Adjustment (meta / stop / blindado / saldo) ──
      const payoutRate = estimatePayoutRate(
        runtime.lastTradePayout ?? null,
        runtime.lastTradeStake ?? null,
      );

      const adjustmentInput: AdjustmentInput = {
        rawStake: stakeVerdict.stake,
        estimatedPayoutRate: payoutRate,
        lucroAtual: runtime.lucroAtual,
        lucroMaximo: runtime.lucroMaximo,
        alvoLucro: (strategyConfig.alvo_lucro as number | null) ?? null,
        limitePerda: (strategyConfig.limite_perda as number | null) ?? null,
        stopBlindado: (strategyConfig.stop_blindado as boolean) ?? false,
        stopAtivarPct: (strategyConfig.stop_ativar_pct as number | null) ?? null,
        stopProtegerPct: (strategyConfig.stop_proteger_pct as number | null) ?? null,
        saldoDisponivel: runtime.derivClient?.accountBalance ?? null,
      };

      const adjustment = adjustStake(adjustmentInput);

      if (!adjustment.approved) {
        const blockReason = adjustment.blockReason || "Ajuste de entrada bloqueou operação";
        const isBalanceInsufficient = blockReason.includes("Saldo insuficiente");

        // ── RECOVERY SAFETY NET: below-minimum stake in recovery ──
        // When the recovery stake is too small (below MIN_STAKE = $0.35), this is
        // NOT a reason to stop the session. It means the remaining valorRecuperar
        // is negligible. The correct action is to EXIT recovery and return to
        // normal entry with the base stake, preserving the session.
        if (adjustment.belowMinimum && runtime.emRecuperacao) {
          logger.info(CTX, "Recovery stake below minimum — exiting recovery, returning to base stake", {
            sessionId: runtime.sessionId,
            recoveryStake: stakeVerdict.stake,
            valorRecuperar: runtime.valorRecuperar,
          });

          this.emit(runtime, {
            userId: runtime.userId,
            sessionId: runtime.sessionId,
            eventType: "recovery_exited",
            severity: "info",
            title: "Recuperação encerrada — stake mínima",
            message: `Stake de recuperação (${stakeVerdict.stake.toFixed(2)}) abaixo do mínimo. Valor residual (${runtime.valorRecuperar.toFixed(2)}) absorvido. Retornando à entrada normal.`,
            phase,
            context: this.logCtx(runtime, phase),
            data: {
              recovery_stake: stakeVerdict.stake,
              valor_recuperar: runtime.valorRecuperar,
              action: "exit_recovery_below_minimum",
            },
            action: "Retornar à entrada normal com stake base",
          });

          // Exit recovery state
          runtime.emRecuperacao = false;
          runtime.valorRecuperar = 0;
          runtime.parcelaAtual = 0;
          runtime.nextRecoveryStake = 0;
          runtime.currentTradingMode = runtime.initialTradingMode;
          runtime.recoveryNormalLosses = 0;
          runtime.emRecuperacaoParcelada = false;
          runtime.prejuizoAcumuladoCiclo = 0;
          runtime.parcelasExecutadas = 0;
          runtime.consecutiveLossesRecovery = 0;
          // ── SOROS ISOLATION: reset Soros state on inline recovery exit ──
          runtime.consecutiveWins = 0;
          runtime.lastTradeStake = null;
          runtime.lastTradePayout = null;
          runtime.exposureAtual = 0;

          // Persist the recovery exit
          await this.persistRuntimeState(runtime);

          // Don't stop — just skip this tick, next tick will use base stake
          return;
        }

        if (isBalanceInsufficient) {
          // LOG 05D — Saldo Insuficiente
          const l05D = Z.log05D(runtime.derivClient?.accountBalance ?? null, stakeVerdict.stake);
          this.emit(runtime, {
            userId: runtime.userId,
            sessionId: runtime.sessionId,
            eventType: "balance_insufficient",
            severity: "warning",
            title: l05D.title,
            message: l05D.message,
            phase,
            stake: stakeVerdict.stake,
            context: this.logCtx(runtime, phase),
            data: { ...l05D.data, block_reason: blockReason },
            action: l05D.action,
          });
        } else {
          this.emit(runtime, {
            userId: runtime.userId,
            sessionId: runtime.sessionId,
            eventType: "stake_blocked",
            severity: "error",
            title: "Sessão encerrada — entrada bloqueada",
            message: `Entrada bloqueada: ${blockReason}`,
            phase,
            stake: stakeVerdict.stake,
            context: this.logCtx(runtime, phase),
            data: { raw_stake: stakeVerdict.stake, block_reason: blockReason, source: stakeVerdict.source },
            action: "Encerrar sessão por entrada bloqueada",
          });
        }

        const stopReason = `Entrada bloqueada: ${blockReason}`;
        logger.warn(CTX, `Stopping session — stake adjustment blocked`, {
          sessionId: runtime.sessionId,
          reason: blockReason,
          phase,
          rawStake: stakeVerdict.stake,
        });

        await this.stopSession(runtime, stopReason);
        return;
      }

      // Log adjustments if stake was modified — LOG 05B / 05C
      if (adjustment.finalStake !== stakeVerdict.stake) {
        logger.info(CTX, `Stake adjusted`, {
          sessionId: runtime.sessionId,
          rawStake: stakeVerdict.stake,
          finalStake: adjustment.finalStake,
          adjustments: adjustment.adjustments,
        });

        const adjStr = adjustment.adjustments.join(" ");
        const isMeta = adjStr.includes("meta");
        const isStop = adjStr.includes("stop");

        if (isMeta) {
          const lucroFaltante = ((strategyConfig.alvo_lucro as number) || 0) - runtime.lucroAtual;
          const stakeNeeded = lucroFaltante / payoutRate;
          const l05B = Z.log05B(runtime.lucroAtual, lucroFaltante, payoutRate, stakeNeeded, adjustment.finalStake);
          this.emit(runtime, {
            userId: runtime.userId,
            sessionId: runtime.sessionId,
            eventType: "stake_adjusted_meta",
            title: l05B.title,
            message: l05B.message,
            phase,
            stake: adjustment.finalStake,
            context: this.logCtx(runtime, phase),
            data: { ...l05B.data, raw_stake: stakeVerdict.stake },
            action: l05B.action,
          });
        } else if (isStop) {
          const margin = ((strategyConfig.limite_perda as number) || 0) + runtime.lucroAtual;
          const l05C = Z.log05C(margin, stakeVerdict.stake, adjustment.finalStake);
          this.emit(runtime, {
            userId: runtime.userId,
            sessionId: runtime.sessionId,
            eventType: "stake_adjusted_stop",
            title: l05C.title,
            message: l05C.message,
            phase,
            stake: adjustment.finalStake,
            context: this.logCtx(runtime, phase),
            data: { ...l05C.data, raw_stake: stakeVerdict.stake },
            action: l05C.action,
          });
        } else {
          this.emit(runtime, {
            userId: runtime.userId,
            sessionId: runtime.sessionId,
            eventType: "stake_adjusted",
            title: "Entrada ajustada",
            message: adjustment.adjustments.join(" → "),
            phase,
            stake: adjustment.finalStake,
            context: this.logCtx(runtime, phase),
            data: { raw_stake: stakeVerdict.stake, final_stake: adjustment.finalStake, adjustments: adjustment.adjustments },
            action: "Prosseguir com stake ajustada",
          });
        }
      }

      // ── RISK ENGINE — validate stake against bankroll constraints ──
      const riskResult = await this.handleRiskVerdict(runtime, adjustment.finalStake, phase);
      if (!riskResult.shouldProceed) {
        return;
      }

      const configSuffix = configPhase === "entrada" ? "_entrada" : "_recuperacao";
      const execParams: ExecutionParams = {
        phase,
        stake: adjustment.finalStake,
        tradingMode: context.tradingMode,
        configSuffix,
        stakeSource: stakeVerdict.source,
      };

      // LOG 05E — Order Sent
      const l05E = Z.log05E({
        contractType: (strategyConfig[`tipo${configSuffix}`] as string) || null,
        direction: decision.resolvedDirection,
        stake: adjustment.finalStake,
      symbol: (context.strategyConfig?.mercado_entrada as string) ?? null,
        duration: (strategyConfig[`duration${configSuffix}`] as number | null) ?? null,
        durationUnit: (strategyConfig[`duration_unit${configSuffix}`] as string | null) ?? null,
      });
      this.emit(runtime, {
        userId: runtime.userId,
        sessionId: runtime.sessionId,
        eventType: "order_sent",
        title: l05E.title,
        message: l05E.message,
        phase,
        stake: adjustment.finalStake,
        symbol: (context.strategyConfig?.mercado_entrada as string) ?? null,
        context: this.logCtx(runtime, phase),
        data: l05E.data,
        action: l05E.action,
      });

      // ── S3 OBSERVABILITY: Order Stake Debug ──
      logger.info(CTX, "ORDER STAKE DEBUG", {
        sessionId: runtime.sessionId,
        stake: adjustment.finalStake,
        emRecuperacao: runtime.emRecuperacao,
        nextRecoveryStake: runtime.nextRecoveryStake,
        valorRecuperar: runtime.valorRecuperar,
        exposureAtual: runtime.exposureAtual,
        phase,
        recoveredFromDb: runtime.__recoveredFromDb ?? false,
      });

      // LOG 05H — Trade Lock On
      const l05H = Z.log05H(null, "Ordem enviada");
      this.emit(runtime, {
        userId: runtime.userId,
        sessionId: runtime.sessionId,
        eventType: "trade_lock_on",
        title: l05H.title,
        message: l05H.message,
        context: this.logCtx(runtime, phase),
        data: l05H.data,
        action: l05H.action,
      });

      // ── Track exposure for risk engine ──
      if (runtime.emRecuperacao) {
        runtime.exposureAtual += adjustment.finalStake;
      }

      const orderSentAt = Date.now();
      const result = await executeContract(runtime, execParams, decision);

      // LOG 05F — Order Confirmed (if we got a contract)
      if (result.contractId) {
        const latencyMs = Date.now() - orderSentAt;
        const l05F = Z.log05F({
          contractId: result.contractId,
          buyPrice: result.stake ?? null,
          payout: result.payout ?? null,
          latencyMs,
        });
        this.emit(runtime, {
          userId: runtime.userId,
          sessionId: runtime.sessionId,
          eventType: "order_confirmed",
          title: l05F.title,
          message: l05F.message,
          phase,
          contractId: result.contractId,
          stake: result.stake,
          payout: result.payout,
          context: this.logCtx(runtime, phase),
          data: { ...l05F.data, symbol: result.symbol, direction: result.direction },
          action: l05F.action,
        });

        this.emit(runtime, {
          userId: runtime.userId,
          sessionId: runtime.sessionId,
          eventType: "contract_bought",
          title: "Contrato comprado",
          message: `Contrato ${result.contractId} — ${result.direction || ""}`,
          phase,
          symbol: result.symbol,
          contractId: result.contractId,
          stake: result.stake,
          payout: result.payout,
          context: this.logCtx(runtime, phase),
          data: { contract_id: result.contractId, direction: result.direction, duration: result.duration, duration_unit: result.durationUnit, symbol: result.symbol, stake: result.stake, payout: result.payout },
          action: "Aguardando liquidação",
        });
      }

      logger.info(CTX, `Contract execution completed`, {
        sessionId: runtime.sessionId,
        outcome: result.outcome,
        profit: result.profit,
        contractId: result.contractId,
      });

      // ── Post-trade: update runtime + evaluate protection + recovery + persist ──
      if (result.success || result.outcome === "win" || result.outcome === "loss") {
        const isWin = result.outcome === "win";
        const profitAmount = result.profit ?? 0;
        const balanceCurrent = runtime.derivClient?.accountBalance ?? null;
        const sessionState = runtime.emRecuperacao ? "RECUPERAÇÃO" : "NORMAL";

        // LOG 05I — Trade Lock Off
        const l05Ipost = Z.log05I(result.contractId ?? null, "Contrato liquidado");
        this.emit(runtime, {
          userId: runtime.userId,
          sessionId: runtime.sessionId,
          eventType: "trade_lock_off",
          title: l05Ipost.title,
          message: l05Ipost.message,
          context: this.logCtx(runtime, phase),
          data: l05Ipost.data,
          action: l05Ipost.action,
          contractId: result.contractId,
        });

        // LOG 06 — Resultado da Operação
        const l06 = Z.log06(
          result.outcome as "win" | "loss",
          result.direction,
          result.stake,
          profitAmount,
          balanceCurrent != null ? balanceCurrent + profitAmount : null,
          sessionState,
        );
        this.emit(runtime, {
          userId: runtime.userId,
          sessionId: runtime.sessionId,
          eventType: "trade_result",
          severity: isWin ? "info" : "warning",
          title: l06.title,
          message: l06.message,
          phase,
          symbol: result.symbol,
          contractId: result.contractId,
          stake: result.stake,
          payout: result.payout,
          profit: result.profit,
          context: this.logCtx(runtime, phase),
          data: l06.data,
          action: l06.action,
        });

        this.updateRuntimePostTrade(runtime, result);

        // LOG 06A — Atualização de Contadores
        const sorosLevel = (strategyConfig.soros_level as number | null) ?? 0;
        const l06A = Z.log06A({
          lossStreakTotal: runtime.consecutiveLosses,
          mgLevel: runtime.parcelaAtual,
          lossesAccumulated: runtime.valorRecuperar,
          sorosArmed: !runtime.emRecuperacao && sorosLevel > 0 && runtime.consecutiveWins > 0,
          analysisActive: runtime.emRecuperacao ? "recuperação" : "principal",
          tradeMode: runtime.currentTradingMode,
          contractCurrent: (strategyConfig[`tipo${configSuffix}`] as string) || null,
        });
        this.emit(runtime, {
          userId: runtime.userId,
          sessionId: runtime.sessionId,
          eventType: "counter_update",
          title: l06A.title,
          message: l06A.message,
          phase,
          context: this.logCtx(runtime, phase),
          data: l06A.data,
          action: l06A.action,
        });

        // LOG 08 — Soros Resetado (on loss after soros was active)
        if (!isWin && sorosLevel > 0 && !runtime.emRecuperacao) {
          const baseStake = (strategyConfig.valor_entrada as number) || 0;
          const l08 = Z.log08("Loss interrompeu sequência de wins", baseStake);
          this.emit(runtime, {
            userId: runtime.userId,
            sessionId: runtime.sessionId,
            eventType: "soros_reset",
            severity: "warning",
            title: l08.title,
            message: l08.message,
            phase,
            context: this.logCtx(runtime, phase),
            data: l08.data,
            action: l08.action,
          });
        }

        // LOG 15 — Blindado Status (after each trade when configured)
        const blindadoEnabled = (strategyConfig.stop_blindado as boolean) ?? false;
        const alvoLucro15 = (strategyConfig.alvo_lucro as number | null) ?? null;
        if (blindadoEnabled && alvoLucro15 != null) {
          const ativarPct = (strategyConfig.stop_ativar_pct as number | null) ?? 40;
          const protegerPct = (strategyConfig.stop_proteger_pct as number | null) ?? 50;
          const activationThreshold = alvoLucro15 * (ativarPct / 100);
          const wasActive = (runtime.lucroMaximo - profitAmount) < activationThreshold;
          const isActive = runtime.lucroMaximo >= activationThreshold;
          const protectedFloor = isActive ? runtime.lucroMaximo * (protegerPct / 100) : 0;

          const l15 = Z.log15(
            isActive ? "ATIVO" : "MONITORANDO",
            runtime.lucroAtual,
            activationThreshold,
            runtime.lucroMaximo,
            protectedFloor,
          );
          this.emit(runtime, {
            userId: runtime.userId,
            sessionId: runtime.sessionId,
            eventType: "blindado_status",
            title: l15.title,
            message: l15.message,
            phase,
            profit: runtime.lucroAtual,
            context: this.logCtx(runtime, phase),
            data: l15.data,
            action: l15.action,
          });

          // LOG 16 — Blindado Activated (transition from inactive to active)
          if (isActive && !wasActive) {
            const l16 = Z.log16(runtime.lucroAtual, runtime.lucroMaximo, protectedFloor);
            this.emit(runtime, {
              userId: runtime.userId,
              sessionId: runtime.sessionId,
              eventType: "blindado_activated",
              severity: "warning",
              title: l16.title,
              message: l16.message,
              phase,
              profit: runtime.lucroAtual,
              context: this.logCtx(runtime, phase),
              data: l16.data,
              action: l16.action,
            });
          }
        }

        // LOG 00 — State Snapshot (after every trade for full auditability)
        const l00 = Z.log00({
          balance: runtime.derivClient?.accountBalance ?? null,
          lucroAtual: runtime.lucroAtual,
          lucroMaximo: runtime.lucroMaximo,
          phase: runtime.emRecuperacao ? "recuperacao" : "entrada",
          mode: runtime.currentTradingMode,
          totalTrades: runtime.totalTrades,
          totalWins: runtime.totalWins,
          totalLosses: runtime.totalLosses,
          consecutiveLosses: runtime.consecutiveLosses,
          consecutiveWins: runtime.consecutiveWins,
          emRecuperacao: runtime.emRecuperacao,
          valorRecuperar: runtime.valorRecuperar,
          parcelaAtual: runtime.parcelaAtual,
          tradeLock: runtime.tradeLock,
        });
        this.emit(runtime, {
          userId: runtime.userId,
          sessionId: runtime.sessionId,
          eventType: "state_snapshot",
          title: l00.title,
          message: l00.message,
          phase,
          context: this.logCtx(runtime, phase),
          data: l00.data,
          action: l00.action,
        });

        const shouldContinue = await this.evaluateProtectionPostTrade(runtime, result);
        if (!shouldContinue) return;

        // ── Post-protection: evaluate recovery ──
        this.evaluateRecoveryPostTrade(runtime, result, execParams);

        // ── Persist final runtime state to DB ──
        await this.persistRuntimeState(runtime);
      } else if (result.outcome === "error" || result.outcome === "timeout") {
        // LOG 05G — Execution Error
        const l05G = Z.log05G(result.errorMessage || "Erro desconhecido", null, result.stake ?? null);
        this.emit(runtime, {
          userId: runtime.userId,
          sessionId: runtime.sessionId,
          eventType: "execution_error",
          severity: "error",
          title: l05G.title,
          message: l05G.message,
          phase,
          contractId: result.contractId,
          context: this.logCtx(runtime, phase),
          data: { ...l05G.data, contract_id: result.contractId, error_message: result.errorMessage },
          action: l05G.action,
        });

        // LOG 29A — Erro Crítico de Execução
        const l29A = Z.log29A(result.errorMessage || "Erro desconhecido", result.profit);
        this.emit(runtime, {
          userId: runtime.userId,
          sessionId: runtime.sessionId,
          eventType: "critical_execution_error",
          severity: "error",
          title: l29A.title,
          message: l29A.message,
          phase,
          contractId: result.contractId,
          context: this.logCtx(runtime, phase),
          data: l29A.data,
          action: l29A.action,
        });
      }
    } else if (decision.filterResults.length > 0) {
      // LOG 04 — Entrada Bloqueada (throttled) — enriched with per-filter detail
      const l04 = Z.log04(
        decision.reason,
        `${decision.passedPct.toFixed(0)}%`,
        `${context.filtersPct}%`,
      );
      const blockedFiltersDetail = decision.filterResults.map((r, idx) => {
        const cfg = context.filtersConfig[r.filterId] ?? {};
        return {
          // ── Public layer (visible to user) ──
          filter_id: r.filterId,
          filter_name: getFilterName(r.filterId),
          passed: r.passed,
          bypassed: r.bypassed,
          phase,
          trade_mode: context.tradingMode,
          resolved_direction: r.suggestedDirection ?? null,
          // ── Audit layer (internal only) ──
          reason_internal: r.reason,
          suggestedDirection: r.suggestedDirection ?? null,
          suggestedDigit: r.suggestedDigit ?? null,
          filterOrder: idx,
          operator: cfg.operador ?? null,
          expected_value: cfg.frequencia ?? null,
          observed_value: r.reason.match(/(\d+)\s+virtual/)?.[1] ?? null,
          window_size: cfg.janelaAnalise ?? null,
          frequency: cfg.frequencia ?? null,
          decision: cfg.decisaoCompra ?? null,
          digit_prediction: cfg.strategyDigitPrediction ?? null,
          effectiveConfig: cfg,
        };
      });

      // Build PUBLIC human-readable per-filter messages (no formula details)
      const blockedFilterMessagesPublic = decision.filterResults.map(r => {
        const status = r.passed ? "aprovado" : "bloqueou entrada";
        const dir = r.suggestedDirection ? `\nDireção bloqueada: ${r.suggestedDirection}` : "";
        return `Filtro ${getFilterName(r.filterId)} (${r.filterId.toUpperCase()}) ${status}\nModo: ${String(context.tradingMode).toUpperCase()}\nFase: ${phase.toUpperCase()}\n${r.passed ? "Condição estatística atendida" : "Condição estatística não atendida\nAguardando nova validação"}${dir}`;
      }).join("\n\n");

      this.emitThrottled(runtime, {
        userId: runtime.userId,
        sessionId: runtime.sessionId,
        eventType: "filters_blocked",
        severity: "warning",
        title: l04.title,
        message: `${l04.message}\n\n${blockedFilterMessagesPublic}`,
        phase,
        context: this.logCtx(runtime, phase),
        data: {
          ...l04.data,
          trade_mode: context.tradingMode,
          analysis_phase: phase,
          pass_rate: decision.passedPct,
          required_pass_rate: context.filtersPct,
          resolved_direction: decision.resolvedDirection,
          resolved_digit: decision.resolvedDigit,
          filters: blockedFiltersDetail,
        },
        action: l04.action,
      });

      // ── Virtual Trade Result ──
      // When filters block but we have a resolved direction, simulate what would have happened
      // for digit-based contracts using the current tick's digit.
      // IMPORTANT: This is purely visual/audit — it NEVER affects financial state.
      this.emitVirtualTradeResult(runtime, tick, context, decision, phase);
    }

    logger.debug(CTX, `Tick processed`, {
      sessionId: runtime.sessionId,
      price: tick.price,
      digit: tick.digit,
      bufferSize: runtime.tickBuffer.size,
      phase,
      tradingMode: context.tradingMode,
      approved: decision.shouldTrade,
      direction: decision.resolvedDirection,
    });
  }

  // ─── Virtual Trade Result Emission ────────────────────────

  /**
   * Supported contract types for virtual outcome simulation.
   * Only digit-based contracts can be virtually resolved from a single tick.
   *
   * NOT SUPPORTED (require multi-tick or barrier logic):
   * - Rise/Fall, Higher/Lower, Touch/NoTouch, Ends In/Out,
   *   Crash/Boom, Accumulators, Reset Call/Put, High/Low Tick
   */
  private static readonly VIRTUAL_SUPPORTED_DIRECTIONS = new Set([
    "DIGITOVER", "DIGITUNDER", "DIGITEVEN", "DIGITODD", "DIGITMATCH", "DIGITDIFF",
  ]);

  /**
   * Key-based throttle for virtual emissions.
   * Map<virtual_key, last_emit_timestamp_ms>
   * Prevents flooding while allowing distinct virtual scenarios to emit independently.
   */
  private virtualEmitMap = new Map<string, number>();
  private static readonly VIRTUAL_THROTTLE_MS = 10_000;
  private static readonly VIRTUAL_MAP_MAX = 50;

  /**
   * ═══════════════════════════════════════════════════════════════════
   * NORMATIVE RULE: virtual_trade_result emission policy
   * ═══════════════════════════════════════════════════════════════════
   *
   * WHEN a virtual_trade_result MUST exist:
   *   - decision.shouldTrade === false (structurally in the else branch)
   *   - Filters ran and produced results (decision.filterResults.length > 0)
   *   - A direction was resolved by filter voting (decision.resolvedDirection exists)
   *   - The contract type is digit-based (single-tick resolvable)
   *   - The virtual_key has not been emitted within the throttle window
   *
   * WHEN a virtual_trade_result MUST NOT exist:
   *   - decision.shouldTrade === true → a real trade was executed in this cycle
   *   - No resolved direction → no simulable signal
   *   - Contract type is NOT digit-based → outcome cannot be determined from 1 tick
   *   - stake_blocked → session is being stopped, no analysis value
   *   - balance_insufficient → session is being stopped, no analysis value
   *   - execution_error → real trade was ATTEMPTED, not a "virtual" scenario
   *   - order_sent / contract_bought → real trade lifecycle already started
   *
   * WHY only filters_blocked and not other blocked scenarios:
   *   - stake_blocked / balance_insufficient: these trigger session stop —
   *     emitting a virtual here would create noise in a terminal state.
   *   - execution_error: a real contract buy was attempted and failed —
   *     this is NOT a virtual scenario, it's a real failure.
   *   - The only scenario where the engine has a valid signal but chose NOT
   *     to execute is when filters blocked the entry. This is the only
   *     semantically correct origin for "what would have happened".
   *
   * FINANCIAL ISOLATION:
   *   - This method is PURE (read-only on runtime). It NEVER modifies:
   *     runtime state, counters, recovery, protection, trade_history,
   *     trading_sessions, lucro_atual, saldo_atual, or any financial field.
   *   - The log goes ONLY to engine_logs with event_type = "virtual_trade_result".
   *   - The frontend normalizer treats these as visual-only items.
   * ═══════════════════════════════════════════════════════════════════
   */
  private emitVirtualTradeResult(
    runtime: SessionRuntime,
    tick: Tick,
    context: { tradingMode: string; filtersConfig: Record<string, Record<string, unknown>>; filtersPct: number; tradeType: string; strategyConfig: Record<string, unknown> },
    decision: ReturnType<typeof makeTradeDecision>,
    phase: "entrada" | "recuperacao",
  ): void {
    // ── Guard 1: Must have resolved direction ──
    const direction = decision.resolvedDirection;
    if (!direction) return;

    // ── Guard 2: Only digit-based contracts (single-tick resolvable) ──
    // SUPPORTED: DIGITOVER, DIGITUNDER, DIGITEVEN, DIGITODD, DIGITMATCH, DIGITDIFF
    // NOT SUPPORTED (require multi-tick, barrier, or duration logic):
    //   Rise/Fall, Higher/Lower, Touch/NoTouch, Ends In/Out,
    //   Crash/Boom, Accumulators, Reset Call/Put, High/Low Tick
    const upperDir = direction.toUpperCase();
    if (!StrategyEngine.VIRTUAL_SUPPORTED_DIRECTIONS.has(upperDir)) return;

    // ── Resolve virtual outcome ──
    const contractType = context.tradeType || "";
    const digit = tick.digit;
    const digitPrediction = (context.strategyConfig[
      phase === "entrada" ? "digit_prediction_entrada" : "digit_prediction_recuperacao"
    ] as string | null) ?? null;

    let virtualOutcome: "win_virtual" | "loss_virtual";

    if (upperDir === "DIGITOVER") {
      const threshold = digitPrediction != null ? parseInt(digitPrediction, 10) : 4;
      virtualOutcome = digit > threshold ? "win_virtual" : "loss_virtual";
    } else if (upperDir === "DIGITUNDER") {
      const threshold = digitPrediction != null ? parseInt(digitPrediction, 10) : 4;
      virtualOutcome = digit < threshold ? "win_virtual" : "loss_virtual";
    } else if (upperDir === "DIGITEVEN") {
      virtualOutcome = digit % 2 === 0 ? "win_virtual" : "loss_virtual";
    } else if (upperDir === "DIGITODD") {
      virtualOutcome = digit % 2 !== 0 ? "win_virtual" : "loss_virtual";
    } else if (upperDir === "DIGITMATCH") {
      const target = digitPrediction != null ? parseInt(digitPrediction, 10) : -1;
      virtualOutcome = digit === target ? "win_virtual" : "loss_virtual";
    } else {
      // DIGITDIFF
      const target = digitPrediction != null ? parseInt(digitPrediction, 10) : -1;
      virtualOutcome = digit !== target ? "win_virtual" : "loss_virtual";
    }

    // ── Build deterministic virtual_key ──
    // Combination: sessionId + phase + direction + contractType + digit + 10s time window
    const timeWindow = Math.floor(Date.now() / StrategyEngine.VIRTUAL_THROTTLE_MS);
    const virtualKey = `${runtime.sessionId}|${phase}|${upperDir}|${contractType}|${digit}|${timeWindow}`;

    // ── Guard 3: Key-based throttle ──
    if (this.virtualEmitMap.has(virtualKey)) return;

    // Evict oldest entries if map grows too large
    if (this.virtualEmitMap.size >= StrategyEngine.VIRTUAL_MAP_MAX) {
      const cutoff = Date.now() - StrategyEngine.VIRTUAL_THROTTLE_MS * 2;
      for (const [k, v] of this.virtualEmitMap) {
        if (v < cutoff) this.virtualEmitMap.delete(k);
      }
    }
    this.virtualEmitMap.set(virtualKey, Date.now());

    const stakeRef = (runtime.strategyConfig?.valor_entrada as number) || 0;
    const symbol = runtime.tickStream?.currentSymbol ?? null;

    this.emit(runtime, {
      userId: runtime.userId,
      sessionId: runtime.sessionId,
      eventType: "virtual_trade_result",
      severity: virtualOutcome === "win_virtual" ? "info" : "warning",
      title: "RESULTADO VIRTUAL",
      message: `Simulação: ${virtualOutcome === "win_virtual" ? "WIN" : "LOSS"} virtual — ${direction} — dígito ${digit}`,
      phase,
      symbol,
      context: this.logCtx(runtime, phase),
      data: {
        virtual_key: virtualKey,
        outcome: virtualOutcome,
        virtual: true,
        direction,
        contract_type: contractType,
        symbol,
        phase,
        trade_mode: context.tradingMode,
        trigger_reason: decision.reason,
        confidence: decision.passedPct,
        reference_tick_time: new Date(tick.timestamp * 1000).toISOString(),
        reference_tick_digit: digit,
        reference_tick_price: tick.price,
        stake_reference: stakeRef,
      },
      action: "Registrar resultado virtual para auditoria visual sem impacto financeiro",
    });
  }

  // ─── Post-Trade Protection ───────────────────────────────

  private updateRuntimePostTrade(runtime: SessionRuntime, result: ContractResult): void {
    const profit = result.profit ?? 0;
    const isWin = result.outcome === "win";

    runtime.lastTradeAt = Date.now();
    runtime.lastOutcome = isWin ? "win" : "loss";

    if (result.payout != null) runtime.lastTradePayout = result.payout;
    if (result.stake != null) runtime.lastTradeStake = result.stake;

    if (result.balanceAfter != null && runtime.derivClient) {
      runtime.derivClient.accountBalance = result.balanceAfter;
      logger.debug(CTX, "Balance synced from Deriv settlement", {
        sessionId: runtime.sessionId,
        balanceAfter: result.balanceAfter,
      });
    } else if (runtime.derivClient) {
      const currentBalance = runtime.derivClient.accountBalance;
      if (currentBalance != null) {
        runtime.derivClient.accountBalance = currentBalance + profit;
        logger.debug(CTX, "Balance updated via fallback calc", {
          sessionId: runtime.sessionId,
          calculated: currentBalance + profit,
        });
      }
    }

    runtime.totalTrades += 1;
    runtime.lucroAtual += profit;
    runtime.lucroMaximo = Math.max(runtime.lucroMaximo, runtime.lucroAtual);
    runtime.lucroMinimo = Math.min(runtime.lucroMinimo, runtime.lucroAtual);

    if (isWin) {
      runtime.totalWins += 1;
      runtime.consecutiveLosses = 0;
      runtime.consecutiveWins += 1;
    } else {
      runtime.totalLosses += 1;
      runtime.consecutiveLosses += 1;
      runtime.consecutiveWins = 0;
      // Track peak loss streak for session summary (LOG 20)
      runtime.maxConsecutiveLosses = Math.max(runtime.maxConsecutiveLosses, runtime.consecutiveLosses);
    }

    logger.debug(CTX, "Runtime state updated post-trade", {
      sessionId: runtime.sessionId,
      lucroAtual: runtime.lucroAtual,
      lucroMaximo: runtime.lucroMaximo,
      totalTrades: runtime.totalTrades,
      consecutiveLosses: runtime.consecutiveLosses,
      accountBalance: runtime.derivClient?.accountBalance ?? null,
    });
  }

  private async evaluateProtectionPostTrade(
    runtime: SessionRuntime,
    result: ContractResult,
  ): Promise<boolean> {
    const config = runtime.strategyConfig || {};

    const input: ProtectionInput = {
      lucroAtual: runtime.lucroAtual,
      lucroMaximo: runtime.lucroMaximo,
      saldoInicial: (config.saldo_inicial as number) ?? 0,
      totalTrades: runtime.totalTrades,
      totalWins: runtime.totalWins,
      totalLosses: runtime.totalLosses,
      consecutiveLosses: runtime.consecutiveLosses,

      lastOutcome: result.outcome as "win" | "loss" | "error" | "timeout",
      lastProfit: result.profit,

      alvoLucro: (config.alvo_lucro as number) ?? null,
      limitePerda: (config.limite_perda as number) ?? null,
      stopBlindado: (config.stop_blindado as boolean) ?? false,
      stopAtivarPct: (config.stop_ativar_pct as number) ?? null,
      stopProtegerPct: (config.stop_proteger_pct as number) ?? null,
      pausaTecnica: (config.pausa_tecnica as boolean) ?? false,
      pausaLosses: (config.pausa_losses as number) ?? null,
      pausaDuracao: (config.pausa_duracao as number) ?? null,
    };

    const verdict = evaluateProtection(input);

    if (verdict.action === "continue") {
      logger.debug(CTX, "Protection: continue", { sessionId: runtime.sessionId });
      return true;
    }

    const phase = runtime.emRecuperacao ? "recuperacao" : "entrada";

    if (verdict.action === "stop") {
      logger.info(CTX, `Protection: STOP — ${verdict.rule}`, {
        sessionId: runtime.sessionId,
        reason: verdict.reason,
      });

      const balance = runtime.derivClient?.accountBalance ?? null;

      if (verdict.rule === "stop_gain") {
        // LOG 19 — Meta de Lucro Atingida
        const l19 = Z.log19(
          (config.alvo_lucro as number) ?? 0,
          runtime.lucroAtual,
          balance,
          runtime.totalTrades,
        );
        this.emit(runtime, {
          userId: runtime.userId,
          sessionId: runtime.sessionId,
          eventType: "stop_gain_triggered",
          severity: "info",
          title: l19.title,
          message: l19.message,
          profit: runtime.lucroAtual,
          context: this.logCtx(runtime, phase),
          data: { ...l19.data, rule: verdict.rule },
          action: l19.action,
        });
      } else if (verdict.rule === "stop_blindado") {
        // LOG 17 — Stop Blindado Atingido
        const protegerPct = (config.stop_proteger_pct as number | null) ?? 50;
        const protectedFloor = runtime.lucroMaximo * (protegerPct / 100);
        const l17 = Z.log17(runtime.lucroAtual, protectedFloor);
        this.emit(runtime, {
          userId: runtime.userId,
          sessionId: runtime.sessionId,
          eventType: "stop_blindado_triggered",
          severity: "warning",
          title: l17.title,
          message: l17.message,
          profit: runtime.lucroAtual,
          context: this.logCtx(runtime, phase),
          data: { ...l17.data, rule: verdict.rule, lucro_maximo: runtime.lucroMaximo },
          action: l17.action,
        });
      } else {
        // LOG 18 — Stop Loss Atingido
        const l18 = Z.log18(runtime.lucroAtual, balance);
        this.emit(runtime, {
          userId: runtime.userId,
          sessionId: runtime.sessionId,
          eventType: "stop_loss_triggered",
          severity: "error",
          title: l18.title,
          message: l18.message,
          profit: runtime.lucroAtual,
          context: this.logCtx(runtime, phase),
          data: { ...l18.data, rule: verdict.rule },
          action: l18.action,
        });
      }

      await this.stopSession(runtime, verdict.reason);
      return false;
    }

    if (verdict.action === "pause") {
      logger.info(CTX, `Protection: PAUSE — ${verdict.rule}`, {
        sessionId: runtime.sessionId,
        reason: verdict.reason,
      });

      // LOG 12 — Pausa Estratégica
      // pausa_duracao is stored in MINUTES (frontend contract)
      const pausaDuracaoMinutos = input.pausaDuracao ?? 1;
      const pausaDuracaoSeconds = pausaDuracaoMinutos * 60;
      const l12 = Z.log12(pausaDuracaoSeconds);
      this.emit(runtime, {
        userId: runtime.userId,
        sessionId: runtime.sessionId,
        eventType: "pausa_tecnica_triggered",
        severity: "warning",
        title: l12.title,
        message: l12.message,
        context: this.logCtx(runtime, phase),
        data: { ...l12.data, consecutive_losses: runtime.consecutiveLosses, pause_minutes: pausaDuracaoMinutos },
        action: l12.action,
      });

      await this.pauseSession(runtime, pausaDuracaoSeconds);
      return false;
    }

    return true;
  }

  // ─── Post-Trade Recovery ─────────────────────────────────

  private evaluateRecoveryPostTrade(
    runtime: SessionRuntime,
    result: ContractResult,
    execParams: ExecutionParams,
  ): void {
    // ── Build recovery input via production helper ──────────
    const { input, perfilRisco, percentualLucro, installmentConfig } =
      buildRecoveryInput(
        runtime.strategyConfig || {},
        {
          emRecuperacao: runtime.emRecuperacao,
          valorRecuperar: runtime.valorRecuperar,
          parcelaAtual: runtime.parcelaAtual,
          emRecuperacaoParcelada: runtime.emRecuperacaoParcelada,
          prejuizoAcumuladoCiclo: runtime.prejuizoAcumuladoCiclo,
          parcelasExecutadas: runtime.parcelasExecutadas,
          consecutiveLossesRecovery: runtime.consecutiveLossesRecovery,
        },
        { outcome: result.outcome as "win" | "loss", profit: result.profit, payout: result.payout },
        { stake: execParams.stake, phase: execParams.phase },
      );

    const verdict = evaluateRecovery(input);

    // Apply verdict to runtime
    runtime.emRecuperacao = verdict.emRecuperacao;
    runtime.valorRecuperar = verdict.valorRecuperar;
    runtime.parcelaAtual = verdict.parcelaAtual;
    runtime.nextRecoveryStake = verdict.nextStake;
    runtime.emRecuperacaoParcelada = verdict.emRecuperacaoParcelada;
    runtime.prejuizoAcumuladoCiclo = verdict.prejuizoAcumuladoCiclo;
    runtime.parcelasExecutadas = verdict.parcelasExecutadas;
    runtime.consecutiveLossesRecovery = verdict.consecutiveLossesRecovery;

    // ── SOROS ISOLATION: reset Soros state on recovery transitions ──
    // Recovery wins must NEVER arm Soros. On enter/exit recovery,
    // reset consecutiveWins and last trade financial data to prevent
    // stale Soros activation after recovery concludes.
    if (verdict.action === "enter_recovery" || verdict.action === "exit_recovery") {
      const prevWins = runtime.consecutiveWins;
      runtime.consecutiveWins = 0;
      runtime.lastTradeStake = null;
      runtime.lastTradePayout = null;

      if (prevWins > 0) {
        logger.info(CTX, `Soros state reset on ${verdict.action} (was consecutiveWins=${prevWins})`, {
          sessionId: runtime.sessionId,
          action: verdict.action,
        });
      }
    }

    logger.info(CTX, `Recovery: ${verdict.action}`, {
      sessionId: runtime.sessionId,
      action: verdict.action,
      emRecuperacao: verdict.emRecuperacao,
      emRecuperacaoParcelada: verdict.emRecuperacaoParcelada,
      valorRecuperar: verdict.valorRecuperar,
      parcelaAtual: verdict.parcelaAtual,
      prejuizoAcumuladoCiclo: verdict.prejuizoAcumuladoCiclo,
      parcelasExecutadas: verdict.parcelasExecutadas,
      consecutiveLossesRecovery: verdict.consecutiveLossesRecovery,
      nextStake: verdict.nextStake,
      reason: verdict.reason,
    });

    if (verdict.action === "enter_recovery") {
      // Track recovery activations for session summary (LOG 20)
      runtime.recoveryActivations += 1;

      const strategyConfig = runtime.strategyConfig || {};
      const contractPrev = (strategyConfig[`tipo_entrada`] as string) || null;
      const contractNew = (strategyConfig[`tipo_recuperacao`] as string) || contractPrev;
      if (contractNew !== contractPrev) {
        const l10 = Z.log10(contractPrev, contractNew, runtime.currentTradingMode);
        this.emit(runtime, {
          userId: runtime.userId,
          sessionId: runtime.sessionId,
          eventType: "contract_switch",
          severity: "warning",
          title: l10.title,
          message: l10.message,
          stake: verdict.nextStake,
          context: this.logCtx(runtime, "recuperacao"),
          data: l10.data,
          action: l10.action,
        });
      }

      const l11 = Z.log11(verdict.parcelaAtual, verdict.valorRecuperar, verdict.nextStake, perfilRisco);
      logger.info(CTX, "RECOVERY ENTERED", {
        sessionId: runtime.sessionId,
        valorRecuperar: verdict.valorRecuperar,
        nextRecoveryStake: verdict.nextStake,
        exposureAtual: runtime.exposureAtual,
        parcelaAtual: verdict.parcelaAtual,
        perfil: perfilRisco,
      });
      this.emit(runtime, {
        userId: runtime.userId,
        sessionId: runtime.sessionId,
        eventType: "recovery_entered",
        severity: "warning",
        title: l11.title,
        message: l11.message,
        stake: verdict.nextStake,
        context: this.logCtx(runtime, "recuperacao"),
        action: l11.action,
      });
    } else if (verdict.action === "enter_installment_recovery") {
      // LOG: Entering installment recovery mode
      this.emit(runtime, {
        userId: runtime.userId,
        sessionId: runtime.sessionId,
        eventType: "installment_recovery_entered",
        severity: "warning",
        title: "Recuperação Parcelada Ativada",
        message: `Gatilho: ${verdict.consecutiveLossesRecovery} perdas consecutivas. Prejuízo acumulado: $${verdict.prejuizoAcumuladoCiclo.toFixed(2)}. Valor a recuperar: $${verdict.valorRecuperar.toFixed(2)}. Parcelas: ${installmentConfig.quantidadeParcelasRecuperacao}. Stake: $${verdict.nextStake.toFixed(2)}`,
        stake: verdict.nextStake,
        context: this.logCtx(runtime, "recuperacao"),
        data: {
          trigger_losses: verdict.consecutiveLossesRecovery,
          prejuizo_acumulado: verdict.prejuizoAcumuladoCiclo,
          valor_recuperar: verdict.valorRecuperar,
          quantidade_parcelas: installmentConfig.quantidadeParcelasRecuperacao,
          lucro_adicional_pct: installmentConfig.lucroAdicionalRecuperacaoPct,
          next_stake: verdict.nextStake,
          parcelas_executadas: verdict.parcelasExecutadas,
          perfil: perfilRisco,
        },
        action: "Executar recuperação parcelada com stake reduzida",
      });
    } else if (verdict.action === "continue_installment_recovery") {
      // LOG: Continuing installment recovery
      const isWinContinue = (result.outcome === "win");
      this.emit(runtime, {
        userId: runtime.userId,
        sessionId: runtime.sessionId,
        eventType: "installment_recovery_continued",
        severity: isWinContinue ? "info" : "warning",
        title: isWinContinue ? "Parcela Recuperada" : "Recuperação Parcelada — Nova Perda",
        message: isWinContinue
          ? `Win parcial: saldo pendente $${verdict.valorRecuperar.toFixed(2)}. Parcelas executadas: ${verdict.parcelasExecutadas}. Próxima stake: $${verdict.nextStake.toFixed(2)}`
          : `Loss na parcelada: prejuízo acumulado $${verdict.prejuizoAcumuladoCiclo.toFixed(2)}. Recalculando. Stake: $${verdict.nextStake.toFixed(2)}`,
        stake: verdict.nextStake,
        context: this.logCtx(runtime, "recuperacao"),
        data: {
          outcome: result.outcome,
          prejuizo_acumulado: verdict.prejuizoAcumuladoCiclo,
          valor_recuperar: verdict.valorRecuperar,
          parcelas_executadas: verdict.parcelasExecutadas,
          consecutive_losses_recovery: verdict.consecutiveLossesRecovery,
          next_stake: verdict.nextStake,
          perfil: perfilRisco,
        },
        action: isWinContinue ? "Continuar recuperação do saldo pendente" : "Recalcular e continuar recuperação",
      });
    } else if (verdict.action === "continue_recovery") {
      const l11 = Z.log11(verdict.parcelaAtual, verdict.valorRecuperar, verdict.nextStake, perfilRisco);
      this.emit(runtime, {
        userId: runtime.userId,
        sessionId: runtime.sessionId,
        eventType: "recovery_continued",
        title: l11.title,
        message: l11.message,
        stake: verdict.nextStake,
        context: this.logCtx(runtime, "recuperacao"),
        action: l11.action,
      });

      // LOG 11A — Condição de Fim da Recuperação
      const extraProfit = verdict.valorRecuperar * (percentualLucro / 100);
      const recoveryTarget = verdict.valorRecuperar;
      const recoveredSoFar = input.valorRecuperar - verdict.valorRecuperar;
      const l11A = Z.log11A(
        perfilRisco,
        verdict.valorRecuperar,
        extraProfit,
        recoveryTarget,
        Math.max(0, recoveredSoFar),
        verdict.valorRecuperar <= 0 ? "Concluída" : "Em andamento",
      );
      this.emit(runtime, {
        userId: runtime.userId,
        sessionId: runtime.sessionId,
        eventType: "recovery_end_condition",
        title: l11A.title,
        message: l11A.message,
        context: this.logCtx(runtime, "recuperacao"),
        data: l11A.data,
        action: l11A.action,
      });
    } else if (verdict.action === "exit_recovery") {
      const extraProfit = percentualLucro > 0 ? input.valorRecuperar * (percentualLucro / 100) : 0;
      const l13 = Z.log13(input.valorRecuperar, extraProfit, input.valorRecuperar + extraProfit);
      this.emit(runtime, {
        userId: runtime.userId,
        sessionId: runtime.sessionId,
        eventType: "recovery_exited",
        severity: "info",
        title: l13.title,
        message: l13.message,
        context: this.logCtx(runtime, execParams.phase),
        data: {
          ...l13.data,
          was_installment: input.emRecuperacaoParcelada,
          parcelas_executadas: input.parcelasExecutadas,
          prejuizo_acumulado_ciclo: input.prejuizoAcumuladoCiclo,
        },
        action: l13.action,
      });

      const recoveryStratConfig = runtime.strategyConfig || {};
      const contractRecovery = (recoveryStratConfig.tipo_recuperacao as string) || null;
      const contractPrimary = (recoveryStratConfig.tipo_entrada as string) || null;
      const l13A = Z.log13A(contractRecovery, contractPrimary, runtime.currentTradingMode);
      this.emit(runtime, {
        userId: runtime.userId,
        sessionId: runtime.sessionId,
        eventType: "post_recovery_reset",
        title: l13A.title,
        message: l13A.message,
        context: this.logCtx(runtime, "entrada"),
        data: l13A.data,
        action: l13A.action,
      });
    }

    // ─── Trading Mode Transition ──────────────────────────
    const prevMode = runtime.currentTradingMode;
    this.applyModeTransition(runtime, verdict.action, result.outcome as "win" | "loss");
    if (runtime.currentTradingMode !== prevMode) {
      this.computeRequiredTicks(runtime);
    }
  }


  // ─── Trading Mode Transition ────────────────────────────

  private static readonly RECOVERY_NORMAL_LOSS_THRESHOLD = 2;

  private applyModeTransition(
    runtime: SessionRuntime,
    action: string,
    outcome: "win" | "loss",
  ): void {
    const prevMode = runtime.currentTradingMode;

    if (action === "enter_recovery") {
      // VELOZ mode: do NOT downgrade — VELOZ bypasses all filters globally
      if (runtime.initialTradingMode === "veloz") {
        runtime.currentTradingMode = "veloz";
        runtime.recoveryNormalLosses = 0;
        logger.info(CTX, `Recovery entered — keeping VELOZ mode (global bypass active)`, {
          sessionId: runtime.sessionId,
        });
        return;
      }

      runtime.currentTradingMode = "normal";
      runtime.recoveryNormalLosses = 0;

      if (prevMode !== "normal") {
        logger.info(CTX, `Mode transition: ${prevMode} → normal (entering recovery)`, {
          sessionId: runtime.sessionId,
        });
        const l09 = Z.log09(prevMode, "normal", "Entrada em recuperação");
        this.emit(runtime, {
          userId: runtime.userId,
          sessionId: runtime.sessionId,
          eventType: "mode_transition",
          title: l09.title,
          message: l09.message,
          context: this.logCtx(runtime),
          data: { ...l09.data, trigger: "enter_recovery" },
          action: l09.action,
        });
      }
      return;
    }

    if (action === "exit_recovery") {
      runtime.currentTradingMode = runtime.initialTradingMode;
      runtime.recoveryNormalLosses = 0;
      runtime.exposureAtual = 0;

      if (prevMode !== runtime.initialTradingMode) {
        const reason = "Recuperação concluída";
        logger.info(CTX, `Mode transition: ${prevMode} → ${runtime.initialTradingMode} (${reason})`, {
          sessionId: runtime.sessionId,
        });
        const l09 = Z.log09(prevMode, runtime.initialTradingMode, reason);
        this.emit(runtime, {
          userId: runtime.userId,
          sessionId: runtime.sessionId,
          eventType: "mode_transition",
          severity: "info",
          title: l09.title,
          message: l09.message,
          context: this.logCtx(runtime),
          data: { ...l09.data, trigger: action },
          action: l09.action,
        });
      }
      return;
    }

    // VELOZ mode: never escalate — filters are globally bypassed
    if (runtime.initialTradingMode === "veloz") {
      return;
    }

    if (action === "continue_recovery" && outcome === "loss" && runtime.currentTradingMode === "normal") {
      runtime.recoveryNormalLosses++;

      if (runtime.recoveryNormalLosses >= StrategyEngine.RECOVERY_NORMAL_LOSS_THRESHOLD) {
        runtime.currentTradingMode = "preciso";
        logger.info(CTX, `Mode transition: normal → preciso (${runtime.recoveryNormalLosses} losses in NORMAL during recovery)`, {
          sessionId: runtime.sessionId,
        });
        const l09 = Z.log09("normal", "preciso", `${runtime.recoveryNormalLosses} losses consecutivos na recuperação`);
        this.emit(runtime, {
          userId: runtime.userId,
          sessionId: runtime.sessionId,
          eventType: "mode_transition",
          severity: "warning",
          title: l09.title,
          message: l09.message,
          context: this.logCtx(runtime),
          data: { ...l09.data, recovery_normal_losses: runtime.recoveryNormalLosses, trigger: "escalation" },
          action: l09.action,
        });
      }
    }
  }


  private async stopSession(runtime: SessionRuntime, reason: string): Promise<void> {
    runtime.status = "paused"; // prevent further ticks while stopping

    // LOG: session_end — built via extracted sessionLifecycle module
    const payload = buildSessionEndPayload(runtime, reason, this.nextEventIndex(runtime));
    emitEngineLog(payload);

    try {
      await getSupabase()
        .from("trading_sessions")
        .update({
          status: "stopped",
          ended_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
          stop_reason: reason,
          ...this.runtimeStateSnapshot(runtime),
        })
        .eq("id", runtime.sessionId);
    } catch (err) {
      logger.error(CTX, "Failed to persist stop status", {
        sessionId: runtime.sessionId,
        error: (err as Error).message,
      });
    }

    // Classify stop reason for the trigger label
    const { classifyStopReason: classify } = await import("../../lib/classifyStopReason");
    const trigger = classify(reason); // e.g. "stop_loss", "take_profit", "stop_blindado"

    // Finalize: emit session_summary + session_stopped, remove from activeSessions
    const { finalizeSession } = await import("../../sessions/sessionManager");
    await finalizeSession(runtime.sessionId, runtime.userId, trigger);

    logger.info(CTX, `Session stopped by protection`, {
      sessionId: runtime.sessionId,
      reason,
    });
  }

  // classifyStopReason is now imported from worker/src/lib/classifyStopReason.ts

  private async pauseSession(runtime: SessionRuntime, durationSeconds: number): Promise<void> {
    runtime.status = "paused";
    runtime.pauseCount += 1;

    try {
      await getSupabase()
        .from("trading_sessions")
        .update({
          status: "paused",
          paused_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
          ...this.runtimeStateSnapshot(runtime),
        })
        .eq("id", runtime.sessionId);
    } catch (err) {
      logger.error(CTX, "Failed to persist pause status", {
        sessionId: runtime.sessionId,
        error: (err as Error).message,
      });
    }

    if (runtime.pausaTimer) {
      clearTimeout(runtime.pausaTimer);
      runtime.pausaTimer = null;
    }

    const durationMs = durationSeconds * 1000;
    logger.info(CTX, `Pausa técnica: will resume in ${durationSeconds}s`, {
      sessionId: runtime.sessionId,
    });

    runtime.pausaTimer = setTimeout(async () => {
      runtime.pausaTimer = null;
      runtime.consecutiveLosses = 0;
      runtime.status = "running";

      try {
        await getSupabase()
          .from("trading_sessions")
          .update({
            status: "running",
            paused_at: null,
            updated_at: new Date().toISOString(),
          })
          .eq("id", runtime.sessionId);
      } catch (err) {
        logger.error(CTX, "Failed to persist resume after pause", {
          sessionId: runtime.sessionId,
          error: (err as Error).message,
        });
      }

      // LOG 12A — Retorno da Pausa Estratégica
      const l12A = Z.log12A();
      this.emit(runtime, {
        userId: runtime.userId,
        sessionId: runtime.sessionId,
        eventType: "pause_return",
        title: l12A.title,
        message: l12A.message,
        context: this.logCtx(runtime),
        data: l12A.data,
        action: l12A.action,
      });

      logger.info(CTX, `Pausa técnica ended — session resumed`, {
        sessionId: runtime.sessionId,
      });
    }, durationMs);
  }

  // ─── Runtime Persistence ──────────────────────────────────
  //
  // SINGLE SOURCE OF TRUTH for trading_sessions runtime fields.
  // This is the ONLY function that writes session counters and state
  // (lucro_atual, total_trades, em_recuperacao, modo_atual, etc.) to the DB.
  //
  // Called ONCE per trade cycle, AFTER all evaluations are complete:
  //   updateRuntimePostTrade → evaluateProtection → evaluateRecovery → persistRuntimeState
  //
  // Other functions (persistTradeResult, heartbeat) must NOT write these fields.
  // See persistTradeResult() in contractExecutor.ts for detailed rationale.

  private runtimeStateSnapshot(runtime: SessionRuntime) {
    return extractedRuntimeStateSnapshot(runtime);
  }

  private async persistRuntimeState(runtime: SessionRuntime): Promise<void> {
    try {
      const snapshot = this.runtimeStateSnapshot(runtime);
      const { error } = await getSupabase()
        .from("trading_sessions")
        .update({
          ...snapshot,
          updated_at: new Date().toISOString(),
        })
        .eq("id", runtime.sessionId);

      if (error) {
        logger.error(CTX, "DB error persisting runtime state (silent failure)", {
          sessionId: runtime.sessionId,
          errorMessage: error.message,
          errorCode: error.code,
          errorDetails: error.details,
          snapshot: {
            lucro_atual: snapshot.lucro_atual,
            total_trades: snapshot.total_trades,
            total_wins: snapshot.total_wins,
            total_losses: snapshot.total_losses,
            saldo_atual: snapshot.saldo_atual,
          },
        });
      } else {
        logger.debug(CTX, "Runtime state persisted", {
          sessionId: runtime.sessionId,
          lucro_atual: snapshot.lucro_atual,
          total_trades: snapshot.total_trades,
        });
      }
    } catch (err) {
      logger.error(CTX, "Failed to persist runtime state (exception)", {
        sessionId: runtime.sessionId,
        error: (err as Error).message,
      });
    }
  }

  // ─── Lifecycle ───────────────────────────────────────────

  async pause(runtime: SessionRuntime): Promise<void> {
    logger.info(CTX, `Pausing strategy engine`, { sessionId: runtime.sessionId });
  }

  async resume(runtime: SessionRuntime): Promise<void> {
    logger.info(CTX, `Resuming strategy engine`, { sessionId: runtime.sessionId });
  }

  async stop(runtime: SessionRuntime): Promise<void> {
    logger.info(CTX, `Stopping strategy engine`, { sessionId: runtime.sessionId });

    // Emit session_end if not already emitted by stopSession()
    // stopSession() sets status="paused" before calling stop(), so if status
    // is still "running" here, it means this is a manual/external stop.
    if (runtime.status === "running" && !shutdownInProgress) {
      const payload = buildSessionEndPayload(
        runtime,
        "Manual stop by command",
        this.nextEventIndex(runtime),
      );
      emitEngineLog(payload);
    }

    abortSettlement(runtime.sessionId);
    this.stopDbHeartbeat(runtime);

    if (runtime.pausaTimer) {
      clearTimeout(runtime.pausaTimer);
      runtime.pausaTimer = null;
    }

    if (runtime.tickStream) {
      await runtime.tickStream.destroy();
      runtime.tickStream = null;
    }
    if (runtime.derivClient) {
      await runtime.derivClient.disconnect();
      runtime.derivClient = null;
    }

    runtime.tickBuffer.clear();
    runtime.tradeLock = false;
    runtime.currentContractId = null;
  }
}
