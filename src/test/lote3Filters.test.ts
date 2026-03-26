import { describe, it, expect } from "vitest";
import type { TickPipelineContext } from "../../worker/src/execution/strategyEngine/tickProcessor";

// Register filters
import "../../worker/src/filters/impl/dg14";
import "../../worker/src/filters/impl/dg15";
import "../../worker/src/filters/impl/dg17";
import "../../worker/src/filters/impl/dg18";
import "../../worker/src/filters/impl/dg19";

import { evaluateFilters } from "../../worker/src/filters/filterEngine";
import { makeTradeDecision } from "../../worker/src/execution/strategyEngine/decisionEngine";

function makeCtx(overrides: Partial<TickPipelineContext>): TickPipelineContext {
  return {
    tick: { price: 1.23456, digit: 6, timestamp: Date.now() },
    ticks: [],
    prices: [],
    digits: [],
    tradeType: "",
    direction: "",
    strategyConfig: {},
    filtersConfig: {},
    filtersPct: 100,
    activeFilterIds: [],
    tradingMode: "normal",
    ...overrides,
  };
}

function evalSingle(filterId: string, ctx: TickPipelineContext, config: Record<string, unknown>) {
  const fullCtx: TickPipelineContext = {
    ...ctx,
    activeFilterIds: [filterId],
    filtersConfig: { [filterId]: config },
  };
  return evaluateFilters(fullCtx)[0];
}

// ── dg14 — Dígito Atrasado ──

describe("dg14 — Dígito Atrasado", () => {
  it("PASS: target digit is overdue", () => {
    // 20 digits, digit 7 appears 0 times → expected 2, delay = 2
    const digits = [0, 1, 2, 3, 4, 5, 6, 8, 9, 0, 1, 2, 3, 4, 5, 6, 8, 9, 0, 1];
    const ctx = makeCtx({ digits });
    const r = evalSingle("dg14", ctx, { digitoAlvo: "7", janelaAnalise: 20, limiar: 2 });
    expect(r.passed).toBe(true);
    expect(r.suggestedDigit).toBe(7);
    expect(r.reason).toContain("PASS");
  });

  it("FAIL: target digit is not overdue enough", () => {
    // 10 digits, digit 7 appears 1 time → expected 1, delay = 0
    const digits = [7, 1, 2, 3, 4, 5, 6, 8, 9, 0];
    const ctx = makeCtx({ digits });
    const r = evalSingle("dg14", ctx, { digitoAlvo: "7", janelaAnalise: 10, limiar: 1 });
    expect(r.passed).toBe(false);
  });

  it("FAIL: insufficient data", () => {
    const ctx = makeCtx({ digits: [1, 2, 3] });
    const r = evalSingle("dg14", ctx, { digitoAlvo: "7", limiar: 2 });
    expect(r.passed).toBe(false);
    expect(r.reason).toContain("insufficient");
  });

  it("picks most overdue from multiple targets", () => {
    // digit 7 = 0 times, digit 8 = 1 time in 20 ticks
    const digits = [0, 1, 2, 3, 4, 5, 6, 8, 9, 0, 1, 2, 3, 4, 5, 6, 9, 0, 1, 2];
    const ctx = makeCtx({ digits });
    const r = evalSingle("dg14", ctx, { digitoAlvo: "7,8", janelaAnalise: 20, limiar: 1 });
    expect(r.passed).toBe(true);
    expect(r.suggestedDigit).toBe(7); // 7 is more overdue
  });
});

// ── dg15 — Dígito Esperado ──

describe("dg15 — Dígito Esperado", () => {
  it("PASS: one digit clearly underrepresented", () => {
    // 20 digits, digit 5 appears 0 times
    const digits = [0, 1, 2, 3, 4, 6, 7, 8, 9, 0, 1, 2, 3, 4, 6, 7, 8, 9, 0, 1];
    const ctx = makeCtx({ digits });
    const r = evalSingle("dg15", ctx, { janelaAnalise: 20 });
    expect(r.passed).toBe(true);
    expect(r.suggestedDigit).toBe(5);
  });

  it("FAIL: distribution is uniform", () => {
    // Each digit appears exactly once
    const digits = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
    const ctx = makeCtx({ digits });
    const r = evalSingle("dg15", ctx, { janelaAnalise: 10 });
    expect(r.passed).toBe(false); // gap = 0
  });

  it("FAIL: insufficient data", () => {
    const ctx = makeCtx({ digits: [1, 2, 3, 4, 5] });
    const r = evalSingle("dg15", ctx, { janelaAnalise: 5 });
    expect(r.passed).toBe(false);
    expect(r.reason).toContain("insufficient");
  });
});

// ── dg17 — Distribuição de Dígitos ──

describe("dg17 — Distribuição de Dígitos", () => {
  it("PASS: highly skewed distribution", () => {
    // All same digit → chi² will be very high
    const digits = [5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5];
    const ctx = makeCtx({ digits });
    const r = evalSingle("dg17", ctx, { janelaAnalise: 20 });
    expect(r.passed).toBe(true);
    expect(r.reason).toContain("non-uniform");
  });

  it("FAIL: uniform distribution", () => {
    // Each digit appears exactly twice
    const digits = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
    const ctx = makeCtx({ digits });
    const r = evalSingle("dg17", ctx, { janelaAnalise: 20 });
    expect(r.passed).toBe(false);
    expect(r.reason).toContain("near-uniform");
  });

  it("FAIL: insufficient data", () => {
    const ctx = makeCtx({ digits: [1, 2, 3] });
    const r = evalSingle("dg17", ctx, { janelaAnalise: 3 });
    expect(r.passed).toBe(false);
  });

  it("PASS: moderate skew with lower threshold", () => {
    // 3 appears 5 times in 15 ticks, expected=1.5, chi² contribution from 3 ≈ 8.17
    // Total chi² ≈ 12+. Use threshold 8 to ensure PASS.
    const digits = [3, 3, 3, 3, 3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 0];
    const ctx = makeCtx({ digits });
    const r = evalSingle("dg17", ctx, { janelaAnalise: 15, limiar: 8 });
    expect(r.passed).toBe(true);
  });
});

// ── dg18 — Ranking de Dígitos ──

describe("dg18 — Ranking de Dígitos", () => {
  it("PASS: clear leader in ranking", () => {
    // digit 3 appears 5 times, next best appears 2 times
    const digits = [3, 3, 3, 3, 3, 1, 1, 2, 4, 5, 6, 7, 8, 9, 0];
    const ctx = makeCtx({ digits });
    const r = evalSingle("dg18", ctx, { janelaAnalise: 15, limiar: 2 });
    expect(r.passed).toBe(true);
    expect(r.suggestedDigit).toBe(3);
    expect(r.reason).toContain("leads");
  });

  it("FAIL: no clear leader", () => {
    // uniform distribution
    const digits = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
    const ctx = makeCtx({ digits });
    const r = evalSingle("dg18", ctx, { janelaAnalise: 20, limiar: 2 });
    expect(r.passed).toBe(false);
  });

  it("FAIL: insufficient data", () => {
    const ctx = makeCtx({ digits: [1, 2, 3] });
    const r = evalSingle("dg18", ctx, { janelaAnalise: 3 });
    expect(r.passed).toBe(false);
  });

  it("PASS: gap exactly at threshold", () => {
    // digit 0 appears 3x, digit 1 appears 1x, gap = 2
    const digits = [0, 0, 0, 1, 2, 3, 4, 5, 6, 7];
    const ctx = makeCtx({ digits });
    const r = evalSingle("dg18", ctx, { janelaAnalise: 10, limiar: 2 });
    expect(r.passed).toBe(true);
    expect(r.suggestedDigit).toBe(0);
  });
});

// ── dg19 — Entropia dos Dígitos ──

describe("dg19 — Entropia dos Dígitos", () => {
  it("PASS: low entropy (predictable)", () => {
    // All same digit → entropy = 0
    const digits = Array(20).fill(5);
    const ctx = makeCtx({ digits });
    const r = evalSingle("dg19", ctx, { janelaAnalise: 20, limiar: 1.0 });
    expect(r.passed).toBe(true);
    expect(r.reason).toContain("predictable");
  });

  it("FAIL: high entropy (random)", () => {
    // Uniform distribution → entropy ≈ 3.322
    const digits = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
    const ctx = makeCtx({ digits });
    const r = evalSingle("dg19", ctx, { janelaAnalise: 20, limiar: 3.0 });
    expect(r.passed).toBe(false);
    expect(r.reason).toContain("too random");
  });

  it("PASS: moderate entropy below threshold", () => {
    // Mostly 5s with some variety → moderate entropy
    const digits = [5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 1, 2, 3, 4, 6, 7, 8];
    const ctx = makeCtx({ digits });
    const r = evalSingle("dg19", ctx, { janelaAnalise: 20, limiar: 2.5 });
    expect(r.passed).toBe(true);
  });

  it("FAIL: insufficient data", () => {
    const ctx = makeCtx({ digits: [1, 2, 3, 4, 5] });
    const r = evalSingle("dg19", ctx, { janelaAnalise: 5, limiar: 3.0 });
    expect(r.passed).toBe(false);
    expect(r.reason).toContain("insufficient");
  });
});

// ═══════════════════════════════════════════════════════════════
// Integration: suggestedDigit → makeTradeDecision().resolvedDigit
// ═══════════════════════════════════════════════════════════════

describe("suggestedDigit → makeTradeDecision integration", () => {
  // Helper: digits where digit 7 never appears (20 ticks)
  const digitsNo7 = [0, 1, 2, 3, 4, 5, 6, 8, 9, 0, 1, 2, 3, 4, 5, 6, 8, 9, 0, 1];

  // Helper: digits where digit 5 never appears (20 ticks)
  const digitsNo5 = [0, 1, 2, 3, 4, 6, 7, 8, 9, 0, 1, 2, 3, 4, 6, 7, 8, 9, 0, 1];

  // Helper: digit 3 dominates (20 ticks)
  const digitsRanked = [3, 3, 3, 3, 3, 3, 3, 1, 1, 2, 4, 5, 6, 7, 8, 9, 0, 0, 0, 1];

  function makeIntCtx(overrides: Partial<TickPipelineContext>): TickPipelineContext {
    return {
      tick: { price: 1.23456, digit: 6, timestamp: Date.now() },
      ticks: [],
      prices: [],
      digits: [],
      tradeType: "",
      direction: "DIGITMATCH",
      strategyConfig: {},
      filtersConfig: {},
      filtersPct: 100,
      activeFilterIds: [],
      tradingMode: "normal",
      ...overrides,
    };
  }

  // ── 1. dg14 → resolvedDigit ──
  it("dg14 PASS → resolvedDigit = overdue digit", () => {
    const ctx = makeIntCtx({
      digits: digitsNo7,
      activeFilterIds: ["dg14"],
      filtersConfig: { dg14: { digitoAlvo: "7", janelaAnalise: 20, limiar: 2 } },
    });
    const filterResults = evaluateFilters(ctx);
    const decision = makeTradeDecision(filterResults, ctx);

    expect(decision.shouldTrade).toBe(true);
    expect(decision.resolvedDigit).toBe(7);
  });

  // ── 2. dg15 → resolvedDigit ──
  it("dg15 PASS → resolvedDigit = least frequent digit", () => {
    const ctx = makeIntCtx({
      digits: digitsNo5,
      activeFilterIds: ["dg15"],
      filtersConfig: { dg15: { janelaAnalise: 20 } },
    });
    const filterResults = evaluateFilters(ctx);
    const decision = makeTradeDecision(filterResults, ctx);

    expect(decision.shouldTrade).toBe(true);
    expect(decision.resolvedDigit).toBe(5);
  });

  // ── 3. dg18 → resolvedDigit ──
  it("dg18 PASS → resolvedDigit = top-ranked digit", () => {
    const ctx = makeIntCtx({
      digits: digitsRanked,
      activeFilterIds: ["dg18"],
      filtersConfig: { dg18: { janelaAnalise: 20, limiar: 2 } },
    });
    const filterResults = evaluateFilters(ctx);
    const decision = makeTradeDecision(filterResults, ctx);

    expect(decision.shouldTrade).toBe(true);
    expect(decision.resolvedDigit).toBe(3);
  });

  // ── 4. FAIL → resolvedDigit = null ──
  it("dg14 FAIL → resolvedDigit = null", () => {
    // digit 7 appears 1x in 10 ticks → expected 1, delay 0 < limiar 2
    const digits = [7, 1, 2, 3, 4, 5, 6, 8, 9, 0];
    const ctx = makeIntCtx({
      digits,
      activeFilterIds: ["dg14"],
      filtersConfig: { dg14: { digitoAlvo: "7", janelaAnalise: 10, limiar: 2 } },
    });
    const filterResults = evaluateFilters(ctx);
    const decision = makeTradeDecision(filterResults, ctx);

    expect(decision.shouldTrade).toBe(false);
    expect(decision.resolvedDigit).toBeNull();
  });

  // ── 5. First-match: dg14 before dg15 ──
  it("first-match: dg14 listed first wins over dg15", () => {
    // Both will pass: dg14 suggests 7 (overdue), dg15 suggests 5 (least frequent)
    // Use digits where BOTH 7 and 5 are absent so both filters pass
    const digits = [0, 1, 2, 3, 4, 6, 8, 9, 0, 1, 2, 3, 4, 6, 8, 9, 0, 1, 2, 3];
    const ctx = makeIntCtx({
      digits,
      activeFilterIds: ["dg14", "dg15"],
      filtersConfig: {
        dg14: { digitoAlvo: "7", janelaAnalise: 20, limiar: 2 },
        dg15: { janelaAnalise: 20 },
      },
    });
    const filterResults = evaluateFilters(ctx);
    const decision = makeTradeDecision(filterResults, ctx);

    expect(decision.shouldTrade).toBe(true);
    // dg14 is first in activeFilterIds → its suggestedDigit (7) wins
    expect(decision.resolvedDigit).toBe(7);
  });

  it("first-match: dg15 listed first wins over dg14", () => {
    // Same data, reversed order
    const digits = [0, 1, 2, 3, 4, 6, 8, 9, 0, 1, 2, 3, 4, 6, 8, 9, 0, 1, 2, 3];
    const ctx = makeIntCtx({
      digits,
      activeFilterIds: ["dg15", "dg14"],
      filtersConfig: {
        dg14: { digitoAlvo: "7", janelaAnalise: 20, limiar: 2 },
        dg15: { janelaAnalise: 20 },
      },
    });
    const filterResults = evaluateFilters(ctx);
    const decision = makeTradeDecision(filterResults, ctx);

    expect(decision.shouldTrade).toBe(true);
    // dg15 is first → its suggestedDigit wins (5 or 7 — whichever is least frequent globally)
    // Both 5 and 7 have 0 occurrences; dg15 picks the lowest digit number with 0 count = 5
    expect(decision.resolvedDigit).toBe(5);
  });
});
