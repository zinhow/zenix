/**
 * dg04 — Sequência de Dígitos Diferentes
 *
 * Detects when N consecutive digits are all different from each other.
 *
 * Config fields: sequenciaMin, janelaAnalise, decisaoCompra
 * Required ticks: 3
 */
import { registerFilter } from "../filterEngine";
import type { FilterResult } from "../types";
import type { TickPipelineContext } from "../../execution/strategyEngine/tickProcessor";
import { countConsecutiveFromEnd } from "../utils";

registerFilter("dg04", (ctx: TickPipelineContext, config: Record<string, unknown>): FilterResult => {
  const seqMin = Number(config.sequenciaMin) || 3;
  const window = Math.min(Number(config.janelaAnalise) || 20, ctx.digits.length);
  const digits = ctx.digits.slice(-window);

  if (digits.length < 2) {
    return {
      filterId: "dg04",
      passed: false,
      reason: `dg04: insufficient data (${digits.length} < 2)`,
      bypassed: false,
    };
  }

  // Count consecutive digits from the end where each differs from the previous
  const diffCount = 1 + countConsecutiveFromEnd(digits, (curr, prev) => curr !== prev);
  const passed = diffCount >= seqMin;

  const reason = passed
    ? `dg04: ${diffCount} consecutive different digits (>= ${seqMin}) — PASS`
    : `dg04: ${diffCount} consecutive different digits (< ${seqMin}) — FAIL`;

  return { filterId: "dg04", passed, reason, bypassed: false };
});
