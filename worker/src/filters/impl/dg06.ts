/**
 * dg06 — Sequência de Paridade
 *
 * Detects N consecutive digits with the same parity (all even or all odd).
 *
 * Config fields: sequenciaMin, janelaAnalise, decisaoCompra
 * Required ticks: 2
 */
import { registerFilter } from "../filterEngine";
import type { FilterResult } from "../types";
import type { TickPipelineContext } from "../../execution/strategyEngine/tickProcessor";
import { countConsecutiveFromEnd } from "../utils";

registerFilter("dg06", (ctx: TickPipelineContext, config: Record<string, unknown>): FilterResult => {
  const seqMin = Number(config.sequenciaMin) || 3;
  const window = Math.min(Number(config.janelaAnalise) || 20, ctx.digits.length);
  const digits = ctx.digits.slice(-window);

  if (digits.length < 2) {
    return {
      filterId: "dg06",
      passed: false,
      reason: `dg06: insufficient data (${digits.length} < 2)`,
      bypassed: false,
    };
  }

  // Count consecutive same-parity digits from the end
  const seqCount = 1 + countConsecutiveFromEnd(digits, (curr, prev) => {
    return (curr % 2) === (prev % 2);
  });

  const lastParity = digits[digits.length - 1] % 2 === 0 ? "even" : "odd";
  const passed = seqCount >= seqMin;

  const reason = passed
    ? `dg06: ${seqCount} consecutive ${lastParity} digits (>= ${seqMin}) — PASS`
    : `dg06: ${seqCount} consecutive ${lastParity} digits (< ${seqMin}) — FAIL`;

  return { filterId: "dg06", passed, reason, bypassed: false };
});
