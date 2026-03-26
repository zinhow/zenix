/**
 * in02 — Preço vs Média Móvel
 *
 * Compares the current price against the SMA of the given period.
 * PASS when the price is above the SMA (bullish) or below (bearish).
 * Always passes when there's enough data — the value is in the direction signal.
 *
 * Design decision: The front says "compara o preço atual com a média móvel"
 * and "quando o preço cruza ou se afasta da média". Since there's no operator
 * or threshold field, we implement as: PASS always (informational gate),
 * suggestedDirection = CALL if price > SMA, PUT if price < SMA.
 * FAIL only if price == SMA exactly (very rare).
 *
 * Config fields: periodo, decisaoCompra
 * Required ticks: 10
 */
import { registerFilter } from "../filterEngine";
import type { FilterResult } from "../types";
import type { TickPipelineContext } from "../../execution/strategyEngine/tickProcessor";
import { SMA } from "../utils";

registerFilter("in02", (ctx: TickPipelineContext, config: Record<string, unknown>): FilterResult => {
  const period = Number(config.periodo) || 14;
  const prices = ctx.prices;

  if (prices.length < period) {
    return { filterId: "in02", passed: false, reason: `in02: insufficient data (${prices.length} < ${period})`, bypassed: false };
  }

  const currentPrice = prices[prices.length - 1];
  const sma = SMA(prices, period);
  const diff = currentPrice - sma;

  // PASS when price is not exactly equal to SMA
  const passed = diff !== 0;
  const direction = diff > 0 ? "CALL" : "PUT";

  const reason = passed
    ? `in02: price ${currentPrice.toFixed(5)} ${diff > 0 ? "above" : "below"} SMA(${period})=${sma.toFixed(5)} (diff ${diff.toFixed(5)}) — PASS`
    : `in02: price ${currentPrice.toFixed(5)} equals SMA(${period})=${sma.toFixed(5)} — FAIL`;

  return {
    filterId: "in02",
    passed,
    reason,
    bypassed: false,
    suggestedDirection: passed ? direction : undefined,
  };
});
