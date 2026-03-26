/**
 * in03 — Cruzamento de Médias
 *
 * Detects when a short SMA crosses a long SMA.
 * PASS when a crossover happened at the current tick:
 *   - short_now vs long_now differs from short_prev vs long_prev.
 *
 * Front fields use `periodo` for short period and `limiar` for long period.
 *
 * suggestedDirection: CALL on golden cross (short crosses above long),
 *                     PUT on death cross (short crosses below long).
 *
 * Config fields: periodo (short), limiar (long period), decisaoCompra
 * Required ticks: 21
 */
import { registerFilter } from "../filterEngine";
import type { FilterResult } from "../types";
import type { TickPipelineContext } from "../../execution/strategyEngine/tickProcessor";
import { SMA } from "../utils";

registerFilter("in03", (ctx: TickPipelineContext, config: Record<string, unknown>): FilterResult => {
  const shortPeriod = Number(config.periodo) || 9;
  const longPeriod = Number(config.limiar) || 21;
  const prices = ctx.prices;

  if (prices.length < longPeriod + 1) {
    return { filterId: "in03", passed: false, reason: `in03: insufficient data (${prices.length} < ${longPeriod + 1})`, bypassed: false };
  }

  // Current SMAs
  const shortNow = SMA(prices, shortPeriod);
  const longNow = SMA(prices, longPeriod);

  // Previous SMAs (exclude last price)
  const pricesPrev = prices.slice(0, -1);
  const shortPrev = SMA(pricesPrev, shortPeriod);
  const longPrev = SMA(pricesPrev, longPeriod);

  const wasAbove = shortPrev > longPrev;
  const isAbove = shortNow > longNow;
  const crossed = wasAbove !== isAbove;

  const passed = crossed;
  const goldenCross = !wasAbove && isAbove; // short crossed above long

  const reason = passed
    ? `in03: ${goldenCross ? "golden" : "death"} cross — SMA(${shortPeriod})=${shortNow.toFixed(5)} ${isAbove ? ">" : "<"} SMA(${longPeriod})=${longNow.toFixed(5)} — PASS`
    : `in03: no crossover — SMA(${shortPeriod})=${shortNow.toFixed(5)} ${isAbove ? ">" : "<"} SMA(${longPeriod})=${longNow.toFixed(5)} — FAIL`;

  return {
    filterId: "in03",
    passed,
    reason,
    bypassed: false,
    suggestedDirection: passed ? (goldenCross ? "CALL" : "PUT") : undefined,
  };
});
