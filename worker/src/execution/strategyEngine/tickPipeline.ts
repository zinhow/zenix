/**
 * tickPipeline.ts
 *
 * Extracted from StrategyEngine for testability.
 * Contains the tick processing guards and early-exit logic.
 */

import { SessionRuntime } from "../../sessions/sessionTypes";
import { Tick } from "../../infra/circularBuffer";
import { evaluateDelay, DelayInput } from "./delayManager";
import { hasEnoughTicks } from "./tickProcessor";

// ─── Guard Results ──────────────────────────────────────────

export type TickGuardResult =
  | { action: "process" }
  | { action: "skip"; reason: "paused" | "trade_lock" | "delay" | "insufficient_ticks"; detail?: string; remainingMs?: number };

/**
 * Evaluate all tick guards before filter/decision pipeline.
 * Returns whether the tick should be processed or skipped, and why.
 *
 * Guard order:
 *  1. Session paused
 *  2. Trade lock active
 *  3. Delay between trades
 *  4. Insufficient ticks in buffer
 */
export function evaluateTickGuards(
  runtime: SessionRuntime,
  requiredTicks: number,
): TickGuardResult {
  // 1. Paused
  if (runtime.status === "paused") {
    return { action: "skip", reason: "paused" };
  }

  // 2. Trade lock
  if (runtime.tradeLock) {
    return { action: "skip", reason: "trade_lock" };
  }

  // 3. Delay
  const strategyConfig = runtime.strategyConfig || {};
  const delayInput: DelayInput = {
    lastTradeAt: runtime.lastTradeAt,
    lastOutcome: runtime.lastOutcome,
    now: Date.now(),
    delaySegundos: (strategyConfig.delay_segundos as number | null) ?? null,
    delayAposWin: ((strategyConfig.delay_win as number | null) ?? 0) > 0,
    delayAposLoss: ((strategyConfig.delay_loss as boolean | null) ?? false),
  };
  const delayVerdict = evaluateDelay(delayInput);
  if (!delayVerdict.canOperate) {
    return { action: "skip", reason: "delay", detail: delayVerdict.reason, remainingMs: delayVerdict.remainingMs };
  }

  // 4. Insufficient ticks
  if (!hasEnoughTicks(runtime.tickBuffer.size, requiredTicks)) {
    return { action: "skip", reason: "insufficient_ticks" };
  }

  return { action: "process" };
}

/**
 * Reentrance guard wrapper. Returns true if the tick should be processed.
 * Sets isProcessingTick = true. Caller MUST call releaseTickGuard in finally.
 */
export function acquireTickGuard(runtime: SessionRuntime): boolean {
  if (runtime.isProcessingTick) return false;
  runtime.isProcessingTick = true;
  return true;
}

/**
 * Release the reentrance guard. MUST be called in finally block.
 */
export function releaseTickGuard(runtime: SessionRuntime): void {
  runtime.isProcessingTick = false;
}
