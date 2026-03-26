/**
 * in11 — Volatilidade Instantânea
 *
 * Measures current volatility as the standard deviation of the last N prices,
 * then compares it against a threshold using operator.
 *
 * Formula: stdDev(prices, window)
 *
 * PASS when compare(operator, volatility, threshold) is true.
 *
 * No suggestedDirection — volatility level doesn't imply a direction.
 *
 * Config fields: janelaAnalise, operador, limiar, decisaoCompra
 * Required ticks: 10
 */
import { registerFilter } from "../filterEngine";
import type { FilterResult } from "../types";
import type { TickPipelineContext } from "../../execution/strategyEngine/tickProcessor";
import { stdDev, compare } from "../utils";

registerFilter("in11", (ctx: TickPipelineContext, config: Record<string, unknown>): FilterResult => {
  const window = Number(config.janelaAnalise) || 20;
  const operator = String(config.operador || ">=");
  const threshold = Number(config.limiar ?? 0);
  const prices = ctx.prices;

  if (prices.length < window) {
    return { filterId: "in11", passed: false, reason: `in11: insufficient data (${prices.length} < ${window})`, bypassed: false };
  }

  const vol = stdDev(prices, window);
  const passed = compare(operator, vol, threshold);

  const reason = passed
    ? `in11: volatility ${vol.toFixed(6)} (${operator} ${threshold}) — PASS`
    : `in11: volatility ${vol.toFixed(6)} (not ${operator} ${threshold}) — FAIL`;

  return { filterId: "in11", passed, reason, bypassed: false };
});
