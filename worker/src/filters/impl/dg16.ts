/**
 * dg16 — Repetição de Dígito (Frequência em Janela)
 *
 * Counts how many times a target digit appears within the analysis window
 * and compares against a threshold using a configurable operator.
 *
 * Unlike dg03 (which requires consecutive identical digits at the tail),
 * dg16 checks total frequency of the target digit across the entire window.
 *
 * Config fields: digitoAlvo, janelaAnalise, operador, frequencia
 * Required ticks: 2
 */
import { registerFilter } from "../filterEngine";
import type { FilterResult } from "../types";
import type { TickPipelineContext } from "../../execution/strategyEngine/tickProcessor";
import { parseDigitList, compare } from "../utils";

registerFilter("dg16", (ctx: TickPipelineContext, config: Record<string, unknown>): FilterResult => {
  const targetDigits = parseDigitList(config.digitoAlvo);
  const window = Math.min(Number(config.janelaAnalise) || 20, ctx.digits.length);
  const operator = String(config.operador || ">=");
  const threshold = Number(config.frequencia ?? 3);
  const digits = ctx.digits.slice(-window);

  if (digits.length < 2) {
    return {
      filterId: "dg16",
      passed: false,
      reason: `dg16: insufficient data (${digits.length} < 2)`,
      bypassed: false,
    };
  }

  // Count occurrences of target digits in window
  const count = digits.filter((d) => targetDigits.includes(d)).length;
  const passed = compare(operator, count, threshold);

  const reason = passed
    ? `dg16: digits [${targetDigits.join(",")}] appeared ${count}x in ${digits.length} ticks (${operator} ${threshold}) — PASS`
    : `dg16: digits [${targetDigits.join(",")}] appeared ${count}x in ${digits.length} ticks (not ${operator} ${threshold}) — FAIL`;

  return { filterId: "dg16", passed, reason, bypassed: false };
});
