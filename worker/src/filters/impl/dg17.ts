/**
 * dg17 — Distribuição de Dígitos
 *
 * Analyzes the full digit distribution (0-9) in the window and detects
 * significant deviation from uniform distribution using chi-squared-like
 * measure: sum of (observed - expected)^2 / expected.
 *
 * PASS when the deviation exceeds the configured threshold — meaning
 * the distribution is NOT uniform (some digits are over/underrepresented).
 *
 * Config fields: janelaAnalise, decisaoCompra
 * Required ticks: 10
 *
 * The threshold is auto-calculated: limiar field from frontend is not exposed
 * for dg17, so we use a sensible default (chi² > 15.0 ≈ p<0.10 for 9 df).
 *
 * No suggestedDirection — distribution skew doesn't map to a single direction.
 */
import { registerFilter } from "../filterEngine";
import type { FilterResult } from "../types";
import type { TickPipelineContext } from "../../execution/strategyEngine/tickProcessor";
import { digitDistribution } from "../utils";

registerFilter("dg17", (ctx: TickPipelineContext, config: Record<string, unknown>): FilterResult => {
  const window = Math.min(Number(config.janelaAnalise) || 20, ctx.digits.length);
  const digits = ctx.digits.slice(-window);

  if (digits.length < 10) {
    return { filterId: "dg17", passed: false, reason: `dg17: insufficient data (${digits.length} < 10)`, bypassed: false };
  }

  const dist = digitDistribution(digits);
  const expected = digits.length / 10;

  // Chi-squared statistic
  let chiSq = 0;
  for (let d = 0; d <= 9; d++) {
    const observed = dist.get(d) ?? 0;
    chiSq += Math.pow(observed - expected, 2) / expected;
  }

  // Default threshold: ~15.0 corresponds roughly to p<0.10 for 9 degrees of freedom
  const threshold = Number(config.limiar ?? 15);
  const passed = chiSq >= threshold;

  const reason = passed
    ? `dg17: chi² = ${chiSq.toFixed(2)} (>= ${threshold}) — distribution non-uniform — PASS`
    : `dg17: chi² = ${chiSq.toFixed(2)} (< ${threshold}) — distribution near-uniform — FAIL`;

  return { filterId: "dg17", passed, reason, bypassed: false };
});
