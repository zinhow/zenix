/**
 * dg13 — Dígito Retorna à Posição (Modular)
 *
 * Detects when a target digit appears at the current tick AND the same
 * digit appeared exactly `janelaAnalise` ticks ago (same modular position).
 *
 * This is a periodicity detector: the digit repeats at regular intervals.
 *
 * PASS when: currentDigit ∈ targetDigits AND currentDigit === digits[now - window]
 *
 * Returns suggestedDigit = the repeating digit.
 * No suggestedDirection.
 *
 * Config fields: digitoAlvo, janelaAnalise, decisaoCompra
 * Required ticks: 5 (registry), but needs janelaAnalise + 1 in practice
 */
import { registerFilter } from "../filterEngine";
import type { FilterResult } from "../types";
import type { TickPipelineContext } from "../../execution/strategyEngine/tickProcessor";
import { parseDigitList } from "../utils";

registerFilter("dg13", (ctx: TickPipelineContext, config: Record<string, unknown>): FilterResult => {
  const targetDigits = parseDigitList(config.digitoAlvo);
  const window = Number(config.janelaAnalise) || 10;
  const digits = ctx.digits;

  if (digits.length < window + 1) {
    return { filterId: "dg13", passed: false, reason: `dg13: insufficient data (${digits.length} < ${window + 1})`, bypassed: false };
  }

  const currentDigit = digits[digits.length - 1];

  // Current digit must be one of the targets
  if (!targetDigits.includes(currentDigit)) {
    return {
      filterId: "dg13",
      passed: false,
      reason: `dg13: current digit ${currentDigit} not in targets [${targetDigits.join(",")}] — FAIL`,
      bypassed: false,
    };
  }

  // Check if same digit was at the modular position (window ticks ago)
  const pastDigit = digits[digits.length - 1 - window];
  const passed = currentDigit === pastDigit;

  const reason = passed
    ? `dg13: digit ${currentDigit} returned at position -${window} (was ${pastDigit}) — PASS`
    : `dg13: digit ${currentDigit} at position -${window} was ${pastDigit} (no match) — FAIL`;

  return {
    filterId: "dg13",
    passed,
    reason,
    bypassed: false,
    suggestedDigit: passed ? currentDigit : undefined,
  };
});
