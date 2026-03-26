/**
 * in06 — MACD (Moving Average Convergence Divergence)
 *
 * Standard MACD: EMA(12) - EMA(26), signal = EMA(9) of MACD line.
 * PASS when a crossover occurs: MACD line crosses signal line.
 *
 * Since the front only exposes `decisaoCompra` (no custom periods),
 * we use standard parameters: fast=12, slow=26, signal=9.
 *
 * suggestedDirection:
 *   - CALL when MACD crosses above signal (bullish)
 *   - PUT when MACD crosses below signal (bearish)
 *
 * Config fields: decisaoCompra
 * Required ticks: 26
 */
import { registerFilter } from "../filterEngine";
import type { FilterResult } from "../types";
import type { TickPipelineContext } from "../../execution/strategyEngine/tickProcessor";
import { EMA } from "../utils";

function computeMACDLine(prices: number[], fast: number, slow: number): number {
  return EMA(prices, fast) - EMA(prices, slow);
}

function computeSignalLine(prices: number[], fast: number, slow: number, signalPeriod: number): number {
  // Build MACD line series, then take EMA of that
  const macdSeries: number[] = [];
  // Need at least `slow` prices to start computing MACD
  for (let i = slow; i <= prices.length; i++) {
    const slice = prices.slice(0, i);
    macdSeries.push(EMA(slice, fast) - EMA(slice, slow));
  }
  if (macdSeries.length === 0) return 0;
  return EMA(macdSeries, signalPeriod);
}

registerFilter("in06", (ctx: TickPipelineContext, config: Record<string, unknown>): FilterResult => {
  const fast = 12;
  const slow = 26;
  const signalPeriod = 9;
  const prices = ctx.prices;

  // Need slow + signalPeriod prices for meaningful signal line
  const minRequired = slow + signalPeriod;
  if (prices.length < minRequired) {
    return { filterId: "in06", passed: false, reason: `in06: insufficient data (${prices.length} < ${minRequired})`, bypassed: false };
  }

  // Current MACD & signal
  const macdNow = computeMACDLine(prices, fast, slow);
  const signalNow = computeSignalLine(prices, fast, slow, signalPeriod);

  // Previous MACD & signal (exclude last price)
  const pricesPrev = prices.slice(0, -1);
  const macdPrev = computeMACDLine(pricesPrev, fast, slow);
  const signalPrev = computeSignalLine(pricesPrev, fast, slow, signalPeriod);

  const wasAbove = macdPrev > signalPrev;
  const isAbove = macdNow > signalNow;
  const crossed = wasAbove !== isAbove;

  const passed = crossed;
  const bullish = !wasAbove && isAbove;

  const reason = passed
    ? `in06: MACD ${bullish ? "bullish" : "bearish"} crossover — MACD=${macdNow.toFixed(5)}, signal=${signalNow.toFixed(5)} — PASS`
    : `in06: no crossover — MACD=${macdNow.toFixed(5)} ${isAbove ? ">" : "<="} signal=${signalNow.toFixed(5)} — FAIL`;

  return {
    filterId: "in06",
    passed,
    reason,
    bypassed: false,
    suggestedDirection: passed ? (bullish ? "CALL" : "PUT") : undefined,
  };
});
