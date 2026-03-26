/**
 * av03 — Ciclos de Vitória/Derrota
 *
 * Counts win↔loss transitions in the virtual trade results over the window.
 * High transitions = cyclical pattern (alternating W-L-W-L).
 *
 * PASS when transitions >= sequenciaMin.
 *
 * No suggestedDirection — cyclicity doesn't imply a direction.
 *
 * Config fields: janelaAnalise, sequenciaMin, decisaoCompra
 * Required ticks: 0 (registry), but needs window >= 4 in practice
 */
import { registerFilter } from "../filterEngine";
import type { FilterResult } from "../types";
import type { TickPipelineContext } from "../../execution/strategyEngine/tickProcessor";
import { isVirtualWin } from "../utils";

registerFilter("av03", (ctx: TickPipelineContext, config: Record<string, unknown>): FilterResult => {
  const window = Math.min(Number(config.janelaAnalise) || 20, ctx.ticks.length);
  const seqMin = Number(config.sequenciaMin) || 3;
  const direction = ctx.direction || "";

  if (window < 4) {
    return { filterId: "av03", passed: false, reason: `av03: insufficient data (${window} < 4)`, bypassed: false };
  }

  const recentTicks = ctx.ticks.slice(-window);

  // Build virtual W/L sequence
  const outcomes: boolean[] = [];
  for (let i = 0; i < recentTicks.length; i++) {
    const tick = recentTicks[i];
    const prevPrice = i > 0 ? recentTicks[i - 1].price : undefined;
    outcomes.push(isVirtualWin(direction, tick.digit, tick.price, prevPrice, config));
  }

  // Count transitions (W→L or L→W)
  let transitions = 0;
  for (let i = 1; i < outcomes.length; i++) {
    if (outcomes[i] !== outcomes[i - 1]) {
      transitions++;
    }
  }

  const passed = transitions >= seqMin;

  const reason = passed
    ? `av03: ${transitions} transitions in ${window} ticks (>= ${seqMin}) — PASS`
    : `av03: ${transitions} transitions in ${window} ticks (< ${seqMin}) — FAIL`;

  return { filterId: "av03", passed, reason, bypassed: false };
});
