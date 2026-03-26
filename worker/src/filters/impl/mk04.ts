/**
 * mk04 — Micro Tendência
 *
 * Detects short-term micro-trend by comparing the average price of
 * the recent half of the window against the previous half.
 * Only passes if the trend persists for at least sequenciaMin
 * consecutive ticks in the same direction at the tail.
 *
 * Config fields: janelaAnalise, sequenciaMin, decisaoCompra
 * Required ticks: 3
 */
import { registerFilter } from "../filterEngine";
import type { FilterResult } from "../types";
import type { TickPipelineContext } from "../../execution/strategyEngine/tickProcessor";

function avg(arr: number[]): number {
  if (arr.length === 0) return 0;
  return arr.reduce((sum, v) => sum + v, 0) / arr.length;
}

registerFilter("mk04", (ctx: TickPipelineContext, config: Record<string, unknown>): FilterResult => {
  const window = Math.min(Number(config.janelaAnalise) || 10, ctx.prices.length);
  const seqMin = Number(config.sequenciaMin) || 3;

  const prices = ctx.prices.slice(-window);

  if (prices.length < 4) {
    return {
      filterId: "mk04",
      passed: false,
      reason: `mk04: insufficient data (need 4, have ${prices.length})`,
      bypassed: false,
    };
  }

  // Split window into two halves
  const half = Math.floor(prices.length / 2);
  const previous = prices.slice(0, half);
  const recent = prices.slice(half);

  const previousAvg = avg(previous);
  const recentAvg = avg(recent);
  const diff = recentAvg - previousAvg;

  // Determine trend direction from averages
  const trendDirection = diff > 0 ? "bullish" : diff < 0 ? "bearish" : "flat";

  if (trendDirection === "flat") {
    return {
      filterId: "mk04",
      passed: false,
      reason: "mk04: no directional trend (flat) — FAIL",
      bypassed: false,
    };
  }

  // Validate: count consecutive ticks at the tail moving in the trend direction
  let consecutiveCount = 0;
  for (let i = prices.length - 1; i > 0; i--) {
    const move = prices[i] - prices[i - 1];
    if (trendDirection === "bullish" && move > 0) {
      consecutiveCount++;
    } else if (trendDirection === "bearish" && move < 0) {
      consecutiveCount++;
    } else {
      break;
    }
  }

  const passed = consecutiveCount >= seqMin;
  const pctChange = previousAvg !== 0 ? Math.abs(diff / previousAvg) * 100 : 0;

  const reason = passed
    ? `mk04: ${trendDirection} micro-trend (${consecutiveCount} consecutive ticks, avg shift ${diff > 0 ? "+" : ""}${diff.toFixed(6)}, ${pctChange.toFixed(4)}%) — PASS`
    : `mk04: ${trendDirection} avg shift but only ${consecutiveCount} consecutive ticks (need ${seqMin}) — FAIL`;

  return {
    filterId: "mk04",
    passed,
    reason,
    bypassed: false,
    suggestedDirection: passed ? (diff > 0 ? "CALL" : "PUT") : undefined,
  };
});
