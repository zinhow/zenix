/**
 * dg21 — Catálogo de Dígitos
 *
 * Evaluates whether a custom group of digits appears in the analysis window.
 * PASS when at least one digit from the group appeared in the last tick
 * (i.e., the current tick's digit is a member of the configured group)
 * AND the group has appeared at least once in the window.
 *
 * This is a gate filter: "is the current digit part of my target group?"
 *
 * Config fields: grupoDigitos, janelaAnalise, decisaoCompra
 * Required ticks: 5
 *
 * No suggestedDirection — group membership doesn't imply a direction.
 * Returns suggestedDigit = current digit when it's in the group.
 */
import { registerFilter } from "../filterEngine";
import type { FilterResult } from "../types";
import type { TickPipelineContext } from "../../execution/strategyEngine/tickProcessor";
import { parseGroupDigits } from "../utils";

registerFilter("dg21", (ctx: TickPipelineContext, config: Record<string, unknown>): FilterResult => {
  const group = parseGroupDigits(config.grupoDigitos);

  if (group.length === 0) {
    return { filterId: "dg21", passed: false, reason: "dg21: no group configured — FAIL", bypassed: false };
  }

  const window = Math.min(Number(config.janelaAnalise) || 20, ctx.digits.length);
  const digits = ctx.digits.slice(-window);

  if (digits.length < 5) {
    return { filterId: "dg21", passed: false, reason: `dg21: insufficient data (${digits.length} < 5)`, bypassed: false };
  }

  const currentDigit = digits[digits.length - 1];
  const isInGroup = group.includes(currentDigit);
  const groupCount = digits.filter(d => group.includes(d)).length;

  const passed = isInGroup;

  const reason = passed
    ? `dg21: digit ${currentDigit} is in group [${group.join(",")}] (${groupCount}/${digits.length} in window) — PASS`
    : `dg21: digit ${currentDigit} not in group [${group.join(",")}] (${groupCount}/${digits.length} in window) — FAIL`;

  return {
    filterId: "dg21",
    passed,
    reason,
    bypassed: false,
    suggestedDigit: passed ? currentDigit : undefined,
  };
});
