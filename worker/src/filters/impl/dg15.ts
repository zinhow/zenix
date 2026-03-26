/**
 * dg15 — Dígito Esperado
 *
 * Finds the digit with the lowest frequency (most underrepresented)
 * in the analysis window — the digit most "expected" to appear next
 * based on distribution gaps.
 *
 * PASS when the gap (expected - actual) >= limiar (configurable, default 2).
 * This ensures the filter only fires when a digit is meaningfully underrepresented.
 *
 * Config fields: janelaAnalise, limiar, decisaoCompra
 * Required ticks: 10
 *
 * Returns suggestedDigit = the most underrepresented digit.
 * No suggestedDirection.
 */
import { registerFilter } from "../filterEngine";
import type { FilterResult } from "../types";
import type { TickPipelineContext } from "../../execution/strategyEngine/tickProcessor";
import { digitDistribution } from "../utils";

registerFilter("dg15", (ctx: TickPipelineContext, config: Record<string, unknown>): FilterResult => {
  const window = Math.min(Number(config.janelaAnalise) || 20, ctx.digits.length);
  const limiar = Number(config.limiar ?? 2);
  const digits = ctx.digits.slice(-window);

  if (digits.length < 10) {
    return { filterId: "dg15", passed: false, reason: `dg15: insufficient data (${digits.length} < 10)`, bypassed: false };
  }

  const dist = digitDistribution(digits);

  // Find the least frequent digit
  let minCount = Infinity;
  let expectedDigit = 0;
  for (let d = 0; d <= 9; d++) {
    const count = dist.get(d) ?? 0;
    if (count < minCount) {
      minCount = count;
      expectedDigit = d;
    }
  }

  const expectedFreq = digits.length / 10;
  const gap = expectedFreq - minCount;

  const passed = gap >= limiar;

  const reason = passed
    ? `dg15: digit ${expectedDigit} most expected (${minCount}/${digits.length} ticks, gap ${gap.toFixed(1)} >= ${limiar}) — PASS`
    : `dg15: gap ${gap.toFixed(1)} < ${limiar} (least freq digit ${expectedDigit} = ${minCount}/${digits.length}) — FAIL`;

  return {
    filterId: "dg15",
    passed,
    reason,
    bypassed: false,
    suggestedDigit: passed ? expectedDigit : undefined,
  };
});
