/**
 * in07 — Estocástico (%K)
 *
 * Calculates the Stochastic %K oscillator, then applies
 * compare(operator, %K, threshold).
 *
 * %K = (close - lowest_low) / (highest_high - lowest_low) * 100
 *
 * suggestedDirection:
 *   - CALL if %K < 50 (oversold → expect rise)
 *   - PUT if %K >= 50 (overbought → expect fall)
 *
 * Config fields: periodo, operador, limiar, decisaoCompra
 * Required ticks: 14
 */
import { registerFilter } from "../filterEngine";
import type { FilterResult } from "../types";
import type { TickPipelineContext } from "../../execution/strategyEngine/tickProcessor";
import { stochasticK, compare } from "../utils";

registerFilter("in07", (ctx: TickPipelineContext, config: Record<string, unknown>): FilterResult => {
  const period = Number(config.periodo) || 14;
  const operator = String(config.operador || "<=");
  const threshold = Number(config.limiar ?? 20);
  const prices = ctx.prices;

  if (prices.length < period) {
    return { filterId: "in07", passed: false, reason: `in07: insufficient data (${prices.length} < ${period})`, bypassed: false };
  }

  const k = stochasticK(prices, period);
  const passed = compare(operator, k, threshold);

  const reason = passed
    ? `in07: %K(${period}) = ${k.toFixed(2)} (${operator} ${threshold}) — PASS`
    : `in07: %K(${period}) = ${k.toFixed(2)} (not ${operator} ${threshold}) — FAIL`;

  return {
    filterId: "in07",
    passed,
    reason,
    bypassed: false,
    suggestedDirection: passed ? (k < 50 ? "CALL" : "PUT") : undefined,
  };
});
