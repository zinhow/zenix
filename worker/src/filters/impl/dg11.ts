/**
 * dg11 — Ausência de Dígito
 *
 * Detects the absence (or low frequency) of a target digit in the window.
 * Useful to identify digits that are "due" based on frequency gaps.
 *
 * Config fields: digitoAlvo, janelaAnalise, operador, frequencia
 * Required ticks: 2
 *
 * Note: No suggestedDirection — absence of a digit doesn't imply
 * a specific contract direction.
 */
import { registerFilter } from "../filterEngine";
import type { FilterResult } from "../types";
import type { TickPipelineContext } from "../../execution/strategyEngine/tickProcessor";
import { compare, parseDigitList } from "../utils";

registerFilter("dg11", (ctx: TickPipelineContext, config: Record<string, unknown>): FilterResult => {
  const targetDigits = parseDigitList(config.digitoAlvo);
  const window = Math.min(Number(config.janelaAnalise) || 20, ctx.digits.length);
  const operator = String(config.operador || "<=");
  const threshold = Number(config.frequencia ?? 0);
  const digits = ctx.digits.slice(-window);

  if (digits.length < 2) {
    return { filterId: "dg11", passed: false, reason: `dg11: insufficient data (${digits.length} < 2)`, bypassed: false };
  }

  const count = digits.filter((d) => targetDigits.includes(d)).length;
  const passed = compare(operator, count, threshold);

  const reason = passed
    ? `dg11: digits [${targetDigits.join(",")}] appeared ${count}x in ${digits.length} ticks (${operator} ${threshold}) — PASS`
    : `dg11: digits [${targetDigits.join(",")}] appeared ${count}x in ${digits.length} ticks (not ${operator} ${threshold}) — FAIL`;

  return { filterId: "dg11", passed, reason, bypassed: false };
});
