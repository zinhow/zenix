/**
 * in09 — Largura das Bandas de Bollinger (Bollinger Bandwidth)
 *
 * Measures the width of Bollinger Bands as a percentage of the SMA:
 *   bandwidth = (upper - lower) / SMA × 100
 *
 * PASS when compare(operator, bandwidth, threshold) is true.
 * Low bandwidth = squeeze (compression) → possible volatility explosion.
 *
 * No suggestedDirection — bandwidth doesn't imply a price direction.
 *
 * Config fields: periodo, operador, limiar, decisaoCompra
 * Required ticks: 20
 */
import { registerFilter } from "../filterEngine";
import type { FilterResult } from "../types";
import type { TickPipelineContext } from "../../execution/strategyEngine/tickProcessor";
import { SMA, stdDev, compare } from "../utils";

registerFilter("in09", (ctx: TickPipelineContext, config: Record<string, unknown>): FilterResult => {
  const period = Number(config.periodo) || 20;
  const operator = String(config.operador || "<=");
  const threshold = Number(config.limiar ?? 2);
  const prices = ctx.prices;

  if (prices.length < period) {
    return { filterId: "in09", passed: false, reason: `in09: insufficient data (${prices.length} < ${period})`, bypassed: false };
  }

  const sma = SMA(prices, period);
  const sd = stdDev(prices, period);
  const upper = sma + 2 * sd;
  const lower = sma - 2 * sd;

  // Avoid division by zero
  if (sma === 0) {
    return { filterId: "in09", passed: false, reason: "in09: SMA is zero — cannot compute bandwidth — FAIL", bypassed: false };
  }

  const bandwidth = ((upper - lower) / sma) * 100;
  const passed = compare(operator, bandwidth, threshold);

  const reason = passed
    ? `in09: bandwidth ${bandwidth.toFixed(4)}% (${operator} ${threshold}) — PASS`
    : `in09: bandwidth ${bandwidth.toFixed(4)}% (not ${operator} ${threshold}) — FAIL`;

  return { filterId: "in09", passed, reason, bypassed: false };
});
