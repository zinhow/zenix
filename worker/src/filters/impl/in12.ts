/**
 * in12 — Sequência de Ticks / Price Action
 *
 * Detects consecutive price movement in the same direction
 * (consecutive rises or consecutive falls) within a configurable window.
 *
 * Config fields: janelaAnalise, sequenciaMin, decisaoCompra
 * Required ticks: 5
 */
import { registerFilter } from "../filterEngine";
import type { FilterResult } from "../types";
import type { TickPipelineContext } from "../../execution/strategyEngine/tickProcessor";

registerFilter("in12", (ctx: TickPipelineContext, config: Record<string, unknown>): FilterResult => {
  const seqMin = Number(config.sequenciaMin) || 3;
  const window = Math.min(Number(config.janelaAnalise) || 20, ctx.prices.length);

  const prices = ctx.prices.slice(-window);

  if (prices.length < 2) {
    return {
      filterId: "in12",
      passed: false,
      reason: "in12: insufficient price data",
      bypassed: false,
    };
  }

  // Count consecutive rises and falls from the most recent tick backwards
  let riseCount = 0;
  let fallCount = 0;

  for (let i = prices.length - 1; i > 0; i--) {
    const diff = prices[i] - prices[i - 1];
    if (diff > 0) {
      if (fallCount > 0) break;
      riseCount++;
    } else if (diff < 0) {
      if (riseCount > 0) break;
      fallCount++;
    } else {
      break;
    }
  }

  const maxSeq = Math.max(riseCount, fallCount);
  const passed = maxSeq >= seqMin;
  const direction = riseCount > fallCount ? "rising" : "falling";

  const reason = passed
    ? `in12: ${direction} streak of ${maxSeq} in last ${window} ticks (>= ${seqMin}) — PASS`
    : `in12: max streak ${maxSeq} in last ${window} ticks (< ${seqMin}) — FAIL`;

  return {
    filterId: "in12",
    passed,
    reason,
    bypassed: false,
    suggestedDirection: passed ? (riseCount > fallCount ? "CALL" : "PUT") : undefined,
  };
});
