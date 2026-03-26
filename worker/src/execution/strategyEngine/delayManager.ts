/**
 * delayManager — Pure function to decide if the engine can trade now or must wait.
 * No side-effects, no runtime mutation, no timers.
 */

// ─── Types ─────────────────────────────────────────────────

export interface DelayInput {
  lastTradeAt: number | null;
  lastOutcome: "win" | "loss" | null;
  now: number;
  delaySegundos: number | null;
  delayAposWin: boolean;
  delayAposLoss: boolean;
}

export interface DelayVerdict {
  canOperate: boolean;
  remainingMs: number;
  reason: string;
}

// ─── Core ──────────────────────────────────────────────────

/**
 * Evaluate whether the engine should wait before the next trade.
 *
 * Rules (in order):
 * 1. No delay configured (null or ≤ 0) → can operate
 * 2. No previous trade (lastTradeAt null) → can operate
 * 3. Last outcome was win but delayAposWin is false → can operate
 * 4. Last outcome was loss but delayAposLoss is false → can operate
 * 5. Enough time elapsed → can operate
 * 6. Otherwise → block with remainingMs
 */
export function evaluateDelay(input: DelayInput): DelayVerdict {
  const { lastTradeAt, lastOutcome, now, delaySegundos, delayAposWin, delayAposLoss } = input;

  // No delay configured
  if (delaySegundos == null || delaySegundos <= 0) {
    return { canOperate: true, remainingMs: 0, reason: "No delay configured" };
  }

  // No previous trade
  if (lastTradeAt == null) {
    return { canOperate: true, remainingMs: 0, reason: "No previous trade" };
  }

  // Check if delay applies to this outcome
  if (lastOutcome === "win" && !delayAposWin) {
    return { canOperate: true, remainingMs: 0, reason: "Delay not applied after win" };
  }
  if (lastOutcome === "loss" && !delayAposLoss) {
    return { canOperate: true, remainingMs: 0, reason: "Delay not applied after loss" };
  }

  // Time check
  const delayMs = delaySegundos * 1000;
  const elapsed = now - lastTradeAt;
  const remaining = delayMs - elapsed;

  if (remaining <= 0) {
    return { canOperate: true, remainingMs: 0, reason: "Delay elapsed" };
  }

  return {
    canOperate: false,
    remainingMs: remaining,
    reason: `Waiting ${Math.ceil(remaining / 1000)}s (delay after ${lastOutcome ?? "trade"})`,
  };
}
