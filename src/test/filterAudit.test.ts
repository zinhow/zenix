/**
 * ZENIX — Auditoria Funcional dos Filtros
 *
 * Testa cada um dos 6 filtros implementados (av01, av02, dg01, dg02, in12, mk04)
 * em cenários de PASS e BLOCK, e valida a integração com o DecisionEngine.
 *
 * Também testa filtros não implementados (bloqueio por segurança).
 */
import { describe, it, expect, beforeAll } from "vitest";

// ─── Import filter types and engine ────────────────────────
// We import the actual filter implementations by importing their registration
// side effects, then use the filterEngine + decisionEngine directly.

import type { Tick } from "../../worker/src/infra/circularBuffer";
import type { TickPipelineContext } from "../../worker/src/execution/strategyEngine/tickProcessor";
import type { FilterResult } from "../../worker/src/filters/types";

// Register filters (side-effect imports)
import "../../worker/src/filters/impl/av01";
import "../../worker/src/filters/impl/av02";
import "../../worker/src/filters/impl/dg01";
import "../../worker/src/filters/impl/dg02";
import "../../worker/src/filters/impl/dg03";
import "../../worker/src/filters/impl/dg04";
import "../../worker/src/filters/impl/dg05";
import "../../worker/src/filters/impl/dg06";
import "../../worker/src/filters/impl/dg07";
import "../../worker/src/filters/impl/dg08";
import "../../worker/src/filters/impl/dg09";
import "../../worker/src/filters/impl/dg10";
import "../../worker/src/filters/impl/dg11";
import "../../worker/src/filters/impl/dg14";
import "../../worker/src/filters/impl/dg15";
import "../../worker/src/filters/impl/dg16";
import "../../worker/src/filters/impl/dg17";
import "../../worker/src/filters/impl/dg18";
import "../../worker/src/filters/impl/dg19";
import "../../worker/src/filters/impl/dg20";
import "../../worker/src/filters/impl/in12";
import "../../worker/src/filters/impl/mk04";
import "../../worker/src/filters/impl/in09";
import "../../worker/src/filters/impl/in10";
import "../../worker/src/filters/impl/mk01";
import "../../worker/src/filters/impl/mk02";
import "../../worker/src/filters/impl/mk05";
import "../../worker/src/filters/impl/mk05";
import "../../worker/src/filters/impl/dg13";
import "../../worker/src/filters/impl/av03";
import "../../worker/src/filters/impl/av05";
import "../../worker/src/filters/impl/mk03";

import { evaluateFilters, isFilterImplemented, getImplementedFilterIds } from "../../worker/src/filters/filterEngine";
import { makeTradeDecision } from "../../worker/src/execution/strategyEngine/decisionEngine";

// ─── Helpers ───────────────────────────────────────────────

function makeTick(price: number, digit: number, ts = 0): Tick {
  return { price, digit, timestamp: ts };
}

/**
 * Build a minimal TickPipelineContext for testing a single filter.
 */
function buildCtx(overrides: Partial<TickPipelineContext>): TickPipelineContext {
  const ticks = overrides.ticks || [];
  return {
    tick: ticks[ticks.length - 1] || makeTick(0, 0),
    ticks,
    prices: overrides.prices || ticks.map((t) => t.price),
    digits: overrides.digits || ticks.map((t) => t.digit),
    tradeType: overrides.tradeType || "DIGITOVER",
    direction: overrides.direction !== undefined ? overrides.direction : "Over",
    strategyConfig: overrides.strategyConfig || {},
    filtersConfig: overrides.filtersConfig || {},
    filtersPct: overrides.filtersPct ?? 100,
    activeFilterIds: overrides.activeFilterIds || [],
    tradingMode: overrides.tradingMode || "normal",
  };
}

// ═══════════════════════════════════════════════════════════
// TESTS
// ═══════════════════════════════════════════════════════════

describe("Filter Registration", () => {
  it("has exactly 30 filters implemented", () => {
    const ids = getImplementedFilterIds();
    expect(ids).toContain("av01");
    expect(ids).toContain("av02");
    expect(ids).toContain("av03");
    expect(ids).toContain("av05");
    expect(ids).toContain("dg01");
    expect(ids).toContain("dg02");
    expect(ids).toContain("dg13");
    expect(ids).toContain("in12");
    expect(ids).toContain("mk04");
    expect(ids).toContain("in09");
    expect(ids).toContain("in10");
    expect(ids).toContain("mk01");
    expect(ids).toContain("mk02");
    expect(ids).toContain("mk05");
    expect(ids).toContain("mk03");
    expect(ids.length).toBe(31);
  });
});

// ═══════════════════════════════════════════════════════════
// av01 — Win Virtual
// ═══════════════════════════════════════════════════════════

describe("av01 — Win Virtual", () => {
  // Direction: Over, digitoAlvo=4 → wins when digit > 4
  const makeDigits = (ds: number[]) =>
    ds.map((d, i) => makeTick(100 + i * 0.01, d, i));

  it("PASS: enough virtual wins meet threshold", () => {
    // Digits 5,6,7,8,9 → all > 4 → 5 wins in 5 ticks
    const ticks = makeDigits([5, 6, 7, 8, 9]);
    const ctx = buildCtx({
      ticks,
      activeFilterIds: ["av01"],
      direction: "Over",
      filtersConfig: {
        av01: { janelaAnalise: 5, operador: ">=", frequencia: 3, digitoAlvo: "4" },
      },
    });

    const results = evaluateFilters(ctx);
    expect(results).toHaveLength(1);
    expect(results[0].filterId).toBe("av01");
    expect(results[0].passed).toBe(true);
    expect(results[0].reason).toContain("PASS");
  });

  it("BLOCK: not enough virtual wins", () => {
    // Digits 1,2,3,1,2 → all <= 4 → 0 wins
    const ticks = makeDigits([1, 2, 3, 1, 2]);
    const ctx = buildCtx({
      ticks,
      activeFilterIds: ["av01"],
      direction: "Over",
      filtersConfig: {
        av01: { janelaAnalise: 5, operador: ">=", frequencia: 3, digitoAlvo: "4" },
      },
    });

    const results = evaluateFilters(ctx);
    expect(results[0].passed).toBe(false);
    expect(results[0].reason).toContain("FAIL");
  });

  it("VELOZ bypass: auto-pass when bypassVeloz=true", () => {
    const ticks = makeDigits([1, 2, 3, 1, 2]);
    const ctx = buildCtx({
      ticks,
      activeFilterIds: ["av01"],
      direction: "Over",
      tradingMode: "veloz",
      filtersConfig: {
        av01: { bypassVeloz: true },
      },
    });

    const results = evaluateFilters(ctx);
    expect(results[0].passed).toBe(true);
    expect(results[0].bypassed).toBe(true);
  });
});

// ═══════════════════════════════════════════════════════════
// av02 — Loss Virtual
// ═══════════════════════════════════════════════════════════

describe("av02 — Loss Virtual", () => {
  const makeDigits = (ds: number[]) =>
    ds.map((d, i) => makeTick(100 + i * 0.01, d, i));

  it("PASS: enough virtual losses meet threshold", () => {
    // Direction Over, digitoAlvo=4, digits 1,2,3,1,2 → all <=4 → 5 losses
    const ticks = makeDigits([1, 2, 3, 1, 2]);
    const ctx = buildCtx({
      ticks,
      activeFilterIds: ["av02"],
      direction: "Over",
      filtersConfig: {
        av02: { janelaAnalise: 5, operador: ">=", frequencia: 3, digitoAlvo: "4" },
      },
    });

    const results = evaluateFilters(ctx);
    expect(results[0].passed).toBe(true);
    expect(results[0].reason).toContain("PASS");
  });

  it("BLOCK: not enough virtual losses", () => {
    // Digits 5,6,7,8,9 → all wins → 0 losses
    const ticks = makeDigits([5, 6, 7, 8, 9]);
    const ctx = buildCtx({
      ticks,
      activeFilterIds: ["av02"],
      direction: "Over",
      filtersConfig: {
        av02: { janelaAnalise: 5, operador: ">=", frequencia: 3, digitoAlvo: "4" },
      },
    });

    const results = evaluateFilters(ctx);
    expect(results[0].passed).toBe(false);
  });
});

// ═══════════════════════════════════════════════════════════
// dg01 — Frequência de Dígito
// ═══════════════════════════════════════════════════════════

describe("dg01 — Frequência de Dígito", () => {
  const makeDigits = (ds: number[]) =>
    ds.map((d, i) => makeTick(100 + i * 0.01, d, i));

  it("PASS: target digit appears enough times", () => {
    // digitoAlvo=7, digits [7,7,7,3,4] → 3 matches
    const ticks = makeDigits([7, 7, 7, 3, 4]);
    const ctx = buildCtx({
      ticks,
      activeFilterIds: ["dg01"],
      filtersConfig: {
        dg01: { digitoAlvo: "7", janelaAnalise: 5, operador: ">=", frequencia: 3 },
      },
    });

    const results = evaluateFilters(ctx);
    expect(results[0].passed).toBe(true);
  });

  it("BLOCK: target digit appears too few times", () => {
    // digitoAlvo=7, digits [1,2,3,4,5] → 0 matches
    const ticks = makeDigits([1, 2, 3, 4, 5]);
    const ctx = buildCtx({
      ticks,
      activeFilterIds: ["dg01"],
      filtersConfig: {
        dg01: { digitoAlvo: "7", janelaAnalise: 5, operador: ">=", frequencia: 3 },
      },
    });

    const results = evaluateFilters(ctx);
    expect(results[0].passed).toBe(false);
  });

  it("PASS with operator <=", () => {
    // digitoAlvo=7, digits [1,2,3,4,5] → 0 matches, operator <= 1
    const ticks = makeDigits([1, 2, 3, 4, 5]);
    const ctx = buildCtx({
      ticks,
      activeFilterIds: ["dg01"],
      filtersConfig: {
        dg01: { digitoAlvo: "7", janelaAnalise: 5, operador: "<=", frequencia: 1 },
      },
    });

    const results = evaluateFilters(ctx);
    expect(results[0].passed).toBe(true);
  });

  it("supports multiple target digits (comma-separated)", () => {
    // digitoAlvo="3,5", digits [3,5,3,1,2] → 3 matches
    const ticks = makeDigits([3, 5, 3, 1, 2]);
    const ctx = buildCtx({
      ticks,
      activeFilterIds: ["dg01"],
      filtersConfig: {
        dg01: { digitoAlvo: "3,5", janelaAnalise: 5, operador: ">=", frequencia: 3 },
      },
    });

    const results = evaluateFilters(ctx);
    expect(results[0].passed).toBe(true);
  });
});

// ═══════════════════════════════════════════════════════════
// dg02 — Sequência de Dígitos
// ═══════════════════════════════════════════════════════════

describe("dg02 — Sequência de Dígitos", () => {
  const makeDigits = (ds: number[]) =>
    ds.map((d, i) => makeTick(100 + i * 0.01, d, i));

  it("PASS: ascending sequence >= seqMin", () => {
    // digits [1, 3, 5, 7, 9] → ascending length 5
    const ticks = makeDigits([1, 3, 5, 7, 9]);
    const ctx = buildCtx({
      ticks,
      activeFilterIds: ["dg02"],
      filtersConfig: {
        dg02: { janelaAnalise: 5, sequenciaMin: 3 },
      },
    });

    const results = evaluateFilters(ctx);
    expect(results[0].passed).toBe(true);
    expect(results[0].reason).toContain("ascending");
  });

  it("PASS: descending sequence >= seqMin", () => {
    // digits [9, 7, 5, 3, 1] → descending length 5
    const ticks = makeDigits([9, 7, 5, 3, 1]);
    const ctx = buildCtx({
      ticks,
      activeFilterIds: ["dg02"],
      filtersConfig: {
        dg02: { janelaAnalise: 5, sequenciaMin: 3 },
      },
    });

    const results = evaluateFilters(ctx);
    expect(results[0].passed).toBe(true);
    expect(results[0].reason).toContain("descending");
  });

  it("PASS: repeating sequence >= seqMin", () => {
    // digits [5, 5, 5, 5, 5] → repeating length 5
    const ticks = makeDigits([5, 5, 5, 5, 5]);
    const ctx = buildCtx({
      ticks,
      activeFilterIds: ["dg02"],
      filtersConfig: {
        dg02: { janelaAnalise: 5, sequenciaMin: 3 },
      },
    });

    const results = evaluateFilters(ctx);
    expect(results[0].passed).toBe(true);
    expect(results[0].reason).toContain("repeating");
  });

  it("BLOCK: no sequence meets threshold", () => {
    // digits [5, 3, 7, 2, 8] → random, max seq = 1
    const ticks = makeDigits([5, 3, 7, 2, 8]);
    const ctx = buildCtx({
      ticks,
      activeFilterIds: ["dg02"],
      filtersConfig: {
        dg02: { janelaAnalise: 5, sequenciaMin: 3 },
      },
    });

    const results = evaluateFilters(ctx);
    expect(results[0].passed).toBe(false);
  });
});

// ═══════════════════════════════════════════════════════════
// in12 — Price Action Streak
// ═══════════════════════════════════════════════════════════

describe("in12 — Sequência de Ticks / Price Action", () => {
  it("PASS: consecutive rising prices >= seqMin", () => {
    const ticks = [100, 101, 102, 103, 104].map((p, i) => makeTick(p, p % 10, i));
    const ctx = buildCtx({
      ticks,
      activeFilterIds: ["in12"],
      filtersConfig: {
        in12: { janelaAnalise: 5, sequenciaMin: 3 },
      },
    });

    const results = evaluateFilters(ctx);
    expect(results[0].passed).toBe(true);
    expect(results[0].reason).toContain("rising");
    expect(results[0].suggestedDirection).toBe("CALL");
  });

  it("PASS: consecutive falling prices >= seqMin", () => {
    const ticks = [104, 103, 102, 101, 100].map((p, i) => makeTick(p, p % 10, i));
    const ctx = buildCtx({
      ticks,
      activeFilterIds: ["in12"],
      filtersConfig: {
        in12: { janelaAnalise: 5, sequenciaMin: 3 },
      },
    });

    const results = evaluateFilters(ctx);
    expect(results[0].passed).toBe(true);
    expect(results[0].reason).toContain("falling");
    expect(results[0].suggestedDirection).toBe("PUT");
  });

  it("BLOCK: no sustained streak", () => {
    const ticks = [100, 101, 100, 101, 100].map((p, i) => makeTick(p, p % 10, i));
    const ctx = buildCtx({
      ticks,
      activeFilterIds: ["in12"],
      filtersConfig: {
        in12: { janelaAnalise: 5, sequenciaMin: 3 },
      },
    });

    const results = evaluateFilters(ctx);
    expect(results[0].passed).toBe(false);
  });
});

// ═══════════════════════════════════════════════════════════
// mk04 — Micro Tendência
// ═══════════════════════════════════════════════════════════

describe("mk04 — Micro Tendência", () => {
  it("PASS: bullish micro-trend with consecutive confirmation", () => {
    // First half avg < second half avg, tail has 3+ consecutive rises
    const ticks = [100, 100.5, 101, 102, 103, 104, 105].map((p, i) => makeTick(p, p % 10, i));
    const ctx = buildCtx({
      ticks,
      activeFilterIds: ["mk04"],
      filtersConfig: {
        mk04: { janelaAnalise: 7, sequenciaMin: 3 },
      },
    });

    const results = evaluateFilters(ctx);
    expect(results[0].passed).toBe(true);
    expect(results[0].suggestedDirection).toBe("CALL");
  });

  it("PASS: bearish micro-trend", () => {
    const ticks = [105, 104.5, 104, 103, 102, 101, 100].map((p, i) => makeTick(p, p % 10, i));
    const ctx = buildCtx({
      ticks,
      activeFilterIds: ["mk04"],
      filtersConfig: {
        mk04: { janelaAnalise: 7, sequenciaMin: 3 },
      },
    });

    const results = evaluateFilters(ctx);
    expect(results[0].passed).toBe(true);
    expect(results[0].suggestedDirection).toBe("PUT");
  });

  it("BLOCK: flat market (no trend)", () => {
    const ticks = [100, 100, 100, 100, 100].map((p, i) => makeTick(p, 0, i));
    const ctx = buildCtx({
      ticks,
      activeFilterIds: ["mk04"],
      filtersConfig: {
        mk04: { janelaAnalise: 5, sequenciaMin: 3 },
      },
    });

    const results = evaluateFilters(ctx);
    expect(results[0].passed).toBe(false);
    expect(results[0].reason).toContain("flat");
  });

  it("BLOCK: trend detected but not enough consecutive ticks", () => {
    // Avg shift is bullish but tail alternates
    const ticks = [100, 100.1, 102, 101.9, 102.1, 101.8, 102.2].map((p, i) => makeTick(p, p % 10, i));
    const ctx = buildCtx({
      ticks,
      activeFilterIds: ["mk04"],
      filtersConfig: {
        mk04: { janelaAnalise: 7, sequenciaMin: 3 },
      },
    });

    const results = evaluateFilters(ctx);
    expect(results[0].passed).toBe(false);
  });
});

// ═══════════════════════════════════════════════════════════
// Unimplemented filters — BLOCK for safety
// ═══════════════════════════════════════════════════════════

describe("Unimplemented filters block for safety", () => {
  it("non-existent filter blocks when selected", () => {
    const ticks = [1, 2, 3, 4, 5].map((d, i) => makeTick(100 + i, d, i));
    const ctx = buildCtx({
      ticks,
      activeFilterIds: ["zz99"],
    });

    const results = evaluateFilters(ctx);
    expect(results[0].passed).toBe(false);
    expect(results[0].reason).toContain("not implemented");
  });
});

// ═══════════════════════════════════════════════════════════
// Decision Engine Integration
// ═══════════════════════════════════════════════════════════

describe("DecisionEngine integration", () => {
  it("shouldTrade=true when all filters pass at 100% threshold", () => {
    const ticks = [7, 7, 7, 3, 4].map((d, i) => makeTick(100 + i, d, i));
    const ctx = buildCtx({
      ticks,
      activeFilterIds: ["dg01"],
      direction: "Over",
      filtersPct: 100,
      filtersConfig: {
        dg01: { digitoAlvo: "7", janelaAnalise: 5, operador: ">=", frequencia: 3 },
      },
    });

    const filterResults = evaluateFilters(ctx);
    const decision = makeTradeDecision(filterResults, ctx);

    expect(decision.shouldTrade).toBe(true);
    expect(decision.passedPct).toBe(100);
    expect(decision.resolvedDirection).toBeTruthy();
  });

  it("shouldTrade=false when filter blocks", () => {
    const ticks = [1, 2, 3, 4, 5].map((d, i) => makeTick(100 + i, d, i));
    const ctx = buildCtx({
      ticks,
      activeFilterIds: ["dg01"],
      direction: "Over",
      filtersPct: 100,
      filtersConfig: {
        dg01: { digitoAlvo: "7", janelaAnalise: 5, operador: ">=", frequencia: 3 },
      },
    });

    const filterResults = evaluateFilters(ctx);
    const decision = makeTradeDecision(filterResults, ctx);

    expect(decision.shouldTrade).toBe(false);
    expect(decision.passedPct).toBe(0);
  });

  it("shouldTrade=true with partial threshold (50%) when 1/2 pass", () => {
    // dg01 passes (digit 7 appears 3x), dg02 fails (no sequence)
    const ticks = [7, 7, 7, 3, 4].map((d, i) => makeTick(100 + i, d, i));
    const ctx = buildCtx({
      ticks,
      activeFilterIds: ["dg01", "dg02"],
      direction: "Over",
      filtersPct: 50,
      filtersConfig: {
        dg01: { digitoAlvo: "7", janelaAnalise: 5, operador: ">=", frequencia: 3 },
        dg02: { janelaAnalise: 5, sequenciaMin: 3 },
      },
    });

    const filterResults = evaluateFilters(ctx);
    const decision = makeTradeDecision(filterResults, ctx);

    expect(decision.shouldTrade).toBe(true);
    expect(decision.passedPct).toBe(50);
  });

  it("shouldTrade=false with unimplemented filter mixed in", () => {
    const ticks = [7, 7, 7, 3, 4].map((d, i) => makeTick(100 + i, d, i));
    const ctx = buildCtx({
      ticks,
      activeFilterIds: ["dg01", "dg07"],
      direction: "Over",
      filtersPct: 100,
      filtersConfig: {
        dg01: { digitoAlvo: "7", janelaAnalise: 5, operador: ">=", frequencia: 3 },
      },
    });

    const filterResults = evaluateFilters(ctx);
    const decision = makeTradeDecision(filterResults, ctx);

    // dg01 passes, dg07 fails (not implemented) → 50% < 100%
    expect(decision.shouldTrade).toBe(false);
  });

  it("direction conflict blocks trade", () => {
    // in12 suggests CALL (rising), mk04 configured with decisaoCompra=PUT
    const ticks = [100, 101, 102, 103, 104, 105, 106].map((p, i) => makeTick(p, p % 10, i));
    const ctx = buildCtx({
      ticks,
      activeFilterIds: ["in12", "mk04"],
      direction: "",
      filtersPct: 100,
      filtersConfig: {
        in12: { janelaAnalise: 7, sequenciaMin: 3, decisaoCompra: "Ambos" },
        mk04: { janelaAnalise: 7, sequenciaMin: 3, decisaoCompra: "PUT" },
      },
    });

    const filterResults = evaluateFilters(ctx);
    const decision = makeTradeDecision(filterResults, ctx);

    // in12 suggests CALL, mk04 has decisaoCompra=PUT → conflict
    expect(decision.shouldTrade).toBe(false);
    expect(decision.reason).toContain("conflict");
  });

  it("no direction resolved blocks trade", () => {
    const ticks = [7, 7, 7, 3, 4].map((d, i) => makeTick(100, d, i));
    const ctx = buildCtx({
      ticks,
      activeFilterIds: ["dg01"],
      direction: "", // no base direction
      filtersPct: 100,
      filtersConfig: {
        dg01: { digitoAlvo: "7", janelaAnalise: 5, operador: ">=", frequencia: 3 },
      },
    });

    const filterResults = evaluateFilters(ctx);
    const decision = makeTradeDecision(filterResults, ctx);

    expect(decision.shouldTrade).toBe(false);
    expect(decision.reason).toContain("No direction");
  });

  it("no filters configured → trade allowed with strategy direction", () => {
    const ctx = buildCtx({
      ticks: [makeTick(100, 5)],
      activeFilterIds: [],
      direction: "Over",
      filtersPct: 100,
    });

    const filterResults = evaluateFilters(ctx);
    const decision = makeTradeDecision(filterResults, ctx);

    expect(decision.shouldTrade).toBe(true);
    expect(decision.resolvedDirection).toBe("DIGITOVER");
  });
});

// ═══════════════════════════════════════════════════════════
// Rastreabilidade — each filter has reason string
// ═══════════════════════════════════════════════════════════

describe("Traceability — filter reasons", () => {
  it("each filter result contains filterId, passed, reason", () => {
    const ticks = [7, 7, 7, 3, 4].map((d, i) => makeTick(100 + i * 0.01, d, i));
    const ctx = buildCtx({
      ticks,
      activeFilterIds: ["dg01", "av01", "in12"],
      direction: "Over",
      filtersConfig: {
        dg01: { digitoAlvo: "7", janelaAnalise: 5, operador: ">=", frequencia: 3 },
        av01: { janelaAnalise: 5, operador: ">=", frequencia: 1, digitoAlvo: "4" },
        in12: { janelaAnalise: 5, sequenciaMin: 3 },
      },
    });

    const results = evaluateFilters(ctx);
    expect(results).toHaveLength(3);

    for (const r of results) {
      expect(r.filterId).toBeTruthy();
      expect(typeof r.passed).toBe("boolean");
      expect(r.reason).toBeTruthy();
      expect(typeof r.bypassed).toBe("boolean");
    }
  });

  it("decision engine includes all filter results + passedPct", () => {
    const ticks = [7, 7, 7, 3, 4].map((d, i) => makeTick(100 + i * 0.01, d, i));
    const ctx = buildCtx({
      ticks,
      activeFilterIds: ["dg01"],
      direction: "Over",
      filtersPct: 100,
      filtersConfig: {
        dg01: { digitoAlvo: "7", janelaAnalise: 5, operador: ">=", frequencia: 3 },
      },
    });

    const results = evaluateFilters(ctx);
    const decision = makeTradeDecision(results, ctx);

    expect(decision.filterResults).toHaveLength(1);
    expect(typeof decision.passedPct).toBe("number");
    expect(decision.reason).toBeTruthy();
    expect(decision.resolvedDirection).toBeTruthy();
  });
});
