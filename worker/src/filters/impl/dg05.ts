/**
 * dg05 — Alternância de Paridade
 *
 * Detects alternating even/odd pattern (e.g. even, odd, even, odd...).
 *
 * Config fields: janelaAnalise, sequenciaMin, decisaoCompra
 * Required ticks: 2
 */
import { registerFilter } from "../filterEngine";
import type { FilterResult } from "../types";
import type { TickPipelineContext } from "../../execution/strategyEngine/tickProcessor";
import { countConsecutiveFromEnd } from "../utils";

registerFilter("dg05", (ctx: TickPipelineContext, config: Record<string, unknown>): FilterResult => {
  const seqMin = Number(config.sequenciaMin) || 3;
  const window = Math.min(Number(config.janelaAnalise) || 20, ctx.digits.length);
  const digits = ctx.digits.slice(-window);

  if (digits.length < 2) {
    return {
      filterId: "dg05",
      passed: false,
      reason: `dg05: insufficient data (${digits.length} < 2)`,
      bypassed: false,
    };
  }

  // Count consecutive alternations: current parity differs from previous
  const altCount = 1 + countConsecutiveFromEnd(digits, (curr, prev) => {
    return (curr % 2) !== (prev % 2);
  });

  const passed = altCount >= seqMin;
  const reason = passed
    ? `dg05: ${altCount} parity alternations (>= ${seqMin}) — PASS`
    : `dg05: ${altCount} parity alternations (< ${seqMin}) — FAIL`;

  return { filterId: "dg05", passed, reason, bypassed: false };
});
