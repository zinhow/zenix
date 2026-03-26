/**
 * dg08 — Maioria de Paridade
 *
 * Measures the percentage of even or odd digits in the window.
 * Passes when the dominant parity exceeds a percentage threshold.
 * Can suggest DIGITEVEN / DIGITODD.
 *
 * Config fields: janelaAnalise, limiar (percentage 0-100), decisaoCompra
 * Required ticks: 2
 */
import { registerFilter } from "../filterEngine";
import type { FilterResult } from "../types";
import type { TickPipelineContext } from "../../execution/strategyEngine/tickProcessor";

registerFilter("dg08", (ctx: TickPipelineContext, config: Record<string, unknown>): FilterResult => {
  const window = Math.min(Number(config.janelaAnalise) || 20, ctx.digits.length);
  const threshold = Number(config.limiar ?? 60);
  const digits = ctx.digits.slice(-window);

  if (digits.length < 2) {
    return { filterId: "dg08", passed: false, reason: `dg08: insufficient data (${digits.length} < 2)`, bypassed: false };
  }

  const evenCount = digits.filter((d) => d % 2 === 0).length;
  const evenPct = (evenCount / digits.length) * 100;
  const oddPct = 100 - evenPct;

  const dominantPct = Math.max(evenPct, oddPct);
  const dominantLabel = evenPct >= oddPct ? "even" : "odd";
  const direction = evenPct >= oddPct ? "DIGITEVEN" : "DIGITODD";

  const passed = dominantPct >= threshold;
  const reason = passed
    ? `dg08: ${dominantLabel} majority ${dominantPct.toFixed(0)}% (>= ${threshold}%) — PASS`
    : `dg08: ${dominantLabel} majority ${dominantPct.toFixed(0)}% (< ${threshold}%) — FAIL`;

  return { filterId: "dg08", passed, reason, bypassed: false, suggestedDirection: passed ? direction : undefined };
});
