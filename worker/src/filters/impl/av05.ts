/**
 * av05 — Validação por Grupo Vencedor/Perdedor
 *
 * Calculates the percentage of digits in the window that belong to the
 * configured group. PASS when groupFrequencyPct >= limiar.
 *
 * Complementary to av04 (which uses absolute count with operator).
 * av05 uses relative percentage with a threshold.
 *
 * No suggestedDirection — group dominance doesn't imply a direction.
 *
 * Config fields: grupoDigitos, janelaAnalise, limiar, decisaoCompra
 * Required ticks: 10
 */
import { registerFilter } from "../filterEngine";
import type { FilterResult } from "../types";
import type { TickPipelineContext } from "../../execution/strategyEngine/tickProcessor";
import { parseGroupDigits } from "../utils";

registerFilter("av05", (ctx: TickPipelineContext, config: Record<string, unknown>): FilterResult => {
  const group = parseGroupDigits(config.grupoDigitos);

  if (group.length === 0) {
    return { filterId: "av05", passed: false, reason: "av05: no group configured — FAIL", bypassed: false };
  }

  const window = Math.min(Number(config.janelaAnalise) || 20, ctx.digits.length);
  const threshold = Number(config.limiar ?? 50);
  const digits = ctx.digits.slice(-window);

  if (digits.length < 5) {
    return { filterId: "av05", passed: false, reason: `av05: insufficient data (${digits.length} < 5)`, bypassed: false };
  }

  const count = digits.filter(d => group.includes(d)).length;
  const pct = (count / digits.length) * 100;
  const passed = pct >= threshold;

  const reason = passed
    ? `av05: group [${group.join(",")}] at ${pct.toFixed(1)}% (>= ${threshold}%) in ${digits.length} ticks — PASS`
    : `av05: group [${group.join(",")}] at ${pct.toFixed(1)}% (< ${threshold}%) in ${digits.length} ticks — FAIL`;

  return { filterId: "av05", passed, reason, bypassed: false };
});
