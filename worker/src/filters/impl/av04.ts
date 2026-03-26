/**
 * av04 — Condição de Grupo de Dígitos
 *
 * Counts how many times ANY digit from the custom group appeared
 * in the analysis window, then applies operator+threshold comparison.
 *
 * This is the frequency-based counterpart of dg21 (which is a gate filter).
 * av04 uses compare() with configurable operator and threshold.
 *
 * Config fields: grupoDigitos, janelaAnalise, operador, frequencia, decisaoCompra
 * Required ticks: 5
 *
 * No suggestedDirection — group frequency doesn't imply a direction.
 */
import { registerFilter } from "../filterEngine";
import type { FilterResult } from "../types";
import type { TickPipelineContext } from "../../execution/strategyEngine/tickProcessor";
import { parseGroupDigits, compare } from "../utils";

registerFilter("av04", (ctx: TickPipelineContext, config: Record<string, unknown>): FilterResult => {
  const group = parseGroupDigits(config.grupoDigitos);

  if (group.length === 0) {
    return { filterId: "av04", passed: false, reason: "av04: no group configured — FAIL", bypassed: false };
  }

  const window = Math.min(Number(config.janelaAnalise) || 20, ctx.digits.length);
  const operator = String(config.operador || ">=");
  const threshold = Number(config.frequencia ?? 3);
  const digits = ctx.digits.slice(-window);

  if (digits.length < 5) {
    return { filterId: "av04", passed: false, reason: `av04: insufficient data (${digits.length} < 5)`, bypassed: false };
  }

  const count = digits.filter(d => group.includes(d)).length;
  const passed = compare(operator, count, threshold);

  const reason = passed
    ? `av04: group [${group.join(",")}] appeared ${count}x in ${digits.length} ticks (${operator} ${threshold}) — PASS`
    : `av04: group [${group.join(",")}] appeared ${count}x in ${digits.length} ticks (not ${operator} ${threshold}) — FAIL`;

  return { filterId: "av04", passed, reason, bypassed: false };
});
