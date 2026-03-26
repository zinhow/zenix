/**
 * in05 — RSI (Relative Strength Index)
 *
 * Calculates the RSI using Wilder's smoothing, then applies
 * compare(operator, rsi, threshold).
 *
 * suggestedDirection:
 *   - CALL if RSI < 50 (oversold territory → expect price rise)
 *   - PUT if RSI >= 50 (overbought territory → expect price fall)
 *
 * Config fields: periodo, operador, limiar, decisaoCompra
 * Required ticks: 14
 */
import { registerFilter } from "../filterEngine";
import type { FilterResult } from "../types";
import type { TickPipelineContext } from "../../execution/strategyEngine/tickProcessor";
import { RSI, compare } from "../utils";

registerFilter("in05", (ctx: TickPipelineContext, config: Record<string, unknown>): FilterResult => {
  const period = Number(config.periodo) || 14;
  const operator = String(config.operador || "<=");
  const threshold = Number(config.limiar ?? 30);
  const prices = ctx.prices;

  if (prices.length < period + 1) {
    return { filterId: "in05", passed: false, reason: `in05: insufficient data (${prices.length} < ${period + 1})`, bypassed: false };
  }

  const rsi = RSI(prices, period);
  const passed = compare(operator, rsi, threshold);

  const reason = passed
    ? `in05: RSI(${period}) = ${rsi.toFixed(2)} (${operator} ${threshold}) — PASS`
    : `in05: RSI(${period}) = ${rsi.toFixed(2)} (not ${operator} ${threshold}) — FAIL`;

  return {
    filterId: "in05",
    passed,
    reason,
    bypassed: false,
    suggestedDirection: passed ? (rsi < 50 ? "CALL" : "PUT") : undefined,
  };
});
