import { describe, it, expect } from "vitest";
import type { TickPipelineContext } from "../../worker/src/execution/strategyEngine/tickProcessor";

import "../../worker/src/filters/impl/in01";
import "../../worker/src/filters/impl/in02";
import "../../worker/src/filters/impl/in04";
import "../../worker/src/filters/impl/in11";

import { evaluateFilters } from "../../worker/src/filters/filterEngine";
import { makeTradeDecision } from "../../worker/src/execution/strategyEngine/decisionEngine";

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

// ── in01 — Momentum de Preço ──

describe("in01 — Momentum de Preço", () => {
  it("PASS: positive momentum above threshold", () => {
    // 11 prices, rising by 1 each → momentum(10) = 10
    const prices = Array.from({ length: 11 }, (_, i) => 100 + i);
    const ctx = makeCtx({ prices });
    const r = evalSingle("in01", ctx, { periodo: 10, operador: ">=", limiar: 5 });
    expect(r.passed).toBe(true);
    expect(r.suggestedDirection).toBe("CALL");
    expect(r.reason).toContain("PASS");
  });

  it("PASS: negative momentum with <= operator", () => {
    // 11 prices, falling
    const prices = Array.from({ length: 11 }, (_, i) => 110 - i);
    const ctx = makeCtx({ prices });
    const r = evalSingle("in01", ctx, { periodo: 10, operador: "<=", limiar: -5 });
    expect(r.passed).toBe(true);
    expect(r.suggestedDirection).toBe("PUT");
  });

  it("FAIL: momentum below threshold", () => {
    const prices = Array.from({ length: 11 }, (_, i) => 100 + i * 0.1);
    const ctx = makeCtx({ prices });
    const r = evalSingle("in01", ctx, { periodo: 10, operador: ">=", limiar: 5 });
    expect(r.passed).toBe(false);
  });

  it("FAIL: insufficient data", () => {
    const ctx = makeCtx({ prices: [100, 101, 102] });
    const r = evalSingle("in01", ctx, { periodo: 10 });
    expect(r.passed).toBe(false);
    expect(r.reason).toContain("insufficient");
  });
});

// ── in02 — Preço vs Média Móvel ──

describe("in02 — Preço vs Média Móvel", () => {
  it("PASS: price above SMA → CALL", () => {
    // Rising prices, last price well above SMA
    const prices = [100, 101, 102, 103, 104, 105, 106, 107, 108, 120];
    const ctx = makeCtx({ prices });
    const r = evalSingle("in02", ctx, { periodo: 10 });
    expect(r.passed).toBe(true);
    expect(r.suggestedDirection).toBe("CALL");
  });

  it("PASS: price below SMA → PUT", () => {
    // Last price much lower than average
    const prices = [100, 101, 102, 103, 104, 105, 106, 107, 108, 80];
    const ctx = makeCtx({ prices });
    const r = evalSingle("in02", ctx, { periodo: 10 });
    expect(r.passed).toBe(true);
    expect(r.suggestedDirection).toBe("PUT");
  });

  it("FAIL: insufficient data", () => {
    const ctx = makeCtx({ prices: [100, 101] });
    const r = evalSingle("in02", ctx, { periodo: 14 });
    expect(r.passed).toBe(false);
    expect(r.reason).toContain("insufficient");
  });
});

// ── in04 — Inclinação da Média Móvel ──

describe("in04 — Inclinação da Média Móvel", () => {
  it("PASS: positive slope → CALL", () => {
    // Steadily rising prices → SMA slope > 0
    const prices = Array.from({ length: 15 }, (_, i) => 100 + i);
    const ctx = makeCtx({ prices });
    const r = evalSingle("in04", ctx, { periodo: 14, operador: ">=", limiar: 0 });
    expect(r.passed).toBe(true);
    expect(r.suggestedDirection).toBe("CALL");
  });

  it("PASS: negative slope → PUT", () => {
    // Steadily falling prices
    const prices = Array.from({ length: 15 }, (_, i) => 114 - i);
    const ctx = makeCtx({ prices });
    const r = evalSingle("in04", ctx, { periodo: 14, operador: "<=", limiar: 0 });
    expect(r.passed).toBe(true);
    expect(r.suggestedDirection).toBe("PUT");
  });

  it("FAIL: slope not meeting threshold", () => {
    // Flat prices → slope ≈ 0
    const prices = Array.from({ length: 15 }, () => 100);
    const ctx = makeCtx({ prices });
    const r = evalSingle("in04", ctx, { periodo: 14, operador: ">=", limiar: 1 });
    expect(r.passed).toBe(false);
  });

  it("FAIL: insufficient data", () => {
    const ctx = makeCtx({ prices: [100, 101, 102] });
    const r = evalSingle("in04", ctx, { periodo: 14 });
    expect(r.passed).toBe(false);
    expect(r.reason).toContain("insufficient");
  });
});

// ── in11 — Volatilidade Instantânea ──

describe("in11 — Volatilidade Instantânea", () => {
  it("PASS: high volatility above threshold", () => {
    // Wild swings
    const prices = [100, 110, 90, 115, 85, 120, 80, 125, 75, 130];
    const ctx = makeCtx({ prices });
    const r = evalSingle("in11", ctx, { janelaAnalise: 10, operador: ">=", limiar: 5 });
    expect(r.passed).toBe(true);
    expect(r.suggestedDirection).toBeUndefined(); // no direction for volatility
  });

  it("FAIL: low volatility below threshold", () => {
    // Flat prices → stdDev ≈ 0
    const prices = Array.from({ length: 10 }, () => 100);
    const ctx = makeCtx({ prices });
    const r = evalSingle("in11", ctx, { janelaAnalise: 10, operador: ">=", limiar: 1 });
    expect(r.passed).toBe(false);
  });

  it("PASS: low volatility with <= operator", () => {
    const prices = Array.from({ length: 10 }, () => 100);
    const ctx = makeCtx({ prices });
    const r = evalSingle("in11", ctx, { janelaAnalise: 10, operador: "<=", limiar: 1 });
    expect(r.passed).toBe(true);
  });

  it("FAIL: insufficient data", () => {
    const ctx = makeCtx({ prices: [100, 101] });
    const r = evalSingle("in11", ctx, { janelaAnalise: 10 });
    expect(r.passed).toBe(false);
    expect(r.reason).toContain("insufficient");
  });
});

// ── Integration: suggestedDirection → makeTradeDecision ──

describe("Lote 5 + decisionEngine integration", () => {
  it("in01 CALL direction via decisaoCompra=Ambos", () => {
    const prices = Array.from({ length: 11 }, (_, i) => 100 + i);
    const ctx = makeCtx({
      prices,
      direction: "",
      activeFilterIds: ["in01"],
      filtersConfig: { in01: { periodo: 10, operador: ">=", limiar: 5, decisaoCompra: "Ambos" } },
    });
    const results = evaluateFilters(ctx);
    const decision = makeTradeDecision(results, ctx);
    expect(decision.shouldTrade).toBe(true);
    expect(decision.resolvedDirection).toBe("CALL");
  });

  it("in02 PUT direction via decisaoCompra=Ambos", () => {
    const prices = [100, 101, 102, 103, 104, 105, 106, 107, 108, 80];
    const ctx = makeCtx({
      prices,
      direction: "",
      activeFilterIds: ["in02"],
      filtersConfig: { in02: { periodo: 10, decisaoCompra: "Ambos" } },
    });
    const results = evaluateFilters(ctx);
    const decision = makeTradeDecision(results, ctx);
    expect(decision.shouldTrade).toBe(true);
    expect(decision.resolvedDirection).toBe("PUT");
  });

  it("in04 CALL direction via decisaoCompra=Ambos", () => {
    const prices = Array.from({ length: 15 }, (_, i) => 100 + i);
    const ctx = makeCtx({
      prices,
      direction: "",
      activeFilterIds: ["in04"],
      filtersConfig: { in04: { periodo: 14, operador: ">=", limiar: 0, decisaoCompra: "Ambos" } },
    });
    const results = evaluateFilters(ctx);
    const decision = makeTradeDecision(results, ctx);
    expect(decision.shouldTrade).toBe(true);
    expect(decision.resolvedDirection).toBe("CALL");
  });

  it("in11 has no direction — uses strategy fallback", () => {
    const prices = [100, 110, 90, 115, 85, 120, 80, 125, 75, 130];
    const ctx = makeCtx({
      prices,
      direction: "CALL",
      activeFilterIds: ["in11"],
      filtersConfig: { in11: { janelaAnalise: 10, operador: ">=", limiar: 5 } },
    });
    const results = evaluateFilters(ctx);
    const decision = makeTradeDecision(results, ctx);
    expect(decision.shouldTrade).toBe(true);
    expect(decision.resolvedDirection).toBe("CALL"); // from strategy, not filter
  });
});
