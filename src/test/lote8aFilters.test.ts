import { describe, it, expect } from "vitest";
import type { TickPipelineContext } from "../../worker/src/execution/strategyEngine/tickProcessor";
import type { Tick } from "../../worker/src/infra/circularBuffer";

import "../../worker/src/filters/impl/av03";
import "../../worker/src/filters/impl/av05";
import "../../worker/src/filters/impl/dg13";

import { evaluateFilters } from "../../worker/src/filters/filterEngine";
import { makeTradeDecision } from "../../worker/src/execution/strategyEngine/decisionEngine";

function makeTick(price: number, digit: number): Tick {
  return { price, digit, timestamp: Date.now() };
}

function makeCtx(overrides: Partial<TickPipelineContext>): TickPipelineContext {
  return {
    tick: { price: 100, digit: 0, timestamp: Date.now() },
    ticks: [],
    prices: [],
    digits: [],
    tradeType: "",
    direction: "CALL",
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

// ── av03 — Ciclos Win/Loss ──

describe("av03 — Ciclos Win/Loss", () => {
  it("PASS: high alternation (W-L-W-L-W-L)", () => {
    // Rise/Fall with alternating prices → alternating virtual wins/losses
    const ticks = [
      makeTick(100, 0), makeTick(101, 1), makeTick(100, 0),
      makeTick(101, 1), makeTick(100, 0), makeTick(101, 1),
      makeTick(100, 0), makeTick(101, 1),
    ];
    const ctx = makeCtx({ ticks, direction: "CALL" }); // CALL = win when price rises
    const r = evalSingle("av03", ctx, { janelaAnalise: 8, sequenciaMin: 3 });
    expect(r.passed).toBe(true);
    expect(r.reason).toContain("transitions");
    expect(r.suggestedDirection).toBeUndefined();
  });

  it("FAIL: no alternation (all wins)", () => {
    // Steadily rising → all virtual wins for CALL
    const ticks = Array.from({ length: 8 }, (_, i) => makeTick(100 + i, i % 10));
    const ctx = makeCtx({ ticks, direction: "CALL" });
    const r = evalSingle("av03", ctx, { janelaAnalise: 8, sequenciaMin: 3 });
    expect(r.passed).toBe(false);
  });

  it("FAIL: insufficient data", () => {
    const ticks = [makeTick(100, 0), makeTick(101, 1)];
    const ctx = makeCtx({ ticks, direction: "CALL" });
    const r = evalSingle("av03", ctx, { janelaAnalise: 2, sequenciaMin: 1 });
    expect(r.passed).toBe(false);
    expect(r.reason).toContain("insufficient");
  });
});

// ── av05 — Grupo Vencedor/Perdedor ──

describe("av05 — Grupo Vencedor/Perdedor", () => {
  it("PASS: group dominates", () => {
    // Group [0,1,2] appears 8/10 = 80%
    const digits = [0, 1, 2, 0, 1, 2, 0, 1, 5, 9];
    const ctx = makeCtx({ digits });
    const r = evalSingle("av05", ctx, { grupoDigitos: "0,1,2", janelaAnalise: 10, limiar: 60 });
    expect(r.passed).toBe(true);
    expect(r.reason).toContain("80.0%");
    expect(r.suggestedDirection).toBeUndefined();
  });

  it("FAIL: group below threshold", () => {
    const digits = [5, 6, 7, 8, 9, 5, 6, 7, 0, 1];
    const ctx = makeCtx({ digits });
    const r = evalSingle("av05", ctx, { grupoDigitos: "0,1,2", janelaAnalise: 10, limiar: 50 });
    expect(r.passed).toBe(false);
  });

  it("FAIL: no group configured", () => {
    const ctx = makeCtx({ digits: [1, 2, 3, 4, 5] });
    const r = evalSingle("av05", ctx, { janelaAnalise: 5, limiar: 50 });
    expect(r.passed).toBe(false);
    expect(r.reason).toContain("no group");
  });

  it("FAIL: insufficient data", () => {
    const ctx = makeCtx({ digits: [1, 2] });
    const r = evalSingle("av05", ctx, { grupoDigitos: "1,2", janelaAnalise: 5, limiar: 50 });
    expect(r.passed).toBe(false);
    expect(r.reason).toContain("insufficient");
  });
});

// ── dg13 — Dígito Retorna à Posição ──

describe("dg13 — Dígito Retorna à Posição", () => {
  it("PASS: digit repeats at modular position", () => {
    // Window = 5, digit 3 at position 0 and position 5 (now)
    const digits = [3, 1, 2, 4, 5, 3]; // digits[0]=3, digits[5]=3, window=5
    const ctx = makeCtx({ digits });
    const r = evalSingle("dg13", ctx, { digitoAlvo: "3", janelaAnalise: 5 });
    expect(r.passed).toBe(true);
    expect(r.suggestedDigit).toBe(3);
    expect(r.reason).toContain("returned");
  });

  it("FAIL: digit doesn't match at modular position", () => {
    const digits = [7, 1, 2, 4, 5, 3]; // digits[0]=7, digits[5]=3, no match
    const ctx = makeCtx({ digits });
    const r = evalSingle("dg13", ctx, { digitoAlvo: "3", janelaAnalise: 5 });
    expect(r.passed).toBe(false);
    expect(r.suggestedDigit).toBeUndefined();
  });

  it("FAIL: current digit not in targets", () => {
    const digits = [3, 1, 2, 4, 5, 9];
    const ctx = makeCtx({ digits });
    const r = evalSingle("dg13", ctx, { digitoAlvo: "3", janelaAnalise: 5 });
    expect(r.passed).toBe(false);
    expect(r.reason).toContain("not in targets");
  });

  it("FAIL: insufficient data", () => {
    const ctx = makeCtx({ digits: [3, 1, 2] });
    const r = evalSingle("dg13", ctx, { digitoAlvo: "3", janelaAnalise: 5 });
    expect(r.passed).toBe(false);
    expect(r.reason).toContain("insufficient");
  });

  it("edge: multiple targets, match on one", () => {
    const digits = [5, 1, 2, 4, 3, 5]; // digit 5 at pos 0 and pos 5
    const ctx = makeCtx({ digits });
    const r = evalSingle("dg13", ctx, { digitoAlvo: "3,5", janelaAnalise: 5 });
    expect(r.passed).toBe(true);
    expect(r.suggestedDigit).toBe(5);
  });
});

// ── Integration: dg13 suggestedDigit → decisionEngine ──

describe("Sub-lote A + decisionEngine integration", () => {
  it("dg13 suggestedDigit flows to decision", () => {
    const digits = [3, 1, 2, 4, 5, 3];
    const ctx = makeCtx({
      digits,
      direction: "DIGITOVER",
      activeFilterIds: ["dg13"],
      filtersConfig: { dg13: { digitoAlvo: "3", janelaAnalise: 5, decisaoCompra: "Herdar" } },
    });
    const results = evaluateFilters(ctx);
    expect(results[0].passed).toBe(true);
    expect(results[0].suggestedDigit).toBe(3);

    const decision = makeTradeDecision(results, ctx);
    expect(decision.shouldTrade).toBe(true);
  });
});
