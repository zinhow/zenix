/**
 * dg18 — Ranking de Dígitos
 *
 * Ranks digits 0-9 by frequency in the window. PASS when the ranking
 * is "stable" — i.e., the top-ranked digit has a clear lead over the
 * second-ranked digit (frequency gap >= threshold).
 *
 * This signals that certain digits are consistently dominating,
 * making the distribution predictable enough to act on.
 *
 * Config fields: janelaAnalise, decisaoCompra
 * Required ticks: 10
 *
 * Design decision: The frontend description says "ranking está estável"
 * and "sugere entrada baseada no ranking". We implement stability as
 * the gap between #1 and #2 most frequent digits. The suggestedDigit
 * is the most frequent digit (rank #1).
 *
 * No suggestedDirection — digit ranking doesn't map to Over/Under/Even/Odd.
 */
import { registerFilter } from "../filterEngine";
import type { FilterResult } from "../types";
import type { TickPipelineContext } from "../../execution/strategyEngine/tickProcessor";
import { digitDistribution } from "../utils";

registerFilter("dg18", (ctx: TickPipelineContext, config: Record<string, unknown>): FilterResult => {
  const window = Math.min(Number(config.janelaAnalise) || 20, ctx.digits.length);
  const digits = ctx.digits.slice(-window);

  if (digits.length < 10) {
    return { filterId: "dg18", passed: false, reason: `dg18: insufficient data (${digits.length} < 10)`, bypassed: false };
  }

  const dist = digitDistribution(digits);

  // Build sorted ranking
  const ranking: Array<{ digit: number; count: number }> = [];
  for (let d = 0; d <= 9; d++) {
    ranking.push({ digit: d, count: dist.get(d) ?? 0 });
  }
  ranking.sort((a, b) => b.count - a.count);

  const top = ranking[0];
  const second = ranking[1];
  const gap = top.count - second.count;

  // Threshold: top digit must lead by at least 2 occurrences
  const threshold = Number(config.limiar ?? 2);
  const passed = gap >= threshold;

  const reason = passed
    ? `dg18: digit ${top.digit} leads ranking (${top.count}x, gap ${gap} >= ${threshold}) — PASS`
    : `dg18: no clear leader (top ${top.digit}=${top.count}x, gap ${gap} < ${threshold}) — FAIL`;

  return {
    filterId: "dg18",
    passed,
    reason,
    bypassed: false,
    suggestedDigit: passed ? top.digit : undefined,
  };
});
