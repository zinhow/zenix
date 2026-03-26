/**
 * mk05 — Reversão Curta
 *
 * Detects a short-term reversal: the price was trending in one direction
 * and then reversed beyond a threshold.
 *
 * Method:
 * 1. Determine recent trend by comparing price at -3 vs -1 (before last tick)
 * 2. Last tick must move against that trend
 * 3. The reversal magnitude must exceed `limiar` (absolute price units)
 *
 * suggestedDirection:
 *   - CALL if reversal is upward (was falling, now rising)
 *   - PUT if reversal is downward (was rising, now falling)
 *
 * Config fields: janelaAnalise, limiar, decisaoCompra
 * Required ticks: 5
 */
import { registerFilter } from "../filterEngine";
import type { FilterResult } from "../types";
import type { TickPipelineContext } from "../../execution/strategyEngine/tickProcessor";

registerFilter("mk05", (ctx: TickPipelineContext, config: Record<string, unknown>): FilterResult => {
  const window = Math.min(Number(config.janelaAnalise) || 10, ctx.prices.length);
  const threshold = Number(config.limiar ?? 0);
  const prices = ctx.prices.slice(-window);

  if (prices.length < 4) {
    return { filterId: "mk05", passed: false, reason: `mk05: insufficient data (${prices.length} < 4)`, bypassed: false };
  }

  // Trend before last tick: average direction of the 3 ticks before the last
  const beforeLast = prices.slice(-4, -1); // 3 ticks before the most recent
  const trendMove = beforeLast[beforeLast.length - 1] - beforeLast[0];
  const lastMove = prices[prices.length - 1] - prices[prices.length - 2];

  // Reversal = trend and last move are in opposite directions
  const isReversal = (trendMove > 0 && lastMove < 0) || (trendMove < 0 && lastMove > 0);

  if (!isReversal) {
    return {
      filterId: "mk05",
      passed: false,
      reason: `mk05: no reversal — trend ${trendMove > 0 ? "up" : "down"}, last move ${lastMove > 0 ? "up" : "down"} — FAIL`,
      bypassed: false,
    };
  }

  const reversalMagnitude = Math.abs(lastMove);
  const passed = reversalMagnitude >= threshold;

  const direction = lastMove > 0 ? "up" : "down";
  const reason = passed
    ? `mk05: reversal ${direction} magnitude ${reversalMagnitude.toFixed(6)} >= ${threshold} — PASS`
    : `mk05: reversal ${direction} magnitude ${reversalMagnitude.toFixed(6)} < ${threshold} — FAIL`;

  return {
    filterId: "mk05",
    passed,
    reason,
    bypassed: false,
    suggestedDirection: passed ? (lastMove > 0 ? "CALL" : "PUT") : undefined,
  };
});
