/**
 * in08 — Bandas de Bollinger
 *
 * Calculates Bollinger Bands: SMA ± (desvio × stdDev).
 * PASS when the current price is outside the bands (touch/breakout).
 *
 * suggestedDirection:
 *   - CALL if price <= lower band (oversold, expect bounce up)
 *   - PUT if price >= upper band (overbought, expect bounce down)
 *
 * Config fields: periodo, desvio, decisaoCompra
 * Required ticks: 20
 */
import { registerFilter } from "../filterEngine";
import type { FilterResult } from "../types";
import type { TickPipelineContext } from "../../execution/strategyEngine/tickProcessor";
import { SMA, stdDev } from "../utils";

registerFilter("in08", (ctx: TickPipelineContext, config: Record<string, unknown>): FilterResult => {
  const period = Number(config.periodo) || 20;
  const multiplier = Number(config.desvio) || 2;
  const prices = ctx.prices;

  if (prices.length < period) {
    return { filterId: "in08", passed: false, reason: `in08: insufficient data (${prices.length} < ${period})`, bypassed: false };
  }

  const sma = SMA(prices, period);
  const sd = stdDev(prices, period);
  const upper = sma + multiplier * sd;
  const lower = sma - multiplier * sd;
  const current = prices[prices.length - 1];

  const aboveUpper = current >= upper;
  const belowLower = current <= lower;
  const passed = aboveUpper || belowLower;

  const reason = passed
    ? `in08: price ${current.toFixed(5)} ${aboveUpper ? ">= upper" : "<= lower"} band (${lower.toFixed(5)} / ${upper.toFixed(5)}) — PASS`
    : `in08: price ${current.toFixed(5)} inside bands (${lower.toFixed(5)} / ${upper.toFixed(5)}) — FAIL`;

  return {
    filterId: "in08",
    passed,
    reason,
    bypassed: false,
    suggestedDirection: passed ? (belowLower ? "CALL" : "PUT") : undefined,
  };
});
