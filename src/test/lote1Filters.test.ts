import { describe, it, expect } from "vitest";
import { countConsecutiveFromEnd, countConsecutiveMatchFromEnd } from "../../worker/src/filters/utils/sequence";
import { compare } from "../../worker/src/filters/utils/compare";
import { parseDigitList, parseGroupDigits } from "../../worker/src/filters/utils/parseConfig";
import { digitDistribution, shannonEntropy } from "../../worker/src/filters/utils/statistics";

// ── Utils Tests ──

describe("compare()", () => {
  it("handles all operators", () => {
    expect(compare(">=", 5, 3)).toBe(true);
    expect(compare(">=", 3, 5)).toBe(false);
    expect(compare("<=", 3, 5)).toBe(true);
    expect(compare("==", 5, 5)).toBe(true);
    expect(compare("==", 5, 3)).toBe(false);
    expect(compare(">", 5, 3)).toBe(true);
    expect(compare("<", 3, 5)).toBe(true);
    expect(compare("!=", 5, 3)).toBe(true);
    expect(compare("!=", 5, 5)).toBe(false);
  });

  it("defaults to >= for unknown operator", () => {
    expect(compare("???", 5, 3)).toBe(true);
  });
});

describe("countConsecutiveFromEnd()", () => {
  it("counts equal pairs from end", () => {
    expect(countConsecutiveFromEnd([1, 2, 3, 3, 3], (c, p) => c === p)).toBe(2);
  });
  it("returns 0 for array < 2", () => {
    expect(countConsecutiveFromEnd([1], (c, p) => c === p)).toBe(0);
  });
  it("stops at first mismatch", () => {
    expect(countConsecutiveFromEnd([1, 2, 3, 4, 5], (c, p) => c > p)).toBe(4);
    expect(countConsecutiveFromEnd([5, 1, 2, 3, 1], (c, p) => c > p)).toBe(0);
  });
});

describe("parseDigitList()", () => {
  it("parses comma-separated digits", () => {
    expect(parseDigitList("0, 3, 7")).toEqual([0, 3, 7]);
  });
  it("returns all digits for empty input", () => {
    expect(parseDigitList(null)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  });
});

describe("digitDistribution()", () => {
  it("counts digit frequencies", () => {
    const dist = digitDistribution([1, 1, 2, 3, 3, 3]);
    expect(dist.get(1)).toBe(2);
    expect(dist.get(3)).toBe(3);
    expect(dist.get(0)).toBe(0);
  });
});

describe("shannonEntropy()", () => {
  it("returns 0 for single digit", () => {
    const dist = digitDistribution([5, 5, 5]);
    expect(shannonEntropy(dist)).toBe(0);
  });
  it("returns max entropy for uniform distribution", () => {
    const dist = digitDistribution([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(shannonEntropy(dist)).toBeCloseTo(Math.log2(10), 4);
  });
});

// ── Filter Tests ──

// We need to build a TickPipelineContext for each filter test
import type { TickPipelineContext } from "../../worker/src/execution/strategyEngine/tickProcessor";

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

// Import filters to trigger registration
import "../../worker/src/filters/impl/dg03";
import "../../worker/src/filters/impl/dg04";
import "../../worker/src/filters/impl/dg05";
import "../../worker/src/filters/impl/dg06";
import "../../worker/src/filters/impl/dg09";
import "../../worker/src/filters/impl/dg16";

import { evaluateFilters } from "../../worker/src/filters/filterEngine";

function evalSingle(filterId: string, ctx: TickPipelineContext, config: Record<string, unknown>) {
  const fullCtx: TickPipelineContext = {
    ...ctx,
    activeFilterIds: [filterId],
    filtersConfig: { [filterId]: config },
  };
  const results = evaluateFilters(fullCtx);
  return results[0];
}

// ── dg03 Tests ──

describe("dg03 — Sequência de Dígitos Iguais", () => {
  it("PASS: 3 consecutive identical digits", () => {
    const ctx = makeCtx({ digits: [1, 5, 7, 7, 7] });
    const result = evalSingle("dg03", ctx, { digitoAlvo: "7", sequenciaMin: 3 });
    expect(result.passed).toBe(true);
    expect(result.reason).toContain("PASS");
  });

  it("FAIL: only 2 consecutive", () => {
    const ctx = makeCtx({ digits: [1, 5, 7, 7, 2] });
    const result = evalSingle("dg03", ctx, { digitoAlvo: "2", sequenciaMin: 3 });
    expect(result.passed).toBe(false);
  });

  it("FAIL: insufficient data", () => {
    const ctx = makeCtx({ digits: [7] });
    const result = evalSingle("dg03", ctx, { sequenciaMin: 2 });
    expect(result.passed).toBe(false);
    expect(result.reason).toContain("insufficient");
  });

  it("FAIL: last digit not in target set", () => {
    const ctx = makeCtx({ digits: [7, 7, 7, 3] });
    const result = evalSingle("dg03", ctx, { digitoAlvo: "7", sequenciaMin: 2 });
    expect(result.passed).toBe(false);
    expect(result.reason).toContain("not in target");
  });
});

// ── dg04 Tests ──

describe("dg04 — Sequência de Dígitos Diferentes", () => {
  it("PASS: 5 all different", () => {
    const ctx = makeCtx({ digits: [3, 7, 2, 9, 1] });
    const result = evalSingle("dg04", ctx, { sequenciaMin: 5 });
    expect(result.passed).toBe(true);
  });

  it("FAIL: breaks at duplicate", () => {
    const ctx = makeCtx({ digits: [3, 7, 2, 2, 1] });
    const result = evalSingle("dg04", ctx, { sequenciaMin: 4 });
    // 2,2 breaks the streak, only 2,1 = 2 different
    expect(result.passed).toBe(false);
  });

  it("FAIL: insufficient data", () => {
    const ctx = makeCtx({ digits: [3] });
    const result = evalSingle("dg04", ctx, { sequenciaMin: 2 });
    expect(result.passed).toBe(false);
  });
});

// ── dg05 Tests ──

describe("dg05 — Alternância de Paridade", () => {
  it("PASS: even-odd-even-odd pattern", () => {
    const ctx = makeCtx({ digits: [2, 3, 8, 1] });
    const result = evalSingle("dg05", ctx, { sequenciaMin: 3 });
    expect(result.passed).toBe(true);
  });

  it("FAIL: same parity consecutive", () => {
    const ctx = makeCtx({ digits: [2, 4, 8, 1] });
    const result = evalSingle("dg05", ctx, { sequenciaMin: 3 });
    // 8→1 alternates, 4→8 same parity → only 2 alternations
    expect(result.passed).toBe(false);
  });

  it("FAIL: insufficient data", () => {
    const ctx = makeCtx({ digits: [1] });
    const result = evalSingle("dg05", ctx, { sequenciaMin: 2 });
    expect(result.passed).toBe(false);
  });
});

// ── dg06 Tests ──

describe("dg06 — Sequência de Paridade", () => {
  it("PASS: 4 consecutive odd", () => {
    const ctx = makeCtx({ digits: [2, 1, 3, 5, 7] });
    const result = evalSingle("dg06", ctx, { sequenciaMin: 4 });
    expect(result.passed).toBe(true);
    expect(result.reason).toContain("odd");
  });

  it("PASS: 3 consecutive even", () => {
    const ctx = makeCtx({ digits: [1, 2, 4, 8] });
    const result = evalSingle("dg06", ctx, { sequenciaMin: 3 });
    expect(result.passed).toBe(true);
    expect(result.reason).toContain("even");
  });

  it("FAIL: breaks at parity switch", () => {
    const ctx = makeCtx({ digits: [1, 3, 5, 2] });
    const result = evalSingle("dg06", ctx, { sequenciaMin: 3 });
    // 5→2 switches parity, only 1 consecutive
    expect(result.passed).toBe(false);
  });
});

// ── dg09 Tests ──

describe("dg09 — Sequência Over/Under", () => {
  it("PASS: 4 consecutive over threshold", () => {
    const ctx = makeCtx({ digits: [1, 6, 7, 8, 9] });
    const result = evalSingle("dg09", ctx, { limiar: 5, sequenciaMin: 4 });
    expect(result.passed).toBe(true);
    expect(result.suggestedDirection).toBe("DIGITOVER");
  });

  it("PASS: 3 consecutive under threshold", () => {
    const ctx = makeCtx({ digits: [8, 2, 1, 0] });
    const result = evalSingle("dg09", ctx, { limiar: 5, sequenciaMin: 3 });
    expect(result.passed).toBe(true);
    expect(result.suggestedDirection).toBe("DIGITUNDER");
  });

  it("FAIL: mixed over/under", () => {
    const ctx = makeCtx({ digits: [6, 7, 3, 9] });
    const result = evalSingle("dg09", ctx, { limiar: 5, sequenciaMin: 3 });
    expect(result.passed).toBe(false);
  });

  it("FAIL: insufficient data", () => {
    const ctx = makeCtx({ digits: [9] });
    const result = evalSingle("dg09", ctx, { limiar: 5, sequenciaMin: 2 });
    expect(result.passed).toBe(false);
  });
});

// ── dg16 Tests (Frequência em Janela) ──

describe("dg16 — Repetição de Dígito (Frequência em Janela)", () => {
  it("PASS: target digit appears >= threshold in window", () => {
    const ctx = makeCtx({ digits: [7, 2, 7, 4, 7, 1, 7] });
    const result = evalSingle("dg16", ctx, { digitoAlvo: "7", janelaAnalise: 7, operador: ">=", frequencia: 4 });
    expect(result.passed).toBe(true);
    expect(result.reason).toContain("PASS");
  });

  it("FAIL: target digit appears below threshold", () => {
    const ctx = makeCtx({ digits: [7, 2, 3, 4, 5, 1, 8] });
    const result = evalSingle("dg16", ctx, { digitoAlvo: "7", janelaAnalise: 7, operador: ">=", frequencia: 3 });
    expect(result.passed).toBe(false);
  });

  it("PASS: non-consecutive occurrences count", () => {
    // dg03 would FAIL here (only 1 consecutive), but dg16 PASS (3 total in window)
    const ctx = makeCtx({ digits: [5, 1, 5, 2, 5] });
    const result = evalSingle("dg16", ctx, { digitoAlvo: "5", janelaAnalise: 5, operador: ">=", frequencia: 3 });
    expect(result.passed).toBe(true);
  });

  it("PASS with operator <=", () => {
    const ctx = makeCtx({ digits: [1, 2, 3, 4, 5] });
    const result = evalSingle("dg16", ctx, { digitoAlvo: "7", janelaAnalise: 5, operador: "<=", frequencia: 1 });
    expect(result.passed).toBe(true);
  });

  it("FAIL: insufficient data", () => {
    const ctx = makeCtx({ digits: [5] });
    const result = evalSingle("dg16", ctx, { digitoAlvo: "5", frequencia: 2 });
    expect(result.passed).toBe(false);
    expect(result.reason).toContain("insufficient");
  });

  it("supports multiple target digits", () => {
    const ctx = makeCtx({ digits: [3, 5, 3, 5, 1] });
    const result = evalSingle("dg16", ctx, { digitoAlvo: "3,5", janelaAnalise: 5, operador: ">=", frequencia: 4 });
    expect(result.passed).toBe(true);
  });
});

// ── dg03 vs dg16 distinction ──

describe("dg03 vs dg16 — Functional distinction", () => {
  it("dg03 FAILS on non-consecutive, dg16 PASSES on frequency", () => {
    // digits: 5 appears 3x but NOT consecutively at the end
    const ctx = makeCtx({ digits: [5, 1, 5, 2, 5] });
    const dg03Result = evalSingle("dg03", ctx, { digitoAlvo: "5", sequenciaMin: 3 });
    const dg16Result = evalSingle("dg16", ctx, { digitoAlvo: "5", janelaAnalise: 5, operador: ">=", frequencia: 3 });
    expect(dg03Result.passed).toBe(false); // only 1 consecutive at end
    expect(dg16Result.passed).toBe(true);  // 3 total in window
  });

  it("dg03 PASSES on consecutive, dg16 also PASSES", () => {
    const ctx = makeCtx({ digits: [1, 5, 5, 5] });
    const dg03Result = evalSingle("dg03", ctx, { digitoAlvo: "5", sequenciaMin: 3 });
    const dg16Result = evalSingle("dg16", ctx, { digitoAlvo: "5", janelaAnalise: 4, operador: ">=", frequencia: 3 });
    expect(dg03Result.passed).toBe(true);
    expect(dg16Result.passed).toBe(true);
  });
});

// ── dg09 + decisionEngine integration ──

import { makeTradeDecision } from "../../worker/src/execution/strategyEngine/decisionEngine";

describe("dg09 + decisionEngine — Integration", () => {
  it("Cenário A: DIGITOVER accepted via decisaoCompra=Ambos", () => {
    const ctx = makeCtx({
      digits: [1, 6, 7, 8, 9],
      activeFilterIds: ["dg09"],
      filtersConfig: { dg09: { limiar: 5, sequenciaMin: 4, decisaoCompra: "Ambos" } },
      filtersPct: 100,
      direction: "", // no base direction — filter must provide it
    });
    const filterResults = evaluateFilters(ctx);
    expect(filterResults[0].passed).toBe(true);
    expect(filterResults[0].suggestedDirection).toBe("DIGITOVER");

    const decision = makeTradeDecision(filterResults, ctx);
    expect(decision.shouldTrade).toBe(true);
    expect(decision.resolvedDirection).toBe("DIGITOVER");
  });

  it("Cenário B: DIGITUNDER accepted via decisaoCompra=Ambos", () => {
    const ctx = makeCtx({
      digits: [8, 2, 1, 0],
      activeFilterIds: ["dg09"],
      filtersConfig: { dg09: { limiar: 5, sequenciaMin: 3, decisaoCompra: "Ambos" } },
      filtersPct: 100,
      direction: "",
    });
    const filterResults = evaluateFilters(ctx);
    expect(filterResults[0].passed).toBe(true);
    expect(filterResults[0].suggestedDirection).toBe("DIGITUNDER");

    const decision = makeTradeDecision(filterResults, ctx);
    expect(decision.shouldTrade).toBe(true);
    expect(decision.resolvedDirection).toBe("DIGITUNDER");
  });

  it("Cenário C: no direction resolved blocks trade", () => {
    const ctx = makeCtx({
      digits: [8, 2, 1, 0],
      activeFilterIds: ["dg09"],
      filtersConfig: { dg09: { limiar: 5, sequenciaMin: 3, decisaoCompra: "Ambos" } },
      filtersPct: 100,
      direction: "",
    });
    // Simulate dg09 FAIL — not enough sequence
    const ctxFail = makeCtx({
      digits: [6, 3, 8, 1],
      activeFilterIds: ["dg09"],
      filtersConfig: { dg09: { limiar: 5, sequenciaMin: 3, decisaoCompra: "Ambos" } },
      filtersPct: 100,
      direction: "",
    });
    const filterResults = evaluateFilters(ctxFail);
    expect(filterResults[0].passed).toBe(false);

    const decision = makeTradeDecision(filterResults, ctxFail);
    expect(decision.shouldTrade).toBe(false);
  });
});
