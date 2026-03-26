import { describe, it, expect } from "vitest";
import type { TickPipelineContext } from "../../worker/src/execution/strategyEngine/tickProcessor";

// Register filters
import "../../worker/src/filters/impl/dg07";
import "../../worker/src/filters/impl/dg08";
import "../../worker/src/filters/impl/dg10";
import "../../worker/src/filters/impl/dg11";
import "../../worker/src/filters/impl/dg20";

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

// ── dg07 — Frequência de Paridade ──

describe("dg07 — Frequência de Paridade", () => {
  it("PASS: enough even digits", () => {
    const ctx = makeCtx({ digits: [2, 4, 6, 8, 1] });
    const r = evalSingle("dg07", ctx, { janelaAnalise: 5, operador: ">=", frequencia: 4, paridade: "par" });
    expect(r.passed).toBe(true);
    expect(r.suggestedDirection).toBe("DIGITEVEN");
  });

  it("PASS: enough odd digits", () => {
    const ctx = makeCtx({ digits: [1, 3, 5, 7, 2] });
    const r = evalSingle("dg07", ctx, { janelaAnalise: 5, operador: ">=", frequencia: 4, paridade: "impar" });
    expect(r.passed).toBe(true);
    expect(r.suggestedDirection).toBe("DIGITODD");
  });

  it("PASS: auto picks dominant parity", () => {
    const ctx = makeCtx({ digits: [1, 3, 5, 7, 9] });
    const r = evalSingle("dg07", ctx, { janelaAnalise: 5, operador: ">=", frequencia: 5, paridade: "auto" });
    expect(r.passed).toBe(true);
    expect(r.suggestedDirection).toBe("DIGITODD");
  });

  it("FAIL: not enough even digits", () => {
    const ctx = makeCtx({ digits: [1, 3, 5, 7, 2] });
    const r = evalSingle("dg07", ctx, { janelaAnalise: 5, operador: ">=", frequencia: 3, paridade: "par" });
    expect(r.passed).toBe(false);
    expect(r.suggestedDirection).toBeUndefined();
  });

  it("FAIL: insufficient data", () => {
    const ctx = makeCtx({ digits: [2] });
    const r = evalSingle("dg07", ctx, { frequencia: 1 });
    expect(r.passed).toBe(false);
  });
});

// ── dg08 — Maioria de Paridade ──

describe("dg08 — Maioria de Paridade", () => {
  it("PASS: even majority above threshold", () => {
    const ctx = makeCtx({ digits: [2, 4, 6, 8, 1] }); // 80% even
    const r = evalSingle("dg08", ctx, { janelaAnalise: 5, limiar: 70 });
    expect(r.passed).toBe(true);
    expect(r.suggestedDirection).toBe("DIGITEVEN");
  });

  it("PASS: odd majority above threshold", () => {
    const ctx = makeCtx({ digits: [1, 3, 5, 7, 2] }); // 80% odd
    const r = evalSingle("dg08", ctx, { janelaAnalise: 5, limiar: 70 });
    expect(r.passed).toBe(true);
    expect(r.suggestedDirection).toBe("DIGITODD");
  });

  it("FAIL: no clear majority", () => {
    const ctx = makeCtx({ digits: [1, 2, 3, 4, 5] }); // 40% even, 60% odd
    const r = evalSingle("dg08", ctx, { janelaAnalise: 5, limiar: 70 });
    expect(r.passed).toBe(false);
  });

  it("FAIL: insufficient data", () => {
    const ctx = makeCtx({ digits: [1] });
    const r = evalSingle("dg08", ctx, { limiar: 60 });
    expect(r.passed).toBe(false);
  });
});

// ── dg10 — Frequência Over/Under ──

describe("dg10 — Frequência Over/Under", () => {
  it("PASS: over digits dominant", () => {
    const ctx = makeCtx({ digits: [6, 7, 8, 9, 1] }); // 4 over
    const r = evalSingle("dg10", ctx, { limiar: 5, janelaAnalise: 5, operador: ">=", frequencia: 4 });
    expect(r.passed).toBe(true);
    expect(r.suggestedDirection).toBe("DIGITOVER");
  });

  it("PASS: under digits dominant", () => {
    const ctx = makeCtx({ digits: [1, 2, 3, 4, 9] }); // 4 under
    const r = evalSingle("dg10", ctx, { limiar: 5, janelaAnalise: 5, operador: ">=", frequencia: 4 });
    expect(r.passed).toBe(true);
    expect(r.suggestedDirection).toBe("DIGITUNDER");
  });

  it("FAIL: not enough dominant", () => {
    const ctx = makeCtx({ digits: [6, 7, 3, 4, 5] }); // 2 over, 3 under(<=5)
    const r = evalSingle("dg10", ctx, { limiar: 5, janelaAnalise: 5, operador: ">=", frequencia: 4 });
    expect(r.passed).toBe(false);
  });

  it("FAIL: insufficient data", () => {
    const ctx = makeCtx({ digits: [9] });
    const r = evalSingle("dg10", ctx, { limiar: 5, frequencia: 1 });
    expect(r.passed).toBe(false);
  });
});

// ── dg11 — Ausência de Dígito ──

describe("dg11 — Ausência de Dígito", () => {
  it("PASS: target digit absent from window", () => {
    const ctx = makeCtx({ digits: [1, 2, 3, 4, 5] });
    const r = evalSingle("dg11", ctx, { digitoAlvo: "7", janelaAnalise: 5, operador: "<=", frequencia: 0 });
    expect(r.passed).toBe(true);
    expect(r.suggestedDirection).toBeUndefined();
  });

  it("FAIL: target digit present", () => {
    const ctx = makeCtx({ digits: [1, 7, 3, 4, 5] });
    const r = evalSingle("dg11", ctx, { digitoAlvo: "7", janelaAnalise: 5, operador: "<=", frequencia: 0 });
    expect(r.passed).toBe(false);
  });

  it("PASS: target appears but within allowed frequency", () => {
    const ctx = makeCtx({ digits: [7, 2, 3, 4, 5] });
    const r = evalSingle("dg11", ctx, { digitoAlvo: "7", janelaAnalise: 5, operador: "<=", frequencia: 1 });
    expect(r.passed).toBe(true);
  });

  it("FAIL: insufficient data", () => {
    const ctx = makeCtx({ digits: [7] });
    const r = evalSingle("dg11", ctx, { digitoAlvo: "7", frequencia: 0 });
    expect(r.passed).toBe(false);
  });
});

// ── dg20 — Média dos Últimos Dígitos ──

describe("dg20 — Média dos Últimos Dígitos", () => {
  it("PASS: average above threshold", () => {
    const ctx = makeCtx({ digits: [7, 8, 9, 6, 5] }); // avg = 7
    const r = evalSingle("dg20", ctx, { janelaAnalise: 5, operador: ">=", limiar: 6 });
    expect(r.passed).toBe(true);
  });

  it("FAIL: average below threshold", () => {
    const ctx = makeCtx({ digits: [1, 2, 3, 1, 2] }); // avg = 1.8
    const r = evalSingle("dg20", ctx, { janelaAnalise: 5, operador: ">=", limiar: 4 });
    expect(r.passed).toBe(false);
  });

  it("PASS: average below threshold with <= operator", () => {
    const ctx = makeCtx({ digits: [1, 2, 3, 1, 2] }); // avg = 1.8
    const r = evalSingle("dg20", ctx, { janelaAnalise: 5, operador: "<=", limiar: 3 });
    expect(r.passed).toBe(true);
  });

  it("FAIL: insufficient data", () => {
    const ctx = makeCtx({ digits: [5] });
    const r = evalSingle("dg20", ctx, { limiar: 4 });
    expect(r.passed).toBe(false);
  });
});

// ── Integration: dg07 + decisionEngine ──

describe("dg07 + decisionEngine — Integration", () => {
  it("DIGITEVEN accepted via decisaoCompra=Ambos", () => {
    const ctx = makeCtx({
      digits: [2, 4, 6, 8, 0],
      activeFilterIds: ["dg07"],
      filtersConfig: { dg07: { janelaAnalise: 5, operador: ">=", frequencia: 5, paridade: "par", decisaoCompra: "Ambos" } },
      filtersPct: 100,
      direction: "",
    });
    const results = evaluateFilters(ctx);
    expect(results[0].passed).toBe(true);
    expect(results[0].suggestedDirection).toBe("DIGITEVEN");

    const decision = makeTradeDecision(results, ctx);
    expect(decision.shouldTrade).toBe(true);
    expect(decision.resolvedDirection).toBe("DIGITEVEN");
  });

  it("DIGITODD accepted via decisaoCompra=Ambos", () => {
    const ctx = makeCtx({
      digits: [1, 3, 5, 7, 9],
      activeFilterIds: ["dg07"],
      filtersConfig: { dg07: { janelaAnalise: 5, operador: ">=", frequencia: 5, paridade: "impar", decisaoCompra: "Ambos" } },
      filtersPct: 100,
      direction: "",
    });
    const results = evaluateFilters(ctx);
    const decision = makeTradeDecision(results, ctx);
    expect(decision.shouldTrade).toBe(true);
    expect(decision.resolvedDirection).toBe("DIGITODD");
  });
});

// ── Integration: dg10 + decisionEngine ──

describe("dg10 + decisionEngine — Integration", () => {
  it("DIGITOVER accepted via decisaoCompra=Ambos", () => {
    const ctx = makeCtx({
      digits: [6, 7, 8, 9, 6],
      activeFilterIds: ["dg10"],
      filtersConfig: { dg10: { limiar: 5, janelaAnalise: 5, operador: ">=", frequencia: 5, decisaoCompra: "Ambos" } },
      filtersPct: 100,
      direction: "",
    });
    const results = evaluateFilters(ctx);
    expect(results[0].suggestedDirection).toBe("DIGITOVER");

    const decision = makeTradeDecision(results, ctx);
    expect(decision.shouldTrade).toBe(true);
    expect(decision.resolvedDirection).toBe("DIGITOVER");
  });

  it("DIGITUNDER accepted via decisaoCompra=Ambos", () => {
    const ctx = makeCtx({
      digits: [1, 2, 3, 4, 0],
      activeFilterIds: ["dg10"],
      filtersConfig: { dg10: { limiar: 5, janelaAnalise: 5, operador: ">=", frequencia: 5, decisaoCompra: "Ambos" } },
      filtersPct: 100,
      direction: "",
    });
    const results = evaluateFilters(ctx);
    expect(results[0].suggestedDirection).toBe("DIGITUNDER");

    const decision = makeTradeDecision(results, ctx);
    expect(decision.shouldTrade).toBe(true);
    expect(decision.resolvedDirection).toBe("DIGITUNDER");
  });
});
