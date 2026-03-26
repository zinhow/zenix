/**
 * engineLogger.ts
 *
 * Fire-and-forget helper to persist structured engine logs to the engine_logs table.
 * Never throws — failures are logged locally via the standard logger.
 *
 * ── Audit Schema v2 ──
 * Each persisted row MUST use:
 * - official event_type
 * - severity ∈ info | warning | error
 * - metadata.context
 * - metadata.data
 * - metadata.action
 *
 * This file is the final persistence barrier. Even if a caller sends a legacy
 * event/severity or omits parts of the envelope, emitEngineLog normalizes the
 * payload before inserting into engine_logs.
 */

import { getSupabase } from "./supabaseClient";
import { logger } from "./logger";
import { generateIdempotencyKey } from "../lib/idempotencyKey";

const CTX = "EngineLogger";
const DEFAULT_ACTION = "Registrar evento padronizado para auditoria";

// ─── Types ─────────────────────────────────────────────────

export type EngineEventType =
  // ── Tick telemetry ──
  | "tick_received"
  // ── LOG 00 — Snapshot ──
  | "state_snapshot"
  // ── LOG 01 / 20 / Lifecycle ──
  | "session_started"
  | "session_paused"
  | "session_resumed"
  | "session_stopped"
  | "session_summary"
  // ── LOG 02 / 03 — Data collection / analysis ──
  | "data_collection"
  | "analysis_started"
  // ── LOG 04 — Delay / Filters ──
  | "delay_active"
   | "filters_blocked"
   | "filters_passed"
   | "paused_tick_skipped"
   | "trade_lock_tick_skipped"
  // ── LOG 05 — Signal / Stake / Order ──
  | "signal_generated"         // LOG 05
  | "pre_order_validation"     // LOG 05A
  | "stake_resolved"           // LOG 05 (base/recovery stake)
  | "stake_adjusted"           // LOG 05B/05C (generic)
  | "stake_adjusted_meta"      // LOG 05B
  | "stake_adjusted_stop"      // LOG 05C
  | "stake_blocked"            // LOG 05D (blocked)
  | "balance_insufficient"     // LOG 05D
  | "order_sent"               // LOG 05E
  | "order_confirmed"          // LOG 05F
  | "execution_error"          // LOG 05G
  | "trade_lock_on"            // LOG 05H
  | "trade_lock_off"           // LOG 05I
  | "contract_bought"          // LOG 05 (buy confirmed)
  // ── LOG 06 — Trade Result ──
  | "trade_result"             // LOG 06 — unified WIN/LOSS
  | "counter_update"           // LOG 06A
  // ── Virtual Trade Result (visual-only, no financial impact) ──
  | "virtual_trade_result"
  // ── LOG 07 / 08 — Soros ──
  | "soros_applied"            // LOG 07
  | "soros_cycle_complete"     // Soros cycle reached max level
  | "soros_reset"              // LOG 08
  // ── LOG 09 — Mode Transition ──
  | "mode_transition"          // LOG 09
  // ── LOG 10 / 11 / 13 / 14 — Recovery ──
  | "contract_switch"          // LOG 10
  | "recovery_entered"         // LOG 11 (first entry)
  | "recovery_continued"       // LOG 11 (escalation)
  | "recovery_end_condition"   // LOG 11A
  | "recovery_exited"          // LOG 13
  | "post_recovery_reset"      // LOG 13A
  | "martingale_limit"         // LOG 14
  // ── LOG 12 — Pausa ──
  | "pausa_tecnica_triggered"  // LOG 12
  | "pause_return"             // LOG 12A
  // ── LOG 15-19 — Protection ──
  | "blindado_status"          // LOG 15
  | "blindado_activated"       // LOG 16
  | "stop_blindado_triggered"  // LOG 17
  | "stop_loss_triggered"      // LOG 18
  | "stop_gain_triggered"      // LOG 19
  // ── Reconciliation ──
  | "orphan_reconciliation_started"
  | "orphan_reconciled"
  | "orphan_reconciliation_failed"
  | "orphan_reattach"
  | "orphan_settled"
  // ── LOG 29 / 29A — Errors ──
  | "fatal_deriv_error"
  | "critical_execution_error"
  // ── LOG 30 / 31 — System ──
  | "forced_shutdown"          // LOG 30
  | "heartbeat"                // LOG 31
  // ── Risk Engine ──
  | "risk_warning"             // allow_with_warning
  | "risk_block"               // block_trade (structural)
  | "risk_pause"               // pause_session
  | "risk_stop"                // stop_session
  // ── Blindagem ──
  | "config_blindagem"         // Runtime config sanitization
  // ── Installment Recovery ──
  | "installment_recovery_entered"
  | "installment_recovery_continued"
  // ── Unified session end ──
  | "session_end";

export type LogSeverity = "info" | "warning" | "error";

export interface LogContext {
  session_id: string | null;
  timestamp: string;
  phase: "entrada" | "recuperacao" | null;
  mode: string | null;
  contract: string | null;
}

export interface EngineLogPayload {
  userId: string;
  sessionId: string | null;
  eventType: EngineEventType;
  severity?: LogSeverity;
  /** Short label for UI display */
  title: string;
  /** Human-readable multi-line message */
  message?: string;

  // ── Structured audit fields ──
  context?: Partial<LogContext>;
  data?: Record<string, unknown>;
  action?: string;

  // ── Convenience fields (written to dedicated DB columns) ──
  phase?: "entrada" | "recuperacao" | null;
  symbol?: string | null;
  contractId?: string | null;
  stake?: number | null;
  payout?: number | null;
  profit?: number | null;

  /** Monotonic event index from runtime for deterministic ordering */
  eventIndex?: number;

  /** Legacy ad-hoc metadata. It is folded into metadata.data on persistence. */
  metadata?: Record<string, unknown>;
}

const OFFICIAL_EVENT_TYPES = new Set<EngineEventType>([
  "tick_received",
  "state_snapshot",
  "session_started",
  "session_paused",
  "session_resumed",
  "session_stopped",
  "session_summary",
  "data_collection",
  "analysis_started",
  "delay_active",
  "filters_blocked",
  "filters_passed",
  "paused_tick_skipped",
  "trade_lock_tick_skipped",
  "signal_generated",
  "pre_order_validation",
  "stake_resolved",
  "stake_adjusted",
  "stake_adjusted_meta",
  "stake_adjusted_stop",
  "stake_blocked",
  "balance_insufficient",
  "order_sent",
  "order_confirmed",
  "execution_error",
  "trade_lock_on",
  "trade_lock_off",
  "contract_bought",
  "trade_result",
  "virtual_trade_result",
  "counter_update",
  "soros_applied",
  "soros_cycle_complete",
  "soros_reset",
  "mode_transition",
  "contract_switch",
  "recovery_entered",
  "recovery_continued",
  "recovery_end_condition",
  "recovery_exited",
  "post_recovery_reset",
  "martingale_limit",
  "pausa_tecnica_triggered",
  "pause_return",
  "blindado_status",
  "blindado_activated",
  "stop_blindado_triggered",
  "stop_loss_triggered",
  "stop_gain_triggered",
  "orphan_reconciliation_started",
  "orphan_reconciled",
  "orphan_reconciliation_failed",
  "orphan_reattach",
  "orphan_settled",
  "fatal_deriv_error",
  "critical_execution_error",
  "forced_shutdown",
  "heartbeat",
  "config_blindagem",
  "session_end",
]);

// ─── Throttle ──────────────────────────────────────────────

const THROTTLE_MS = 10_000;
const throttleMap = new Map<string, number>();

export function emitThrottledLog(payload: EngineLogPayload): void {
  const key = `${payload.sessionId}::${payload.eventType}`;
  const now = Date.now();
  const last = throttleMap.get(key) ?? 0;
  if (now - last < THROTTLE_MS) return;
  throttleMap.set(key, now);
  emitEngineLog(payload);
}

export function clearThrottle(sessionId: string): void {
  for (const key of throttleMap.keys()) {
    if (key.startsWith(`${sessionId}::`)) throttleMap.delete(key);
  }
}

// ─── Normalization helpers ────────────────────────────────

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function removeUndefined(input: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(input).filter(([, value]) => value !== undefined));
}

function normalizeSeverity(severity: string | undefined): LogSeverity {
  if (severity === "warning" || severity === "warn") return "warning";
  if (severity === "error") return "error";
  return "info";
}

function buildContext(payload: EngineLogPayload, timestamp: string): LogContext {
  return {
    session_id: payload.sessionId || null,
    timestamp,
    phase: payload.context?.phase ?? payload.phase ?? null,
    mode: payload.context?.mode ?? null,
    contract: payload.context?.contract ?? payload.contractId ?? null,
  };
}

function buildBaseData(payload: EngineLogPayload): Record<string, unknown> {
  return removeUndefined({
    phase: payload.phase ?? payload.context?.phase,
    symbol: payload.symbol ?? undefined,
    contract_id: payload.contractId ?? undefined,
    stake: payload.stake ?? undefined,
    payout: payload.payout ?? undefined,
    profit: payload.profit ?? undefined,
  });
}

function normalizeEventType(
  rawEventType: string,
  data: Record<string, unknown>,
): { eventType: EngineEventType; data: Record<string, unknown> } {
  if (rawEventType === "trade_win") {
    return {
      eventType: "trade_result",
      data: {
        ...data,
        outcome: "win",
        legacy_event_type: "trade_win",
      },
    };
  }

  if (rawEventType === "trade_loss") {
    return {
      eventType: "trade_result",
      data: {
        ...data,
        outcome: "loss",
        legacy_event_type: "trade_loss",
      },
    };
  }

  if (OFFICIAL_EVENT_TYPES.has(rawEventType as EngineEventType)) {
    return { eventType: rawEventType as EngineEventType, data };
  }

  return {
    eventType: "critical_execution_error",
    data: {
      ...data,
      invalid_event_type: rawEventType,
      logger_guard: "event_type_normalized_at_persistence_boundary",
    },
  };
}

function resolveAction(action: string | undefined, eventType: EngineEventType): string {
  const normalizedAction = action?.trim();
  if (normalizedAction) return normalizedAction;

  if (eventType === "critical_execution_error") {
    return "Auditar origem do emissor e corrigir event_type inválido";
  }

  return DEFAULT_ACTION;
}

// ─── Critical events that get retry on failure ────────────
const CRITICAL_EVENTS = new Set<EngineEventType>([
  "session_end",
  "trade_result",
  "order_sent",
  "fatal_deriv_error",
  "critical_execution_error",
  "forced_shutdown",
  "stop_loss_triggered",
  "stop_gain_triggered",
  "stop_blindado_triggered",
]);

const MAX_RETRIES = 3;
const RETRY_DELAY_MS = 500;

async function insertWithRetry(
  row: Record<string, unknown>,
  eventType: EngineEventType,
  sessionId: string | null,
  retries: number,
): Promise<void> {
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      const { error } = await getSupabase().from("engine_logs").insert(row);
      if (!error) return; // success
      logger.warn(CTX, `Log insert failed (attempt ${attempt}/${retries}): ${error.message}`, {
        eventType,
        sessionId,
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      logger.warn(CTX, `Log insert exception (attempt ${attempt}/${retries}): ${message}`, {
        eventType,
        sessionId,
      });
    }
    if (attempt < retries) {
      await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS * attempt));
    }
  }
  // All retries exhausted
  logger.error(CTX, `CRITICAL: Log permanently lost after ${retries} retries`, {
    eventType,
    sessionId,
  });
}

// ─── Emit Function ─────────────────────────────────────────

/**
 * Persist a structured log entry to engine_logs.
 * Critical events (session_end, trade_result, etc.) get up to 3 retries.
 * Non-critical events are fire-and-forget.
 *
 * Persisted metadata ALWAYS has the rigid envelope:
 * { context: {...}, data: {...}, action: "..." }
 */
export function emitEngineLog(payload: EngineLogPayload): void {
  const timestamp = new Date().toISOString();
  const severity = normalizeSeverity(payload.severity as string | undefined);
  const legacyData = isPlainRecord(payload.metadata) ? payload.metadata : {};
  const payloadData = isPlainRecord(payload.data) ? payload.data : {};
  const rawEventType = String(payload.eventType);

  const mergedData = removeUndefined({
    ...legacyData,
    ...buildBaseData(payload),
    ...payloadData,
    event_index: payload.eventIndex ?? undefined,
  });

  const normalized = normalizeEventType(rawEventType, mergedData);
  const context = buildContext(payload, timestamp);
  const action = resolveAction(payload.action, normalized.eventType);

  const row: Record<string, unknown> = {
    user_id: payload.userId,
    session_id: payload.sessionId || null,
    event_type: normalized.eventType,
    severity,
    title: payload.title,
    message: payload.message || "",
    phase: payload.phase ?? payload.context?.phase ?? null,
    symbol: payload.symbol || null,
    contract_id: payload.contractId || null,
    stake: payload.stake ?? null,
    payout: payload.payout ?? null,
    profit: payload.profit ?? null,
    event_index: payload.eventIndex ?? null,
    metadata: {
      context,
      data: normalized.data,
      action,
    },
  };

  const isCritical = CRITICAL_EVENTS.has(normalized.eventType);

  // ── Idempotency key for critical events ──
  // Deterministic UUID prevents duplicate inserts during retry.
  // On conflict (same id), Postgres rejects the duplicate → safe retry.
  // Non-critical events use Postgres default gen_random_uuid().
  if (isCritical && payload.sessionId && payload.eventIndex != null) {
    row.id = generateIdempotencyKey(payload.sessionId, normalized.eventType, payload.eventIndex);
  }

  void (async () => {
    if (isCritical) {
      await insertWithRetry(row, normalized.eventType, payload.sessionId, MAX_RETRIES);
    } else {
      try {
        const { error } = await getSupabase().from("engine_logs").insert(row);
        if (error) {
          logger.warn(CTX, `Failed to persist engine log: ${error.message}`, {
            rawEventType,
            normalizedEventType: normalized.eventType,
            sessionId: payload.sessionId,
          });
        }
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err);
        logger.warn(CTX, `Engine log insert exception: ${message}`, {
          rawEventType,
          normalizedEventType: normalized.eventType,
        });
      }
    }
  })();
}
