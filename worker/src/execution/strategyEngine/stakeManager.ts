/**
 * stakeManager — Pure function to resolve the stake for the next trade.
 * No side-effects, no runtime mutation, no DB access.
 */

import { logger } from "../../infra/logger";

const CTX = "StakeManager";

// ─── Types ─────────────────────────────────────────────────

export interface StakeInput {
  emRecuperacao: boolean;
  nextRecoveryStake: number;
  valorEntrada: number;
  perfilRisco: string;
  /** Soros level (0 = disabled). Max consecutive-win reinvestment steps. */
  sorosLevel: number;
  /** Current consecutive wins streak (resets on loss). */
  consecutiveWins: number;
  /** Stake used on the last settled trade (for Soros reinvestment). */
  lastTradeStake: number | null;
  /** Payout received on the last settled trade (for Soros reinvestment). */
  lastTradePayout: number | null;
}

export interface StakeVerdict {
  stake: number;
  source: "base" | "recovery" | "soros" | "fallback";
  reason: string;
  /** True when Soros reached max level — engine should reset consecutiveWins to start fresh cycle */
  sorosCycleComplete: boolean;
}

// ─── Core ──────────────────────────────────────────────────

/**
 * Resolve the stake to use for the next trade.
 *
 * Rules (in order):
 * 1. If in recovery and nextRecoveryStake is valid (> 0, finite) → use it
 * 2. If Soros is active (sorosLevel > 0, NOT in recovery):
 *    a. consecutiveWins 1..sorosLevel → reinvest: lastStake + netProfit
 *    b. consecutiveWins > sorosLevel → cycle complete, return base, flag reset
 * 3. Otherwise → use valorEntrada (base stake)
 * 4. If resulting stake is invalid (≤ 0, NaN, Infinity) → fallback to valorEntrada
 * 5. If valorEntrada itself is invalid → return 0 (engine must not trade)
 */
export function resolveStake(input: StakeInput): StakeVerdict {
  const { emRecuperacao, nextRecoveryStake, valorEntrada, sorosLevel, consecutiveWins } = input;

  // Sanitize base stake
  const safeBase = isValidStake(valorEntrada) ? valorEntrada : 0;

  // Recovery path — Soros is ignored during recovery
  if (emRecuperacao && isValidStake(nextRecoveryStake)) {
    return {
      stake: nextRecoveryStake,
      source: "recovery",
      reason: `Recovery stake: ${nextRecoveryStake}`,
      sorosCycleComplete: false,
    };
  }

  // Soros path — only when NOT in recovery, sorosLevel > 0, and we have wins
  if (!emRecuperacao && sorosLevel > 0 && consecutiveWins > 0 && safeBase > 0) {
    // Cycle complete: reached max level, return to base and signal reset
    if (consecutiveWins > sorosLevel) {
      return {
        stake: safeBase,
        source: "base",
        reason: `Soros ciclo completo (wins=${consecutiveWins} > level=${sorosLevel}). Retornando à base.`,
        sorosCycleComplete: true,
      };
    }

    // Active Soros: reinvest lastStake + netProfit
    const { lastTradeStake, lastTradePayout } = input;
    if (lastTradeStake != null && lastTradePayout != null && lastTradePayout > lastTradeStake) {
      const netProfit = lastTradePayout - lastTradeStake;
      const sorosStake = lastTradeStake + netProfit;
      if (isValidStake(sorosStake)) {
        return {
          stake: sorosStake,
          source: "soros",
          reason: `Soros nível ${consecutiveWins}/${sorosLevel}: ${lastTradeStake} + ${netProfit} = ${sorosStake}`,
          sorosCycleComplete: false,
        };
      }
    }
    // No valid payout data for Soros calculation — fall through to base
  }

  // Normal path
  if (safeBase > 0) {
    return {
      stake: safeBase,
      source: "base",
      reason: `Base stake: ${safeBase}`,
      sorosCycleComplete: false,
    };
  }

  // Fallback — no valid stake available
  return {
    stake: 0,
    source: "fallback",
    reason: "No valid stake available (base and recovery both invalid)",
    sorosCycleComplete: false,
  };
}

// ─── Helpers ───────────────────────────────────────────────

function isValidStake(value: number): boolean {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}
