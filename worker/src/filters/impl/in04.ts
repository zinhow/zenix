/**
 * in04 — Inclinação da Média Móvel
 *
 * Measures the slope of the SMA by comparing the current SMA value
 * with the SMA value one tick ago: slope = SMA_now - SMA_prev.
 *
 * PASS when compare(operator, slope, threshold) is true.
 *
 * suggestedDirection: CALL if slope > 0, PUT if slope < 0 (when passed).
 *
 * Config fields: periodo, operador, limiar, decisaoCompra
 * Required ticks: 14
 */
import { registerFilter } from "../filterEngine";
import type { FilterResult } from "../types";
import type { TickPipelineContext } from "../../execution/strategyEngine/tickProcessor";
import { SMA, compare } from "../utils";

registerFilter("in04", (ctx: TickPipelineContext, config: Record<string, unknown>): FilterResult => {
  const period = Number(config.periodo) || 14;
  const operator = String(config.operador || ">=");
  const threshold = Number(config.limiar ?? 0);
  const prices = ctx.prices;

  // Need at least period + 1 prices to compute SMA at two points
  if (prices.length < period + 1) {
    return { filterId: "in04", passed: false, reason: `in04: insufficient data (${prices.length} < ${period + 1})`, bypassed: false };
  }

  const smaNow = SMA(prices, period);
  // SMA one tick ago: use prices[0..length-2]
  const pricesPrev = prices.slice(0, -1);
  const smaPrev = SMA(pricesPrev, period);
  const slope = smaNow - smaPrev;

  const passed = compare(operator, slope, threshold);

  const reason = passed
    ? `in04: SMA(${period}) slope ${slope.toFixed(6)} (${operator} ${threshold}) — PASS`
    : `in04: SMA(${period}) slope ${slope.toFixed(6)} (not ${operator} ${threshold}) — FAIL`;

  return {
    filterId: "in04",
    passed,
    reason,
    bypassed: false,
    suggestedDirection: passed ? (slope > 0 ? "CALL" : "PUT") : undefined,
  };
});
