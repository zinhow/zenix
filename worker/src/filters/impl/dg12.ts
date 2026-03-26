/**
 * dg12 — Dígito Retorna
 *
 * Detects when a target digit reappears after a period of absence.
 * The filter checks: the current (last) tick's digit is in the target list,
 * AND the digit was absent from the preceding N-1 ticks in the window.
 *
 * This is an EVENT filter — it fires at the exact moment of return.
 *
 * Config fields: digitoAlvo, janelaAnalise, decisaoCompra
 * Required ticks: 5
 *
 * Returns suggestedDigit = the returning digit.
 * No suggestedDirection — a digit returning doesn't imply Over/Under/Even/Odd.
 */
import { registerFilter } from "../filterEngine";
import type { FilterResult } from "../types";
import type { TickPipelineContext } from "../../execution/strategyEngine/tickProcessor";
import { parseDigitList } from "../utils";

registerFilter("dg12", (ctx: TickPipelineContext, config: Record<string, unknown>): FilterResult => {
  const targetDigits = parseDigitList(config.digitoAlvo);
  const window = Math.min(Number(config.janelaAnalise) || 20, ctx.digits.length);
  const digits = ctx.digits.slice(-window);

  if (digits.length < 5) {
    return { filterId: "dg12", passed: false, reason: `dg12: insufficient data (${digits.length} < 5)`, bypassed: false };
  }

  const currentDigit = digits[digits.length - 1];

  // Current digit must be one of the targets
  if (!targetDigits.includes(currentDigit)) {
    return {
      filterId: "dg12",
      passed: false,
      reason: `dg12: current digit ${currentDigit} not in targets [${targetDigits.join(",")}] — FAIL`,
      bypassed: false,
    };
  }

  // Check that the target digit was absent from preceding ticks in the window
  const preceding = digits.slice(0, -1);
  const wasAbsent = !preceding.includes(currentDigit);

  const passed = wasAbsent;

  const reason = passed
    ? `dg12: digit ${currentDigit} returned after ${preceding.length} ticks of absence — PASS`
    : `dg12: digit ${currentDigit} was already present in preceding ${preceding.length} ticks — FAIL`;

  return {
    filterId: "dg12",
    passed,
    reason,
    bypassed: false,
    suggestedDigit: passed ? currentDigit : undefined,
  };
});
