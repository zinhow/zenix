import { describe, it, expect } from "vitest";
import type { TickPipelineContext } from "../../worker/src/execution/strategyEngine/tickProcessor";

import "../../worker/src/filters/impl/in09";
import "../../worker/src/filters/impl/in10";
import "../../worker/src/filters/impl/mk01";
import "../../worker/src/filters/impl/mk02";
import "../../worker/src/filters/impl/mk05";
import "../../worker/src/filters/impl/dg13";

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

// ── in09 — Largura das Bandas de Bollinger ──

describe("in09 — Largura Bollinger", () => {
  it("PASS: bandwidth below threshold (squeeze)", () => {
    // Very stable prices → narrow bands → low bandwidth
    const prices = Array.from({ length: 20 }, () => 100 + Math.random() * 0.001);
    const ctx = makeCtx({ prices });
    const r = evalSingle("in09", ctx, { periodo: 20, operador: "<=", limiar: 5 });
    expect(r.passed).toBe(true);
    expect(r.suggestedDirection).toBeUndefined();
  });

  it("FAIL: bandwidth above threshold", () => {
    // High variation → wide bands
    const prices = Array.from({ length: 20 }, (_, i) => 100 + (i % 2 === 0 ? 20 : -20));
    const ctx = makeCtx({ prices });
    const r = evalSingle("in09", ctx, { periodo: 20, operador: "<=", limiar: 0.1 });
    expect(r.passed).toBe(false);
  });

  it("FAIL: insufficient data", () => {
    const ctx = makeCtx({ prices: [100, 101, 102] });
    const r = evalSingle("in09", ctx, { periodo: 20 });
    expect(r.passed).toBe(false);
    expect(r.reason).toContain("insufficient");
  });
});

// ── in10 — Expansão de Volatilidade ──

describe("in10 — Expansão de Volatilidade", () => {
  it("PASS: recent volatility exceeds average × multiplier", () => {
    // 15 stable ticks then 5 wild ticks
    const prices = [
      ...Array.from({ length: 15 }, () => 100),
      110, 90, 120, 80, 130,
    ];
    const ctx = makeCtx({ prices });
    const r = evalSingle("in10", ctx, { janelaAnalise: 20, multiplicador: 1.5 });
    expect(r.passed).toBe(true);
  });

  it("FAIL: stable volatility", () => {
    const prices = Array.from({ length: 20 }, (_, i) => 100 + i * 0.01);
    const ctx = makeCtx({ prices });
    const r = evalSingle("in10", ctx, { janelaAnalise: 20, multiplicador: 1.5 });
    expect(r.passed).toBe(false);
  });

  it("FAIL: insufficient data", () => {
    const ctx = makeCtx({ prices: [100, 101] });
    const r = evalSingle("in10", ctx, { janelaAnalise: 20 });
    expect(r.passed).toBe(false);
    expect(r.reason).toContain("insufficient");
  });

  it("FAIL: zero base volatility", () => {
    const prices = Array.from({ length: 20 }, () => 100);
    const ctx = makeCtx({ prices });
    const r = evalSingle("in10", ctx, { janelaAnalise: 20, multiplicador: 1.5 });
    expect(r.passed).toBe(false);
    expect(r.reason).toContain("zero");
  });
});

// ── mk01 — Detecção de Spike ──

describe("mk01 — Detecção de Spike", () => {
  it("PASS: spike up detected", () => {
    const prices = [100, 100.1, 100.2, 100.1, 100.2, 100.1, 100.2, 100.1, 100.2, 100.1, 115];
    const ctx = makeCtx({ prices });
    const r = evalSingle("mk01", ctx, { janelaAnalise: 10, multiplicador: 2 });
    expect(r.passed).toBe(true);
    expect(r.suggestedDirection).toBe("CALL");
    expect(r.reason).toContain("spike");
  });

  it("PASS: spike down detected", () => {
    const prices = [100, 100.1, 100.2, 100.1, 100.2, 100.1, 100.2, 100.1, 100.2, 100.1, 85];
    const ctx = makeCtx({ prices });
    const r = evalSingle("mk01", ctx, { janelaAnalise: 10, multiplicador: 2 });
    expect(r.passed).toBe(true);
    expect(r.suggestedDirection).toBe("PUT");
  });

  it("FAIL: no spike (normal movement)", () => {
    const prices = Array.from({ length: 11 }, (_, i) => 100 + i * 0.1);
    const ctx = makeCtx({ prices });
    const r = evalSingle("mk01", ctx, { janelaAnalise: 10, multiplicador: 2 });
    expect(r.passed).toBe(false);
  });

  it("FAIL: insufficient data", () => {
    const ctx = makeCtx({ prices: [100] });
    const r = evalSingle("mk01", ctx, { janelaAnalise: 10 });
    expect(r.passed).toBe(false);
  });
});

// ── mk02 — Pós-Spike (Correção) ──

describe("mk02 — Pós-Spike (Correção)", () => {
  it("PASS: correction after spike up → PUT", () => {
    // Stable, then spike up at idx 5, then correction back down
    const prices = [100, 100, 100, 100, 100, 120, 115, 112, 108, 105, 102, 100, 98, 96, 95];
    const ctx = makeCtx({ prices });
    const r = evalSingle("mk02", ctx, { janelaAnalise: 15, limiar: 50 });
    expect(r.passed).toBe(true);
    expect(r.suggestedDirection).toBe("PUT");
  });

  it("PASS: correction after spike down → CALL", () => {
    const prices = [100, 100, 100, 100, 100, 80, 85, 88, 90, 92, 94, 96, 98, 99, 100];
    const ctx = makeCtx({ prices });
    const r = evalSingle("mk02", ctx, { janelaAnalise: 15, limiar: 50 });
    expect(r.passed).toBe(true);
    expect(r.suggestedDirection).toBe("CALL");
  });

  it("FAIL: no correction yet", () => {
    const prices = [100, 100, 100, 100, 100, 120, 121, 122, 123, 124, 125, 126, 127, 128, 129];
    const ctx = makeCtx({ prices });
    const r = evalSingle("mk02", ctx, { janelaAnalise: 15, limiar: 30 });
    expect(r.passed).toBe(false);
  });

  it("FAIL: insufficient data", () => {
    const ctx = makeCtx({ prices: [100, 101, 102] });
    const r = evalSingle("mk02", ctx, { janelaAnalise: 15 });
    expect(r.passed).toBe(false);
  });
});

// ── mk05 — Reversão Curta ──

describe("mk05 — Reversão Curta", () => {
  it("PASS: reversal up after downtrend", () => {
    const prices = [100, 98, 96, 94, 92, 90, 95]; // falling then jump up
    const ctx = makeCtx({ prices });
    const r = evalSingle("mk05", ctx, { janelaAnalise: 7, limiar: 3 });
    expect(r.passed).toBe(true);
    expect(r.suggestedDirection).toBe("CALL");
  });

  it("PASS: reversal down after uptrend", () => {
    const prices = [90, 92, 94, 96, 98, 100, 95]; // rising then drop
    const ctx = makeCtx({ prices });
    const r = evalSingle("mk05", ctx, { janelaAnalise: 7, limiar: 3 });
    expect(r.passed).toBe(true);
    expect(r.suggestedDirection).toBe("PUT");
  });

  it("FAIL: no reversal (continued trend)", () => {
    const prices = [100, 101, 102, 103, 104, 105, 106];
    const ctx = makeCtx({ prices });
    const r = evalSingle("mk05", ctx, { janelaAnalise: 7, limiar: 1 });
    expect(r.passed).toBe(false);
  });

  it("FAIL: reversal too small", () => {
    const prices = [100, 98, 96, 94, 92, 90, 90.5]; // tiny reversal
    const ctx = makeCtx({ prices });
    const r = evalSingle("mk05", ctx, { janelaAnalise: 7, limiar: 3 });
    expect(r.passed).toBe(false);
  });

  it("FAIL: insufficient data", () => {
    const ctx = makeCtx({ prices: [100, 101] });
    const r = evalSingle("mk05", ctx, { janelaAnalise: 7 });
    expect(r.passed).toBe(false);
    expect(r.reason).toContain("insufficient");
  });
});

// ── dg13 — Stub ──

describe("dg13 — Dígito Retorna à Posição (lote7 basic)", () => {
  it("FAIL with insufficient data", () => {
    const ctx = makeCtx({ digits: [1, 2, 3, 4, 5] });
    const r = evalSingle("dg13", ctx, { digitoAlvo: "3", janelaAnalise: 5 });
    expect(r.passed).toBe(false);
    expect(r.reason).toContain("insufficient");
  });
});

// ── Integration: suggestedDirection → makeTradeDecision ──

describe("Lote 7 + decisionEngine integration", () => {
  it("mk01 spike up → CALL via decisaoCompra=Ambos", () => {
    const prices = [100, 100.1, 100.2, 100.1, 100.2, 100.1, 100.2, 100.1, 100.2, 100.1, 115];
    const ctx = makeCtx({
      prices,
      direction: "",
      activeFilterIds: ["mk01"],
      filtersConfig: { mk01: { janelaAnalise: 10, multiplicador: 2, decisaoCompra: "Ambos" } },
    });
    const results = evaluateFilters(ctx);
    const decision = makeTradeDecision(results, ctx);
    expect(decision.shouldTrade).toBe(true);
    expect(decision.resolvedDirection).toBe("CALL");
  });

  it("mk05 reversal up → CALL via decisaoCompra=Ambos", () => {
    const prices = [100, 98, 96, 94, 92, 90, 95];
    const ctx = makeCtx({
      prices,
      direction: "",
      activeFilterIds: ["mk05"],
      filtersConfig: { mk05: { janelaAnalise: 7, limiar: 3, decisaoCompra: "Ambos" } },
    });
    const results = evaluateFilters(ctx);
    const decision = makeTradeDecision(results, ctx);
    expect(decision.shouldTrade).toBe(true);
    expect(decision.resolvedDirection).toBe("CALL");
  });

  it("mk02 post-spike correction → PUT via decisaoCompra=Ambos", () => {
    const prices = [100, 100, 100, 100, 100, 120, 115, 112, 108, 105, 102, 100, 98, 96, 95];
    const ctx = makeCtx({
      prices,
      direction: "",
      activeFilterIds: ["mk02"],
      filtersConfig: { mk02: { janelaAnalise: 15, limiar: 50, decisaoCompra: "Ambos" } },
    });
    const results = evaluateFilters(ctx);
    const decision = makeTradeDecision(results, ctx);
    expect(decision.shouldTrade).toBe(true);
    expect(decision.resolvedDirection).toBe("PUT");
  });
});
