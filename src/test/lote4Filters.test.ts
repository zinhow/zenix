import { describe, it, expect } from "vitest";
import type { TickPipelineContext } from "../../worker/src/execution/strategyEngine/tickProcessor";

import "../../worker/src/filters/impl/dg21";
import "../../worker/src/filters/impl/av04";
import "../../worker/src/filters/impl/dg12";

import { evaluateFilters } from "../../worker/src/filters/filterEngine";
import { makeTradeDecision } from "../../worker/src/execution/strategyEngine/decisionEngine";

function makeCtx(overrides: Partial<TickPipelineContext>): TickPipelineContext {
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

function evalSingle(filterId: string, ctx: TickPipelineContext, config: Record<string, unknown>) {
  const fullCtx: TickPipelineContext = {
    ...ctx,
    activeFilterIds: [filterId],
    filtersConfig: { [filterId]: config },
  };
  return evaluateFilters(fullCtx)[0];
}

// ── dg21 — Catálogo de Dígitos ──

describe("dg21 — Catálogo de Dígitos", () => {
  it("PASS: current digit is in group", () => {
    const digits = [0, 1, 2, 3, 4, 5, 6, 7, 8, 3]; // last = 3
    const ctx = makeCtx({ digits });
    const r = evalSingle("dg21", ctx, { grupoDigitos: "3,7,9", janelaAnalise: 10 });
    expect(r.passed).toBe(true);
    expect(r.suggestedDigit).toBe(3);
    expect(r.reason).toContain("PASS");
  });

  it("FAIL: current digit not in group", () => {
    const digits = [0, 1, 2, 3, 4, 5, 6, 7, 8, 4]; // last = 4
    const ctx = makeCtx({ digits });
    const r = evalSingle("dg21", ctx, { grupoDigitos: "3,7,9", janelaAnalise: 10 });
    expect(r.passed).toBe(false);
  });

  it("FAIL: no group configured", () => {
    const ctx = makeCtx({ digits: [1, 2, 3, 4, 5, 6, 7, 8, 9, 0] });
    const r = evalSingle("dg21", ctx, { janelaAnalise: 10 });
    expect(r.passed).toBe(false);
    expect(r.reason).toContain("no group");
  });

  it("FAIL: insufficient data", () => {
    const ctx = makeCtx({ digits: [1, 2, 3] });
    const r = evalSingle("dg21", ctx, { grupoDigitos: "1,2", janelaAnalise: 3 });
    expect(r.passed).toBe(false);
    expect(r.reason).toContain("insufficient");
  });
});

// ── av04 — Condição de Grupo de Dígitos ──

describe("av04 — Condição de Grupo de Dígitos", () => {
  it("PASS: group frequency meets threshold", () => {
    // group [0,1] appears 4 times in 10 ticks
    const digits = [0, 1, 2, 3, 4, 0, 1, 5, 6, 7];
    const ctx = makeCtx({ digits });
    const r = evalSingle("av04", ctx, { grupoDigitos: "0,1", janelaAnalise: 10, operador: ">=", frequencia: 4 });
    expect(r.passed).toBe(true);
    expect(r.reason).toContain("PASS");
  });

  it("FAIL: group frequency below threshold", () => {
    const digits = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
    const ctx = makeCtx({ digits });
    const r = evalSingle("av04", ctx, { grupoDigitos: "0,1", janelaAnalise: 10, operador: ">=", frequencia: 5 });
    expect(r.passed).toBe(false);
  });

  it("PASS: with <= operator", () => {
    const digits = [0, 2, 3, 4, 5, 6, 7, 8, 9, 2]; // group [0] appears 1x
    const ctx = makeCtx({ digits });
    const r = evalSingle("av04", ctx, { grupoDigitos: "0", janelaAnalise: 10, operador: "<=", frequencia: 1 });
    expect(r.passed).toBe(true);
  });

  it("FAIL: no group configured", () => {
    const ctx = makeCtx({ digits: [1, 2, 3, 4, 5, 6, 7, 8, 9, 0] });
    const r = evalSingle("av04", ctx, { janelaAnalise: 10 });
    expect(r.passed).toBe(false);
    expect(r.reason).toContain("no group");
  });

  it("FAIL: insufficient data", () => {
    const ctx = makeCtx({ digits: [1, 2] });
    const r = evalSingle("av04", ctx, { grupoDigitos: "1,2", janelaAnalise: 2 });
    expect(r.passed).toBe(false);
    expect(r.reason).toContain("insufficient");
  });
});

// ── dg12 — Dígito Retorna ──

describe("dg12 — Dígito Retorna", () => {
  it("PASS: digit returns after absence in window", () => {
    // digit 7 absent for 9 ticks, then appears as last
    const digits = [0, 1, 2, 3, 4, 5, 6, 8, 9, 7];
    const ctx = makeCtx({ digits });
    const r = evalSingle("dg12", ctx, { digitoAlvo: "7", janelaAnalise: 10 });
    expect(r.passed).toBe(true);
    expect(r.suggestedDigit).toBe(7);
    expect(r.reason).toContain("returned");
  });

  it("FAIL: digit was already present in window", () => {
    // digit 7 appears at index 1 AND last
    const digits = [0, 7, 2, 3, 4, 5, 6, 8, 9, 7];
    const ctx = makeCtx({ digits });
    const r = evalSingle("dg12", ctx, { digitoAlvo: "7", janelaAnalise: 10 });
    expect(r.passed).toBe(false);
    expect(r.reason).toContain("already present");
  });

  it("FAIL: current digit not in targets", () => {
    const digits = [0, 1, 2, 3, 4, 5, 6, 8, 9, 0];
    const ctx = makeCtx({ digits });
    const r = evalSingle("dg12", ctx, { digitoAlvo: "7", janelaAnalise: 10 });
    expect(r.passed).toBe(false);
    expect(r.reason).toContain("not in targets");
  });

  it("FAIL: insufficient data", () => {
    const ctx = makeCtx({ digits: [7, 1, 2] });
    const r = evalSingle("dg12", ctx, { digitoAlvo: "7", janelaAnalise: 3 });
    expect(r.passed).toBe(false);
    expect(r.reason).toContain("insufficient");
  });

  it("PASS: works with multiple target digits", () => {
    // digit 3 returns, was absent in preceding ticks
    const digits = [0, 1, 2, 4, 5, 6, 7, 8, 9, 3];
    const ctx = makeCtx({ digits });
    const r = evalSingle("dg12", ctx, { digitoAlvo: "3,7", janelaAnalise: 10 });
    expect(r.passed).toBe(true);
    expect(r.suggestedDigit).toBe(3);
  });
});

// ── Integration: dg12 suggestedDigit → makeTradeDecision ──

describe("dg12 + makeTradeDecision integration", () => {
  it("dg12 PASS → resolvedDigit = returning digit", () => {
    const digits = [0, 1, 2, 3, 4, 5, 6, 8, 9, 7];
    const ctx = makeCtx({
      digits,
      activeFilterIds: ["dg12"],
      filtersConfig: { dg12: { digitoAlvo: "7", janelaAnalise: 10 } },
    });
    const filterResults = evaluateFilters(ctx);
    const decision = makeTradeDecision(filterResults, ctx);
    expect(decision.shouldTrade).toBe(true);
    expect(decision.resolvedDigit).toBe(7);
  });
});
