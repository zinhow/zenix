/**
 * mk02 — Pós-Spike (Correção)
 *
 * Detects when a spike occurred recently AND the price has since
 * retraced by at least `limiar`% of the spike magnitude.
 *
 * Steps:
 * 1. Find the largest absolute change in the window (the spike)
 * 2. Check that the spike is NOT the most recent tick (we need post-spike data)
 * 3. Measure how much price has retraced from the spike peak
 * 4. PASS if retracement >= limiar%
 *
 * suggestedDirection:
 *   - CALL if spike was down and correction is up
 *   - PUT if spike was up and correction is down
 *
 * Config fields: janelaAnalise, limiar, decisaoCompra
 * Required ticks: 15
 */
import { registerFilter } from "../filterEngine";
import type { FilterResult } from "../types";
import type { TickPipelineContext } from "../../execution/strategyEngine/tickProcessor";

registerFilter("mk02", (ctx: TickPipelineContext, config: Record<string, unknown>): FilterResult => {
  const window = Number(config.janelaAnalise) || 20;
  const retracePct = Number(config.limiar ?? 30);
  const prices = ctx.prices;

  if (prices.length < Math.min(window, 15)) {
    return { filterId: "mk02", passed: false, reason: `mk02: insufficient data (${prices.length})`, bypassed: false };
  }

  const slice = prices.slice(-Math.min(window, prices.length));

  // Find the spike: largest absolute change
  let maxChangeIdx = -1;
  let maxChange = 0;
  for (let i = 1; i < slice.length; i++) {
    const change = Math.abs(slice[i] - slice[i - 1]);
    if (change > maxChange) {
      maxChange = change;
      maxChangeIdx = i;
    }
  }

  // Need at least 2 ticks after the spike to measure correction
  if (maxChangeIdx < 0 || maxChangeIdx >= slice.length - 2) {
    return { filterId: "mk02", passed: false, reason: "mk02: no spike found or spike too recent — FAIL", bypassed: false };
  }

  if (maxChange === 0) {
    return { filterId: "mk02", passed: false, reason: "mk02: no price movement — FAIL", bypassed: false };
  }

  // Spike direction: price went up or down at the spike tick
  const spikeUp = slice[maxChangeIdx] > slice[maxChangeIdx - 1];
  const spikePrice = slice[maxChangeIdx];
  const currentPrice = slice[slice.length - 1];

  // Retracement: how much of the spike has been corrected
  const retracement = spikeUp
    ? spikePrice - currentPrice  // if spike up, correction = price came back down
    : currentPrice - spikePrice; // if spike down, correction = price came back up

  const retracePctActual = (retracement / maxChange) * 100;
  const passed = retracePctActual >= retracePct;

  const reason = passed
    ? `mk02: post-spike correction ${retracePctActual.toFixed(1)}% >= ${retracePct}% (spike at idx ${maxChangeIdx}) — PASS`
    : `mk02: correction ${retracePctActual.toFixed(1)}% < ${retracePct}% — FAIL`;

  return {
    filterId: "mk02",
    passed,
    reason,
    bypassed: false,
    suggestedDirection: passed ? (spikeUp ? "PUT" : "CALL") : undefined,
  };
});
