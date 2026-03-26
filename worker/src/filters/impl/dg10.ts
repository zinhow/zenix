/**
 * dg10 — Frequência Over/Under
 *
 * Counts how many digits are above or below a threshold in the window.
 * Can suggest DIGITOVER / DIGITUNDER.
 *
 * Config fields: limiar, janelaAnalise, operador, frequencia, decisaoCompra
 * Required ticks: 2
 */
import { registerFilter } from "../filterEngine";
import type { FilterResult } from "../types";
import type { TickPipelineContext } from "../../execution/strategyEngine/tickProcessor";
import { compare } from "../utils";

registerFilter("dg10", (ctx: TickPipelineContext, config: Record<string, unknown>): FilterResult => {
  const threshold = Number(config.limiar ?? 5);
  const window = Math.min(Number(config.janelaAnalise) || 20, ctx.digits.length);
  const operator = String(config.operador || ">=");
  const freqThreshold = Number(config.frequencia ?? 5);
  const digits = ctx.digits.slice(-window);

  if (digits.length < 2) {
    return { filterId: "dg10", passed: false, reason: `dg10: insufficient data (${digits.length} < 2)`, bypassed: false };
  }

  const overCount = digits.filter((d) => d > threshold).length;
  const underCount = digits.length - overCount;

  // Evaluate the dominant category
  const isOverDominant = overCount >= underCount;
  const dominantCount = isOverDominant ? overCount : underCount;
  const label = isOverDominant ? "over" : "under";
  const direction = isOverDominant ? "DIGITOVER" : "DIGITUNDER";

  const passed = compare(operator, dominantCount, freqThreshold);
  const reason = passed
    ? `dg10: ${dominantCount} ${label} digits (threshold ${threshold}) in ${digits.length} ticks (${operator} ${freqThreshold}) — PASS`
    : `dg10: ${dominantCount} ${label} digits (threshold ${threshold}) in ${digits.length} ticks (not ${operator} ${freqThreshold}) — FAIL`;

  return { filterId: "dg10", passed, reason, bypassed: false, suggestedDirection: passed ? direction : undefined };
});
