/**
 * dg02 — Sequência de Dígitos
 *
 * Detects sequential patterns in the last digits.
 * Looks for ascending or descending sequences of a minimum length.
 *
 * Config fields: janelaAnalise, sequenciaMin, decisaoCompra
 * Required ticks: 5
 */
import { registerFilter } from "../filterEngine";
import type { FilterResult } from "../types";
import type { TickPipelineContext } from "../../execution/strategyEngine/tickProcessor";

registerFilter("dg02", (ctx: TickPipelineContext, config: Record<string, unknown>): FilterResult => {
  const window = Math.min(Number(config.janelaAnalise) || 20, ctx.digits.length);
  const seqMin = Number(config.sequenciaMin) || 3;

  const recentDigits = ctx.digits.slice(-window);

  if (recentDigits.length < seqMin) {
    return {
      filterId: "dg02",
      passed: false,
      reason: `dg02: not enough digits (${recentDigits.length} < ${seqMin})`,
      bypassed: false,
    };
  }

  // Detect ascending or descending sequences from the end
  let ascLen = 1;
  let descLen = 1;
  let repeatLen = 1;

  for (let i = recentDigits.length - 1; i > 0; i--) {
    const curr = recentDigits[i];
    const prev = recentDigits[i - 1];

    if (curr > prev) {
      ascLen++;
    } else {
      break;
    }
  }

  for (let i = recentDigits.length - 1; i > 0; i--) {
    const curr = recentDigits[i];
    const prev = recentDigits[i - 1];

    if (curr < prev) {
      descLen++;
    } else {
      break;
    }
  }

  // Also detect repeating same digit
  for (let i = recentDigits.length - 1; i > 0; i--) {
    if (recentDigits[i] === recentDigits[i - 1]) {
      repeatLen++;
    } else {
      break;
    }
  }

  const maxSeq = Math.max(ascLen, descLen, repeatLen);
  const passed = maxSeq >= seqMin;

  let pattern = "none";
  if (ascLen >= seqMin) pattern = `ascending(${ascLen})`;
  else if (descLen >= seqMin) pattern = `descending(${descLen})`;
  else if (repeatLen >= seqMin) pattern = `repeating(${repeatLen})`;

  const reason = passed
    ? `dg02: pattern ${pattern} detected in last ${window} ticks (>= ${seqMin}) — PASS`
    : `dg02: max sequence ${maxSeq} in last ${window} ticks (< ${seqMin}) — FAIL`;

  return { filterId: "dg02", passed, reason, bypassed: false };
});
