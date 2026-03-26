/**
 * dg03 — Sequência de Dígitos Iguais
 *
 * Detects when the same digit appears consecutively N times.
 * Checks ANY digit unless digitoAlvo is specified.
 *
 * Config fields: digitoAlvo, sequenciaMin, decisaoCompra
 * Required ticks: 2
 */
import { registerFilter } from "../filterEngine";
import type { FilterResult } from "../types";
import type { TickPipelineContext } from "../../execution/strategyEngine/tickProcessor";
import { countConsecutiveFromEnd, parseDigitList } from "../utils";

registerFilter("dg03", (ctx: TickPipelineContext, config: Record<string, unknown>): FilterResult => {
  const seqMin = Number(config.sequenciaMin) || 2;
  const targetDigits = parseDigitList(config.digitoAlvo);
  const digits = ctx.digits;

  if (digits.length < 2) {
    return {
      filterId: "dg03",
      passed: false,
      reason: `dg03: insufficient data (${digits.length} < 2)`,
      bypassed: false,
    };
  }

  // Count consecutive identical digits from the end
  // We count the tail element + how many preceding equal it
  const lastDigit = digits[digits.length - 1];

  // Only evaluate if the last digit is in the target set
  if (!targetDigits.includes(lastDigit)) {
    return {
      filterId: "dg03",
      passed: false,
      reason: `dg03: last digit ${lastDigit} not in target set [${targetDigits.join(",")}] — FAIL`,
      bypassed: false,
    };
  }

  const consecutiveCount = 1 + countConsecutiveFromEnd(digits, (curr, prev) => curr === prev);
  const passed = consecutiveCount >= seqMin;

  const reason = passed
    ? `dg03: digit ${lastDigit} repeated ${consecutiveCount}x consecutively (>= ${seqMin}) — PASS`
    : `dg03: digit ${lastDigit} repeated ${consecutiveCount}x consecutively (< ${seqMin}) — FAIL`;

  return { filterId: "dg03", passed, reason, bypassed: false };
});
