/**
 * mk03 — Região de Spike
 *
 * Detects whether the current price is near a recent spike zone
 * within the analysis window.
 *
 * Algorithm:
 * 1. Compute absolute tick-to-tick changes in the window
 * 2. Identify spikes: ticks where |change| > avgChange × multiplicador
 * 3. Check if currentPrice is within proximityPct of any spike price
 *    proximity = |currentPrice - spikePrice| / range <= limiar/100
 *
 * PASS: at least 1 spike exists AND current price is near a spike zone
 * FAIL: no spikes, or price is far from all spike zones
 *
 * Does NOT return suggestedDirection (being near a spike zone is
 * informational, not directional).
 *
 * Config fields: janelaAnalise, multiplicador, limiar (proximity %), decisaoCompra
 * Required ticks: 20
 */
import { registerFilter } from "../filterEngine";
import type { FilterResult } from "../types";
import type { TickPipelineContext } from "../../execution/strategyEngine/tickProcessor";

registerFilter("mk03", (ctx: TickPipelineContext, config: Record<string, unknown>): FilterResult => {
  const window = Number(config.janelaAnalise) || 20;
  const multiplier = Number(config.multiplicador) || 2;
  const proximityPct = (Number(config.limiar) || 10) / 100; // default 10%
  const prices = ctx.prices;

  const minRequired = Math.min(window, prices.length);
  if (minRequired < 10 || prices.length < 11) {
    return { filterId: "mk03", passed: false, reason: `mk03: insufficient data (${prices.length})`, bypassed: false };
  }

  const slice = prices.slice(-Math.min(window, prices.length));

  // Compute absolute changes
  const changes: number[] = [];
  for (let i = 1; i < slice.length; i++) {
    changes.push(Math.abs(slice[i] - slice[i - 1]));
  }

  const avgChange = changes.reduce((a, b) => a + b, 0) / changes.length;

  // Range of the window
  const minPrice = Math.min(...slice);
  const maxPrice = Math.max(...slice);
  const range = maxPrice - minPrice;

  if (range === 0) {
    return { filterId: "mk03", passed: false, reason: "mk03: zero range in window — FAIL", bypassed: false };
  }

  // Identify spike prices (changes[i] corresponds to slice[i+1])
  const spikePrices: number[] = [];
  const threshold = avgChange === 0 ? 0 : avgChange * multiplier;

  for (let i = 0; i < changes.length; i++) {
    if (changes[i] > threshold) {
      spikePrices.push(slice[i + 1]); // the price after the spike move
    }
  }

  if (spikePrices.length === 0) {
    return { filterId: "mk03", passed: false, reason: `mk03: no spikes found in window (avg=${avgChange.toFixed(6)}, mult=${multiplier}) — FAIL`, bypassed: false };
  }

  // Check proximity of current price to any spike zone
  const currentPrice = prices[prices.length - 1];
  let nearestDist = Infinity;
  let nearestSpike = 0;

  for (const sp of spikePrices) {
    const dist = Math.abs(currentPrice - sp) / range;
    if (dist < nearestDist) {
      nearestDist = dist;
      nearestSpike = sp;
    }
  }

  const passed = nearestDist <= proximityPct;

  const reason = passed
    ? `mk03: price near spike zone — dist=${(nearestDist * 100).toFixed(1)}% <= ${(proximityPct * 100).toFixed(0)}% (spike@${nearestSpike.toFixed(4)}, spikes=${spikePrices.length}) — PASS`
    : `mk03: price far from spike zones — dist=${(nearestDist * 100).toFixed(1)}% > ${(proximityPct * 100).toFixed(0)}% (nearest@${nearestSpike.toFixed(4)}, spikes=${spikePrices.length}) — FAIL`;

  return { filterId: "mk03", passed, reason, bypassed: false };
});
