/**
 * mk01 — Detecção de Spike
 *
 * Detects price spikes: the absolute price change on the last tick
 * exceeds the average absolute change over the window × multiplier.
 *
 * |change_now| > avg(|changes|) × multiplicador
 *
 * suggestedDirection:
 *   - CALL if spike is upward (price went up)
 *   - PUT if spike is downward (price went down)
 *
 * Config fields: janelaAnalise, multiplicador, decisaoCompra
 * Required ticks: 10
 */
import { registerFilter } from "../filterEngine";
import type { FilterResult } from "../types";
import type { TickPipelineContext } from "../../execution/strategyEngine/tickProcessor";

registerFilter("mk01", (ctx: TickPipelineContext, config: Record<string, unknown>): FilterResult => {
  const window = Number(config.janelaAnalise) || 20;
  const multiplier = Number(config.multiplicador) || 2;
  const prices = ctx.prices;

  if (prices.length < Math.min(window, 10) + 1) {
    return { filterId: "mk01", passed: false, reason: `mk01: insufficient data (${prices.length})`, bypassed: false };
  }

  const slice = prices.slice(-Math.min(window, prices.length));

  // Compute absolute changes
  const changes: number[] = [];
  for (let i = 1; i < slice.length; i++) {
    changes.push(Math.abs(slice[i] - slice[i - 1]));
  }

  const lastChange = changes[changes.length - 1];
  const avgChange = changes.slice(0, -1).reduce((a, b) => a + b, 0) / Math.max(changes.length - 1, 1);

  if (avgChange === 0) {
    // All previous changes were 0 — any non-zero change is a spike
    const passed = lastChange > 0;
    return {
      filterId: "mk01",
      passed,
      reason: passed
        ? `mk01: spike detected (change=${lastChange.toFixed(6)}, avgChange=0) — PASS`
        : `mk01: no movement — FAIL`,
      bypassed: false,
      suggestedDirection: passed ? (slice[slice.length - 1] > slice[slice.length - 2] ? "CALL" : "PUT") : undefined,
    };
  }

  const ratio = lastChange / avgChange;
  const passed = ratio > multiplier;

  const direction = slice[slice.length - 1] > slice[slice.length - 2] ? "up" : "down";

  const reason = passed
    ? `mk01: spike ${direction} — ratio ${ratio.toFixed(2)} > ${multiplier} (change=${lastChange.toFixed(6)}, avg=${avgChange.toFixed(6)}) — PASS`
    : `mk01: no spike — ratio ${ratio.toFixed(2)} <= ${multiplier} — FAIL`;

  return {
    filterId: "mk01",
    passed,
    reason,
    bypassed: false,
    suggestedDirection: passed ? (direction === "up" ? "CALL" : "PUT") : undefined,
  };
});
