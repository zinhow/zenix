/**
 * dg14 — Dígito Atrasado
 *
 * Identifies a target digit that is statistically "overdue" — its observed
 * frequency in the window is significantly below the expected 10% (1/10).
 *
 * The "delay" is measured as: expected_count - actual_count.
 * PASS when delay >= limiar.
 *
 * Config fields: digitoAlvo, janelaAnalise, limiar, decisaoCompra
 * Required ticks: 10
 *
 * Note: Returns suggestedDigit when passed, which the decisionEngine
 * can consume via resolveDigit(). No suggestedDirection — knowing a digit
 * is overdue doesn't imply Over/Under/Even/Odd.
 */
import { registerFilter } from "../filterEngine";
import type { FilterResult } from "../types";
import type { TickPipelineContext } from "../../execution/strategyEngine/tickProcessor";
import { parseDigitList, digitDistribution } from "../utils";

registerFilter("dg14", (ctx: TickPipelineContext, config: Record<string, unknown>): FilterResult => {
  const targetDigits = parseDigitList(config.digitoAlvo);
  const window = Math.min(Number(config.janelaAnalise) || 20, ctx.digits.length);
  const limiar = Number(config.limiar ?? 2);
  const digits = ctx.digits.slice(-window);

  if (digits.length < 10) {
    return { filterId: "dg14", passed: false, reason: `dg14: insufficient data (${digits.length} < 10)`, bypassed: false };
  }

  const dist = digitDistribution(digits);

  // Find the most overdue target digit
  const expectedPerDigit = digits.length / 10;
  let maxDelay = 0;
  let mostOverdueDigit = targetDigits[0];

  for (const d of targetDigits) {
    const actual = dist.get(d) ?? 0;
    const delay = expectedPerDigit - actual;
    if (delay > maxDelay) {
      maxDelay = delay;
      mostOverdueDigit = d;
    }
  }

  const passed = maxDelay >= limiar;
  const actualCount = dist.get(mostOverdueDigit) ?? 0;

  const reason = passed
    ? `dg14: digit ${mostOverdueDigit} overdue by ${maxDelay.toFixed(1)} (expected ${expectedPerDigit.toFixed(1)}, actual ${actualCount}, delay >= ${limiar}) — PASS`
    : `dg14: max delay ${maxDelay.toFixed(1)} (< ${limiar}) — FAIL`;

  return {
    filterId: "dg14",
    passed,
    reason,
    bypassed: false,
    suggestedDigit: passed ? mostOverdueDigit : undefined,
  };
});
