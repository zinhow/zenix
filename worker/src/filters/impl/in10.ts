/**
 * in10 — Expansão de Volatilidade
 *
 * Detects when current volatility expands beyond a multiple of the
 * average volatility over a longer window.
 *
 * Method:
 *   - recentVol = stdDev of last recentWindow prices (1/4 of window)
 *   - avgVol    = stdDev of full window prices
 *   - PASS when recentVol > avgVol × multiplicador
 *
 * No suggestedDirection — volatility expansion doesn't imply direction.
 *
 * Config fields: janelaAnalise, multiplicador, decisaoCompra
 * Required ticks: 20
 */
import { registerFilter } from "../filterEngine";
import type { FilterResult } from "../types";
import type { TickPipelineContext } from "../../execution/strategyEngine/tickProcessor";
import { stdDev } from "../utils";

registerFilter("in10", (ctx: TickPipelineContext, config: Record<string, unknown>): FilterResult => {
  const window = Number(config.janelaAnalise) || 20;
  const multiplier = Number(config.multiplicador) || 1.5;
  const prices = ctx.prices;

  if (prices.length < window) {
    return { filterId: "in10", passed: false, reason: `in10: insufficient data (${prices.length} < ${window})`, bypassed: false };
  }

  const fullPrices = prices.slice(-window);
  const recentWindow = Math.max(Math.floor(window / 4), 2);
  const recentPrices = prices.slice(-recentWindow);

  const avgVol = stdDev(fullPrices, fullPrices.length);
  const recentVol = stdDev(recentPrices, recentPrices.length);

  // Avoid false positives when there's no volatility at all
  if (avgVol === 0) {
    return { filterId: "in10", passed: false, reason: "in10: base volatility is zero — FAIL", bypassed: false };
  }

  const ratio = recentVol / avgVol;
  const passed = ratio > multiplier;

  const reason = passed
    ? `in10: vol ratio ${ratio.toFixed(4)} > ${multiplier} (recent=${recentVol.toFixed(6)}, avg=${avgVol.toFixed(6)}) — PASS`
    : `in10: vol ratio ${ratio.toFixed(4)} <= ${multiplier} (recent=${recentVol.toFixed(6)}, avg=${avgVol.toFixed(6)}) — FAIL`;

  return { filterId: "in10", passed, reason, bypassed: false };
});
