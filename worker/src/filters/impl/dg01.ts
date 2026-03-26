/**
 * dg01 — Frequência de Dígito (refactored to use shared utils)
 *
 * Config fields: digitoAlvo, janelaAnalise, operador, frequencia, decisaoCompra
 * Required ticks: 5
 */
import { registerFilter } from "../filterEngine";
import type { FilterResult } from "../types";
import type { TickPipelineContext } from "../../execution/strategyEngine/tickProcessor";
import { compare, parseDigitList } from "../utils";

registerFilter("dg01", (ctx: TickPipelineContext, config: Record<string, unknown>): FilterResult => {
  const targetDigits = parseDigitList(config.digitoAlvo);
  const window = Math.min(Number(config.janelaAnalise) || 20, ctx.digits.length);
  const operator = String(config.operador || ">=");
  const threshold = Number(config.frequencia) || 3;

  const recentDigits = ctx.digits.slice(-window);
  const count = recentDigits.filter((d) => targetDigits.includes(d)).length;

  const passed = compare(operator, count, threshold);
  const reason = passed
    ? `dg01: digits ${targetDigits.join(",")} appeared ${count}x in last ${window} ticks (${operator} ${threshold}) — PASS`
    : `dg01: digits ${targetDigits.join(",")} appeared ${count}x in last ${window} ticks (${operator} ${threshold}) — FAIL`;

  return { filterId: "dg01", passed, reason, bypassed: false };
});
