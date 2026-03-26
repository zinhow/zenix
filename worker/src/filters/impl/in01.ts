/**
 * in01 — Momentum de Preço
 *
 * Measures rate of price change over a period.
 * Momentum = current_price - price_N_periods_ago.
 *
 * PASS when compare(operator, momentum, threshold) is true.
 *
 * suggestedDirection: CALL if momentum > 0, PUT if momentum < 0 (when passed).
 *
 * Config fields: periodo, operador, limiar, decisaoCompra
 * Required ticks: 10
 */
import { registerFilter } from "../filterEngine";
import type { FilterResult } from "../types";
import type { TickPipelineContext } from "../../execution/strategyEngine/tickProcessor";
import { compare } from "../utils";

registerFilter("in01", (ctx: TickPipelineContext, config: Record<string, unknown>): FilterResult => {
  const period = Number(config.periodo) || 10;
  const operator = String(config.operador || ">=");
  const threshold = Number(config.limiar ?? 0);
  const prices = ctx.prices;

  if (prices.length < period + 1) {
    return { filterId: "in01", passed: false, reason: `in01: insufficient data (${prices.length} < ${period + 1})`, bypassed: false };
  }

  const current = prices[prices.length - 1];
  const past = prices[prices.length - 1 - period];
  const momentum = current - past;

  const passed = compare(operator, momentum, threshold);

  const reason = passed
    ? `in01: momentum ${momentum.toFixed(5)} (${operator} ${threshold}) — PASS`
    : `in01: momentum ${momentum.toFixed(5)} (not ${operator} ${threshold}) — FAIL`;

  return {
    filterId: "in01",
    passed,
    reason,
    bypassed: false,
    suggestedDirection: passed ? (momentum > 0 ? "CALL" : "PUT") : undefined,
  };
});
