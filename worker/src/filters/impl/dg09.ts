/**
 * dg09 — Sequência Over/Under
 *
 * Detects consecutive digits all above or below a threshold.
 *
 * Config fields: limiar, sequenciaMin, janelaAnalise, decisaoCompra
 * Required ticks: 2
 */
import { registerFilter } from "../filterEngine";
import type { FilterResult } from "../types";
import type { TickPipelineContext } from "../../execution/strategyEngine/tickProcessor";
import { countConsecutiveFromEnd } from "../utils";

registerFilter("dg09", (ctx: TickPipelineContext, config: Record<string, unknown>): FilterResult => {
  const threshold = Number(config.limiar ?? 5);
  const seqMin = Number(config.sequenciaMin) || 3;
  const window = Math.min(Number(config.janelaAnalise) || 20, ctx.digits.length);
  const digits = ctx.digits.slice(-window);

  if (digits.length < 2) {
    return {
      filterId: "dg09",
      passed: false,
      reason: `dg09: insufficient data (${digits.length} < 2)`,
      bypassed: false,
    };
  }

  const lastDigit = digits[digits.length - 1];
  const isOver = lastDigit > threshold;

  // Count consecutive digits in the same category (over or under) from the end
  const seqCount = 1 + countConsecutiveFromEnd(digits, (curr, prev) => {
    const currOver = curr > threshold;
    const prevOver = prev > threshold;
    return currOver === prevOver;
  });

  const category = isOver ? "over" : "under";
  const passed = seqCount >= seqMin;

  const reason = passed
    ? `dg09: ${seqCount} consecutive ${category} digits (threshold ${threshold}, >= ${seqMin}) — PASS`
    : `dg09: ${seqCount} consecutive ${category} digits (threshold ${threshold}, < ${seqMin}) — FAIL`;

  return {
    filterId: "dg09",
    passed,
    reason,
    bypassed: false,
    suggestedDirection: passed ? (isOver ? "DIGITOVER" : "DIGITUNDER") : undefined,
  };
});
