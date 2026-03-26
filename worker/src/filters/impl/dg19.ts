/**
 * dg19 — Entropia dos Dígitos
 *
 * Calculates Shannon entropy of the digit distribution in the window.
 * Low entropy = predictable (few digits dominate).
 * High entropy = random (uniform distribution).
 *
 * PASS when entropy is BELOW the threshold — meaning digits are
 * predictable enough to trade on.
 *
 * Max entropy for 10 digits = log2(10) ≈ 3.322
 *
 * Config fields: janelaAnalise, limiar, decisaoCompra
 * Required ticks: 15
 *
 * No suggestedDirection — entropy level doesn't imply a direction.
 */
import { registerFilter } from "../filterEngine";
import type { FilterResult } from "../types";
import type { TickPipelineContext } from "../../execution/strategyEngine/tickProcessor";
import { digitDistribution, shannonEntropy } from "../utils";

registerFilter("dg19", (ctx: TickPipelineContext, config: Record<string, unknown>): FilterResult => {
  const window = Math.min(Number(config.janelaAnalise) || 30, ctx.digits.length);
  const limiar = Number(config.limiar ?? 3.0);
  const digits = ctx.digits.slice(-window);

  if (digits.length < 15) {
    return { filterId: "dg19", passed: false, reason: `dg19: insufficient data (${digits.length} < 15)`, bypassed: false };
  }

  const dist = digitDistribution(digits);
  const entropy = shannonEntropy(dist);

  // PASS when entropy is below threshold (predictable)
  const passed = entropy <= limiar;

  const reason = passed
    ? `dg19: entropy ${entropy.toFixed(3)} (<= ${limiar}) — predictable — PASS`
    : `dg19: entropy ${entropy.toFixed(3)} (> ${limiar}) — too random — FAIL`;

  return { filterId: "dg19", passed, reason, bypassed: false };
});
