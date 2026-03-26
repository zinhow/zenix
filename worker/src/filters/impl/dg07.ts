/**
 * dg07 — Frequência de Paridade
 *
 * Counts even or odd digits in the analysis window and compares
 * against a threshold. Can suggest DIGITEVEN / DIGITODD.
 *
 * Config fields: janelaAnalise, operador, frequencia, decisaoCompra, paridade ("par"|"impar"|"auto")
 * Required ticks: 2
 */
import { registerFilter } from "../filterEngine";
import type { FilterResult } from "../types";
import type { TickPipelineContext } from "../../execution/strategyEngine/tickProcessor";
import { compare } from "../utils";

registerFilter("dg07", (ctx: TickPipelineContext, config: Record<string, unknown>): FilterResult => {
  const window = Math.min(Number(config.janelaAnalise) || 20, ctx.digits.length);
  const operator = String(config.operador || ">=");
  const threshold = Number(config.frequencia ?? 5);
  const parity = String(config.paridade || "auto").toLowerCase();
  const digits = ctx.digits.slice(-window);

  if (digits.length < 2) {
    return { filterId: "dg07", passed: false, reason: `dg07: insufficient data (${digits.length} < 2)`, bypassed: false };
  }

  const evenCount = digits.filter((d) => d % 2 === 0).length;
  const oddCount = digits.length - evenCount;

  // "auto" = whichever is dominant
  let targetCount: number;
  let label: string;
  let direction: string | undefined;

  if (parity === "impar" || parity === "odd") {
    targetCount = oddCount;
    label = "odd";
    direction = "DIGITODD";
  } else if (parity === "auto") {
    if (evenCount >= oddCount) {
      targetCount = evenCount;
      label = "even";
      direction = "DIGITEVEN";
    } else {
      targetCount = oddCount;
      label = "odd";
      direction = "DIGITODD";
    }
  } else {
    // default: par/even
    targetCount = evenCount;
    label = "even";
    direction = "DIGITEVEN";
  }

  const passed = compare(operator, targetCount, threshold);
  const reason = passed
    ? `dg07: ${targetCount} ${label} digits in ${digits.length} ticks (${operator} ${threshold}) — PASS`
    : `dg07: ${targetCount} ${label} digits in ${digits.length} ticks (not ${operator} ${threshold}) — FAIL`;

  return { filterId: "dg07", passed, reason, bypassed: false, suggestedDirection: passed ? direction : undefined };
});
