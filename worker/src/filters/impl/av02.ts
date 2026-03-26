/**
 * av02 — Loss Virtual
 *
 * Counts how many ticks in the window would have been LOSSES,
 * then compares loss count against frequency using the operator.
 *
 * Config fields: janelaAnalise, operador, frequencia, decisaoCompra
 * Required ticks: 0 (registry), but needs window >= 2
 */
import { registerFilter } from "../filterEngine";
import type { FilterResult } from "../types";
import type { TickPipelineContext } from "../../execution/strategyEngine/tickProcessor";
import { compare, isVirtualWin } from "../utils";

registerFilter("av02", (ctx: TickPipelineContext, config: Record<string, unknown>): FilterResult => {
  const rawWindow = Number(config.janelaAnalise) || 20;
  const window = Math.min(Math.max(rawWindow, 2), ctx.ticks.length);
  const operator = String(config.operador || ">=");
  const threshold = Number(config.frequencia) || 1;
  const direction = ctx.direction || "";

  if (window < 2) {
    return { filterId: "av02", passed: false, reason: "av02: insufficient data for window", bypassed: false };
  }

  const recentTicks = ctx.ticks.slice(-window);
  let lossCount = 0;

  for (let i = 0; i < recentTicks.length; i++) {
    const tick = recentTicks[i];
    const prevPrice = i > 0 ? recentTicks[i - 1].price : undefined;
    if (!isVirtualWin(direction, tick.digit, tick.price, prevPrice, config)) {
      lossCount++;
    }
  }

  const passed = compare(operator, lossCount, threshold);
  const reason = passed
    ? `av02: ${lossCount} virtual losses in last ${window} ticks (${operator} ${threshold}) — PASS`
    : `av02: ${lossCount} virtual losses in last ${window} ticks (${operator} ${threshold}) — FAIL`;

  return { filterId: "av02", passed, reason, bypassed: false };
});
