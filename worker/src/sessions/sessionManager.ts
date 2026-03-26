import { getSupabase } from "../infra/supabaseClient";
import { logger } from "../infra/logger";
import { config } from "../config";
import { activeSessions } from "./activeSessions";
import { createEngine, hasEngine } from "./sessionRouter";
import { EngineCommand, SessionRuntime, SessionType } from "./sessionTypes";
import { CircularBuffer } from "../infra/circularBuffer";
import { emitEngineLog, clearThrottle } from "../infra/engineLogger";
import * as Z from "../infra/zenixLogs";
import { shutdownInProgress } from "../infra/shutdownFlag";

const CTX = "SessionManager";
const TICK_BUFFER_SIZE = 200;

// ─── Helper ────────────────────────────────────────────────

function logCtx(sessionId: string | null) {
  return {
    session_id: sessionId,
    timestamp: new Date().toISOString(),
    phase: null as "entrada" | "recuperacao" | null,
    mode: null as string | null,
    contract: null as string | null,
  };
}

/**
 * Handle an incoming engine command.
 */
export async function handleCommand(cmd: EngineCommand): Promise<void> {
  switch (cmd.command_type) {
    case "start":
      await handleStart(cmd);
      break;
    case "pause":
      await handlePause(cmd);
      break;
    case "resume":
      await handleResume(cmd);
      break;
    case "stop":
      await handleStop(cmd);
      break;
    default:
      logger.warn(CTX, `Unknown command type: ${cmd.command_type}`, { commandId: cmd.id });
  }
}

/**
 * Build a fresh SessionRuntime with all default fields.
 */
function buildRuntime(
  sessionId: string,
  userId: string,
  sessionType: SessionType,
  strategyId: string | null,
  status: "running" | "paused",
  engine: ReturnType<typeof createEngine>,
  strategyConfig: Record<string, unknown> | null,
  derivToken: string | null,
): SessionRuntime {
  return {
    sessionId,
    userId,
    sessionType,
    strategyId,
    status,
    engine,
    derivClient: null,
    tickStream: null,
    tickBuffer: new CircularBuffer(TICK_BUFFER_SIZE),
    strategyConfig,
    derivToken,
    lastActivityAt: Date.now(),
    tradeLock: false,
    currentContractId: null,
    heartbeatTimer: null,
    lucroAtual: 0,
    lucroMaximo: 0,
    consecutiveLosses: 0,
    consecutiveWins: 0,
    totalTrades: 0,
    totalWins: 0,
    totalLosses: 0,
    pausaTimer: null,
    emRecuperacao: false,
    valorRecuperar: 0,
    parcelaAtual: 0,
    nextRecoveryStake: 0,
    lastTradeAt: null,
    lastOutcome: null,
    lastTradePayout: null,
    lastTradeStake: null,
    initialTradingMode: ((strategyConfig as Record<string, unknown> | null)?.modo_negociacao as string) || "normal",
    currentTradingMode: ((strategyConfig as Record<string, unknown> | null)?.modo_negociacao as string) || "normal",
    recoveryNormalLosses: 0,
    // ── Installment recovery state (in-memory) ──
    emRecuperacaoParcelada: false,
    prejuizoAcumuladoCiclo: 0,
    parcelasExecutadas: 0,
    consecutiveLossesRecovery: 0,
    // ── Session summary counters (not persisted mid-session) ──
    recoveryActivations: 0,
    pauseCount: 0,
    maxConsecutiveLosses: 0,
    lucroMinimo: 0,
    isProcessingTick: false,
    eventIndex: 0,
    // ── Risk Engine state ──
    saldoInicial: 0,
    exposureAtual: 0,
  };
}

/**
 * Start a new trading session.
 */
async function handleStart(cmd: EngineCommand): Promise<void> {
  if (!cmd.strategy_id) {
    throw new Error("strategy_id is required to start a session");
  }

  // Guard: prevent duplicate sessions for the same user
  const existingSessions = activeSessions.getByUserId(cmd.user_id);
  if (existingSessions.length > 0) {
    const activeIds = existingSessions.map((s) => s.sessionId).join(", ");
    throw new Error(`User already has active session(s): ${activeIds}. Stop them before starting a new one.`);
  }

  const supabase = getSupabase();

  // Load strategy from DB
  const { data: strategy, error: stratError } = await supabase
    .from("strategies")
    .select("*")
    .eq("id", cmd.strategy_id)
    .single();

  if (stratError || !strategy) {
    throw new Error(`Strategy not found: ${cmd.strategy_id}`);
  }

  if (strategy.status !== "ativa") {
    throw new Error(
      `Cannot start strategy with status '${strategy.status}'. Only strategies with status 'ativa' can be started.`
    );
  }

  // Load user's active Deriv account token
  const { data: derivAccount } = await supabase
    .from("deriv_accounts")
    .select("token, account_id")
    .eq("user_id", cmd.user_id)
    .eq("is_active", true)
    .single();

  if (!derivAccount?.token) {
    throw new Error("No active Deriv account found for user");
  }

  // Create trading session in DB
  const { data: session, error: sessionError } = await supabase
    .from("trading_sessions")
    .insert({
      user_id: cmd.user_id,
      strategy_id: cmd.strategy_id,
      session_type: "strategy" as SessionType,
      status: "running",
      worker_id: config.worker.id,
      modo_atual: strategy.modo_negociacao || "normal",
    })
    .select()
    .single();

  if (sessionError || !session) {
    throw new Error(`Failed to create session: ${sessionError?.message}`);
  }

  const sessionType: SessionType = (session as Record<string, unknown>).session_type as SessionType || "strategy";

  if (!hasEngine(sessionType)) {
    throw new Error(`No engine available for session type: ${sessionType}`);
  }

  const engine = createEngine(sessionType);

  const runtime = buildRuntime(
    session.id,
    cmd.user_id,
    sessionType,
    cmd.strategy_id,
    "running",
    engine,
    strategy as Record<string, unknown>,
    derivAccount.token,
  );

  activeSessions.set(session.id, runtime);

  await engine.initialize(runtime);

  logger.info(CTX, `Session started`, {
    sessionId: session.id,
    sessionType,
    strategyId: cmd.strategy_id,
    userId: cmd.user_id,
  });

  // LOG 01 — Início de Sessão Diária
  // Note: balanceStart is null here because Deriv connection hasn't been
  // established yet. The real saldo_inicial is captured in StrategyEngine.initialize()
  // after Deriv authorization succeeds. See captureInitialBalance().
  const strategyRecord = strategy as Record<string, unknown>;
  const l01 = Z.log01({
    balanceStart: null,
    profitTarget: (strategyRecord.alvo_lucro as number | null) ?? null,
    stopLoss: (strategyRecord.limite_perda as number | null) ?? null,
    strategyName: (strategyRecord.nome as string) || cmd.strategy_id!,
    symbol: (strategyRecord.mercado_entrada as string) || null,
    contractPrimary: (strategyRecord.tipo_entrada as string) || null,
    payoutPrimaryPct: (strategyRecord.retorno_min as number | null) ?? null,
    contractRecovery: (strategyRecord.tipo_recuperacao as string) || null,
    payoutRecoveryPct: (strategyRecord.retorno_min as number | null) ?? null,
    riskProfile: (strategyRecord.perfil_risco as string) || "fixo",
    stopBlindado: (strategyRecord.stop_blindado as boolean) ?? false,
    blindadoTriggerPct: (strategyRecord.stop_ativar_pct as number | null) ?? 40,
    blindadoProtectPct: (strategyRecord.stop_proteger_pct as number | null) ?? 50,
    tradingMode: (strategyRecord.modo_negociacao as string) || "normal",
  });

  emitEngineLog({
    userId: cmd.user_id,
    sessionId: session.id,
    eventType: "session_started",
    severity: "info",
    title: l01.title,
    message: l01.message,
    symbol: (strategyRecord.mercado_entrada as string) || null,
    context: { ...logCtx(session.id), mode: (strategyRecord.modo_negociacao as string) || "normal" },
    data: l01.data,
    action: l01.action,
    metadata: { sessionType, strategyId: cmd.strategy_id },
  });
}

/**
 * Pause an active session.
 *
 * PAUSE SEMANTICS:
 * - Sets runtime.status = "paused" so onTick returns immediately
 * - Persists status = "paused" to DB so monitor reflects the state
 * - Does NOT disconnect from Deriv — ticks still arrive but are not processed
 * - Does NOT cancel in-flight contracts (tradeLock may still be active)
 * - Resume restores status = "running" to continue processing ticks
 * - A paused session can still be stopped at any time
 */
async function handlePause(cmd: EngineCommand): Promise<void> {
  if (!cmd.session_id) throw new Error("session_id is required to pause");

  const runtime = activeSessions.get(cmd.session_id);
  if (!runtime) throw new Error(`Session not found in memory: ${cmd.session_id}`);

  if (runtime.engine) {
    await runtime.engine.pause(runtime);
  }

  runtime.status = "paused";
  runtime.pauseCount += 1;

  await getSupabase()
    .from("trading_sessions")
    .update({ status: "paused", updated_at: new Date().toISOString() })
    .eq("id", cmd.session_id);

  logger.info(CTX, `Session paused`, { sessionId: cmd.session_id, pauseCount: runtime.pauseCount });

  emitEngineLog({
    userId: cmd.user_id,
    sessionId: cmd.session_id,
    eventType: "session_paused",
    title: "Sessão pausada",
    message: "Sessão pausada pelo usuário",
    context: logCtx(cmd.session_id),
    data: { trigger: "user_action", pause_count: runtime.pauseCount },
    action: "Aguardar comando de retomada",
  });
}

/**
 * Resume a paused session.
 */
async function handleResume(cmd: EngineCommand): Promise<void> {
  if (!cmd.session_id) throw new Error("session_id is required to resume");

  const runtime = activeSessions.get(cmd.session_id);
  if (!runtime) throw new Error(`Session not found in memory: ${cmd.session_id}`);

  if (runtime.engine) {
    await runtime.engine.resume(runtime);
  }

  runtime.status = "running";

  await getSupabase()
    .from("trading_sessions")
    .update({ status: "running", updated_at: new Date().toISOString() })
    .eq("id", cmd.session_id);

  logger.info(CTX, `Session resumed`, { sessionId: cmd.session_id });

  emitEngineLog({
    userId: cmd.user_id,
    sessionId: cmd.session_id,
    eventType: "session_resumed",
    title: "Sessão retomada",
    message: "Sessão retomada pelo usuário",
    context: logCtx(cmd.session_id),
    data: { trigger: "user_action" },
    action: "Retomar ciclo operacional",
  });
}

/**
 * Finalize a session: emit admin events (session_summary + session_stopped),
 * remove from activeSessions, and clean up resources.
 *
 * IDEMPOTENT: uses activeSessions.delete() as a compare-and-swap guard.
 * If the session is not in activeSessions, it was already finalized — returns false.
 *
 * Called from:
 *   1. handleStop (manual stop via command)
 *   2. engine.stopSession (protection-triggered stop: stop_loss, stop_gain, stop_blindado)
 */
export async function finalizeSession(
  sessionId: string,
  userId: string,
  trigger: string,
): Promise<boolean> {
  const runtime = activeSessions.get(sessionId);

  // ── Shutdown guard ──────────────────────────────────────────
  if (shutdownInProgress) {
    logger.warn(CTX, `finalizeSession blocked — shutdown in progress, preserving session for recovery`, {
      sessionId,
      trigger,
    });
    return false;
  }

  // ── Idempotency guard ──────────────────────────────────────
  if (!runtime) {
    logger.warn(CTX, `finalizeSession skipped — session not in memory (already finalized)`, {
      sessionId,
    });
    return false;
  }

  // Remove FIRST to prevent concurrent re-entry
  activeSessions.delete(sessionId);

  // Mark as paused to prevent engine.stop() from emitting duplicate session_end
  runtime.status = "paused";

  // Capture balance BEFORE engine.stop() disconnects derivClient
  const balanceFinal = runtime.derivClient?.accountBalance ?? null;

  // Run engine cleanup (aborts settlement, disconnects deriv, clears tick buffer)
  // engine.stop() checks status !== "running" and skips session_end emission
  if (runtime.engine) {
    await runtime.engine.stop(runtime);
  }

  // Safety cleanup of resources (in case engine.stop didn't cover all)
  if (runtime.pausaTimer) {
    clearTimeout(runtime.pausaTimer);
    runtime.pausaTimer = null;
  }
  if (runtime.heartbeatTimer) {
    clearInterval(runtime.heartbeatTimer);
    runtime.heartbeatTimer = null;
  }

  logger.info(CTX, `Session finalized`, { sessionId, trigger });

  // LOG 20 — Resumo de Sessão
  const rt = runtime;
  const totalTrades = rt.totalTrades ?? 0;
  const totalWins = rt.totalWins ?? 0;
  const totalLosses = rt.totalLosses ?? 0;
  const winrate = totalTrades > 0 ? (totalWins / totalTrades) * 100 : 0;
  const lucroFinal = rt.lucroAtual ?? 0;

  // Fetch started_at from DB for accurate duration calculation
  let durationStr = "N/A";
  let saldoInicialDb: number | null = null;
  try {
    const { data: sessionData } = await getSupabase()
      .from("trading_sessions")
      .select("started_at, saldo_inicial")
      .eq("id", sessionId)
      .single();

    if (sessionData?.started_at) {
      const startedAtMs = new Date(sessionData.started_at).getTime();
      const durationMs = Date.now() - startedAtMs;
      const hours = Math.floor(durationMs / 3600000);
      const mins = Math.floor((durationMs % 3600000) / 60000);
      const secs = Math.floor((durationMs % 60000) / 1000);
      durationStr = hours > 0 ? `${hours}h ${mins}m ${secs}s` : `${mins}m ${secs}s`;
    }
    saldoInicialDb = sessionData?.saldo_inicial ?? null;
  } catch {
    logger.warn(CTX, "Could not fetch started_at for summary", { sessionId });
  }

  const maxDrawdown = rt.lucroMinimo != null ? Math.abs(Math.min(rt.lucroMinimo, 0)) : (lucroFinal < 0 ? Math.abs(lucroFinal) : 0);

  const l20 = Z.log20({
    sessionDuration: durationStr,
    opsTotal: totalTrades,
    winsTotal: totalWins,
    lossesTotal: totalLosses,
    winratePct: Math.round(winrate * 100) / 100,
    profitFinal: lucroFinal,
    maxDrawdown,
    maxLossStreak: rt.maxConsecutiveLosses ?? 0,
    recoveryActivations: rt.recoveryActivations ?? 0,
    pauseCount: rt.pauseCount ?? 0,
  });

  emitEngineLog({
    userId,
    sessionId,
    eventType: "session_summary",
    title: l20.title,
    message: l20.message,
    profit: lucroFinal,
    context: logCtx(sessionId),
    data: {
      ...l20.data,
      saldo_inicial: saldoInicialDb,
      saldo_final: balanceFinal,
    },
    action: l20.action,
  });

  emitEngineLog({
    userId,
    sessionId,
    eventType: "session_stopped",
    title: "Sessão encerrada",
    message: `Sessão encerrada — trigger: ${trigger}`,
    context: logCtx(sessionId),
    data: { trigger, profit: lucroFinal, total_trades: totalTrades },
    action: "Sessão finalizada",
  });

  // Now safe to null derivClient
  runtime.derivClient = null;

  clearThrottle(sessionId);
  return true;
}

/**
 * Stop a session and clean up.
 */
async function handleStop(cmd: EngineCommand): Promise<void> {
  if (!cmd.session_id) throw new Error("session_id is required to stop");

  const runtime = activeSessions.get(cmd.session_id);

  if (!runtime) {
    logger.warn(CTX, `Stop command ignored — session not in memory (already stopped)`, {
      sessionId: cmd.session_id,
    });
    return;
  }

  // Emit session_end for manual stop (engine emits it for protection stops)
  // status is still "running" here, so this is the right place.
  const { buildSessionEndPayload } = await import("../execution/strategyEngine/sessionLifecycle");
  const eventIndex = runtime.eventIndex++;
  const payload = buildSessionEndPayload(runtime, "Manual stop by command", eventIndex);
  emitEngineLog(payload);

  // Persist stopped status to DB
  await getSupabase()
    .from("trading_sessions")
    .update({
      status: "stopped",
      ended_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq("id", cmd.session_id);

  // Emit admin events + cleanup (idempotent — also handles engine cleanup)
  await finalizeSession(cmd.session_id, cmd.user_id, "manual");
}

/**
 * Recovery: reload all running sessions after worker restart.
 */
export async function recoverSessions(): Promise<void> {
  const supabase = getSupabase();

  const { data: runningSessions, error } = await supabase
    .from("trading_sessions")
    .select("*")
    .in("status", ["running", "paused"]);

  if (error || !runningSessions) {
    logger.error(CTX, "Failed to query running sessions for recovery", {
      errorMessage: error?.message,
      errorCode: error?.code,
      errorDetails: error?.details,
      errorHint: error?.hint,
    });
    return;
  }

  logger.info(CTX, `Recovery: found ${runningSessions.length} sessions to restore`);

  for (const session of runningSessions) {
    try {
      const sessionType: SessionType = (session as Record<string, unknown>).session_type as SessionType || "strategy";

      if (!hasEngine(sessionType)) {
        logger.warn(CTX, `Skipping recovery: no engine for type ${sessionType}`, { sessionId: session.id });
        continue;
      }

      // Load strategy
      const { data: strategy } = await supabase
        .from("strategies")
        .select("*")
        .eq("id", session.strategy_id)
        .single();

      // Load Deriv token
      const { data: derivAccount } = await supabase
        .from("deriv_accounts")
        .select("token")
        .eq("user_id", session.user_id)
        .eq("is_active", true)
        .single();

      const engine = createEngine(sessionType);

      const runtime = buildRuntime(
        session.id,
        session.user_id,
        sessionType,
        session.strategy_id,
        session.status as "running" | "paused",
        engine,
        strategy as Record<string, unknown> | null,
        derivAccount?.token || null,
      );

      // Hydrate runtime with persisted state
      const s = session as Record<string, unknown>;
      runtime.lucroAtual = (s.lucro_atual as number | null) ?? 0;
      runtime.lucroMaximo = (s.lucro_maximo as number | null) ?? 0;
      runtime.totalTrades = (s.total_trades as number | null) ?? 0;
      runtime.totalWins = (s.total_wins as number | null) ?? 0;
      runtime.totalLosses = (s.total_losses as number | null) ?? 0;
      runtime.consecutiveLosses = (s.losses_recuperacao as number | null) ?? 0;
      runtime.emRecuperacao = (s.em_recuperacao as boolean | null) ?? false;
      runtime.valorRecuperar = (s.valor_recuperar as number | null) ?? 0;
      runtime.parcelaAtual = (s.parcela_atual as number | null) ?? 0;

      const persistedMode = (s.modo_atual as string | null) ?? null;
      if (persistedMode) {
        runtime.currentTradingMode = persistedMode;
      }

      runtime.consecutiveWins = (s.consecutive_wins as number | null) ?? 0;
      runtime.recoveryNormalLosses = (s.recovery_normal_losses as number | null) ?? 0;
      runtime.lastOutcome = (s.last_outcome as "win" | "loss" | null) ?? null;
      const persistedLastTradeAt = s.last_trade_at as string | null;
      runtime.lastTradeAt = persistedLastTradeAt ? new Date(persistedLastTradeAt).getTime() : null;

      // ── P0 FIX: Restore saldoInicial from DB (NEVER overwrite with current balance) ──
      const dbSaldoInicial = (s.saldo_inicial as number | null) ?? 0;
      if (dbSaldoInicial > 0) {
        runtime.saldoInicial = dbSaldoInicial;
      }
      // Mark as recovered so captureInitialBalance() skips overwriting
      runtime.__recoveredFromDb = true;

      // ── P0 FIX: Restore recovery state fields ──
      runtime.nextRecoveryStake = (s.next_recovery_stake as number | null) ?? 0;
      runtime.exposureAtual = (s.exposure_atual as number | null) ?? 0;
      runtime.emRecuperacaoParcelada = (s.em_recuperacao_parcelada as boolean | null) ?? false;
      runtime.prejuizoAcumuladoCiclo = (s.prejuizo_acumulado_ciclo as number | null) ?? 0;
      runtime.parcelasExecutadas = (s.parcelas_executadas as number | null) ?? 0;
      runtime.consecutiveLossesRecovery = (s.consecutive_losses_recovery as number | null) ?? 0;

      // ── Soros / payout estimation hydration ──
      runtime.lastTradeStake = (s.last_trade_stake as number | null) ?? null;
      runtime.lastTradePayout = (s.last_trade_payout as number | null) ?? null;

      const pendingContractId = (s.current_contract_id as string | null) ?? null;
      if (pendingContractId) {
        runtime.currentContractId = pendingContractId;
        runtime.tradeLock = true;
        logger.warn(CTX, `Orphan contract detected — tradeLock set`, {
          sessionId: session.id,
          contractId: pendingContractId,
        });
      }

      logger.info(CTX, `Runtime hydrated from DB`, {
        sessionId: session.id,
        saldoInicial: runtime.saldoInicial,
        lucroAtual: runtime.lucroAtual,
        emRecuperacao: runtime.emRecuperacao,
        valorRecuperar: runtime.valorRecuperar,
        nextRecoveryStake: runtime.nextRecoveryStake,
        exposureAtual: runtime.exposureAtual,
        parcelasExecutadas: runtime.parcelasExecutadas,
        prejuizoAcumuladoCiclo: runtime.prejuizoAcumuladoCiclo,
        consecutiveLossesRecovery: runtime.consecutiveLossesRecovery,
        parcelaAtual: runtime.parcelaAtual,
        emRecuperacaoParcelada: runtime.emRecuperacaoParcelada,
        recoveredFromDb: runtime.__recoveredFromDb,
        lastTradeStake: runtime.lastTradeStake,
        lastTradePayout: runtime.lastTradePayout,
      });

      activeSessions.set(session.id, runtime);

      await supabase
        .from("trading_sessions")
        .update({ worker_id: config.worker.id, updated_at: new Date().toISOString() })
        .eq("id", session.id);

      await engine.initialize(runtime);

      // ── P0 FIX: Handle paused sessions with timer rearm ──
      if (session.status === "paused") {
        runtime.status = "paused";

        // Check if this was a technical pause that needs timer rearm
        const strategyRecord = strategy as Record<string, unknown> | null;
        const pausaTecnica = (strategyRecord?.pausa_tecnica as boolean) ?? false;
        // pausa_duracao is stored in MINUTES (frontend contract)
        const pausaDuracaoMinutos = (strategyRecord?.pausa_duracao as number | null) ?? null;
        const pausedAt = s.paused_at as string | null;

        if (pausaTecnica && pausaDuracaoMinutos && pausaDuracaoMinutos > 0) {
          const totalDurationSeconds = pausaDuracaoMinutos * 60;
          let remainingSeconds = totalDurationSeconds; // fallback: full duration

          if (pausedAt) {
            const pausedAtMs = new Date(pausedAt).getTime();
            const elapsedMs = Date.now() - pausedAtMs;
            const remainingMs = (totalDurationSeconds * 1000) - elapsedMs;
            remainingSeconds = Math.max(Math.ceil(remainingMs / 1000), 1);
          }

          if (remainingSeconds > 0) {
            logger.info(CTX, `Rearming pause timer`, {
              sessionId: session.id,
              remainingSeconds,
              pausaDuracaoMinutos,
              totalDurationSeconds,
            });
            // Use engine.pauseSession via a timer to auto-resume
            runtime.pausaTimer = setTimeout(async () => {
              runtime.pausaTimer = null;
              runtime.consecutiveLosses = 0;
              runtime.status = "running";

              try {
                await getSupabase()
                  .from("trading_sessions")
                  .update({
                    status: "running",
                    updated_at: new Date().toISOString(),
                    paused_at: null,
                  })
                  .eq("id", session.id);
              } catch (resumeErr: unknown) {
                const msg = resumeErr instanceof Error ? resumeErr.message : String(resumeErr);
                logger.error(CTX, "Failed to persist resume after recovered pause", {
                  sessionId: session.id,
                  error: msg,
                });
              }

              logger.info(CTX, `Recovered pause ended — session resumed`, {
                sessionId: session.id,
              });
            }, remainingSeconds * 1000);
          } else {
            // Timer already expired — auto-resume immediately
            runtime.consecutiveLosses = 0;
            runtime.status = "running";
            await supabase
              .from("trading_sessions")
              .update({ status: "running", paused_at: null, updated_at: new Date().toISOString() })
              .eq("id", session.id);
            logger.info(CTX, `Recovered pause already expired — resumed immediately`, {
              sessionId: session.id,
            });
          }
        } else {
          // User-initiated pause (not technical) — stay paused, engine.pause() already called via initialize
          if (engine.pause) {
            await engine.pause(runtime);
          }
        }
      }

      logger.info(CTX, `Session recovered`, { sessionId: session.id, sessionType });
    } catch (err) {
      logger.error(CTX, `Failed to recover session`, {
        sessionId: session.id,
        error: (err as Error).message,
      });
    }
  }
}
