/**
 * dg20 — Média dos Últimos Dígitos
 *
 * Calculates the average of the last N digits and compares against a threshold.
 *
 * Config fields: janelaAnalise, operador, limiar, decisaoCompra
 * Required ticks: 2
 */
import { registerFilter } from "../filterEngine";
import type { FilterResult } from "../types";
import type { TickPipelineContext } from "../../execution/strategyEngine/tickProcessor";
import { compare } from "../utils";

registerFilter("dg20", (ctx: TickPipelineContext, config: Record<string, unknown>): FilterResult => {
  const window = Math.min(Number(config.janelaAnalise) || 20, ctx.digits.length);
  const operator = String(config.operador || ">=");
  const threshold = Number(config.limiar ?? 4.5);
  const digits = ctx.digits.slice(-window);

  if (digits.length < 2) {
    return { filterId: "dg20", passed: false, reason: `dg20: insufficient data (${digits.length} < 2)`, bypassed: false };
  }

  const avg = digits.reduce((sum, d) => sum + d, 0) / digits.length;
  const passed = compare(operator, avg, threshold);

  const reason = passed
    ? `dg20: avg ${avg.toFixed(2)} in ${digits.length} ticks (${operator} ${threshold}) — PASS`
    : `dg20: avg ${avg.toFixed(2)} in ${digits.length} ticks (not ${operator} ${threshold}) — FAIL`;

  return { filterId: "dg20", passed, reason, bypassed: false };
});
