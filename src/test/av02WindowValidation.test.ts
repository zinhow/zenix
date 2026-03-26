/**
 * av02 (and av01) Window Validation Tests
 * 
 * Cenário A: janelaAnalise = 1 → filtro normaliza para 2, não bloqueia por invalidez
 * Cenário B: janelaAnalise = 2 → filtro opera normalmente
 * Cenário C: estratégia antiga com janelaAnalise = 1 → filtro corrige defensivamente
 */
import { describe, it, expect } from "vitest";
import { registerFilter } from "../../worker/src/filters/filterEngine";

// Side-effect imports to register filters
import "../../worker/src/filters/impl/av01";
import "../../worker/src/filters/impl/av02";

import type { TickPipelineContext } from "../../worker/src/execution/strategyEngine/tickProcessor";
import type { Tick } from "../../worker/src/infra/circularBuffer";
import { evaluateFilters } from "../../worker/src/filters/filterEngine";

const makeTick = (price: number, digit: number, epoch: number): Tick => ({
  price, digit, timestamp: epoch,
});

const buildCtx = (overrides: Partial<TickPipelineContext>): TickPipelineContext => ({
  tick: makeTick(100, 5, 1),
  ticks: [],
  prices: [],
  digits: [],
  tradeType: "DIGITOVER",
  direction: "Over",
  strategyConfig: {},
  filtersConfig: {},
  filtersPct: 100,
  activeFilterIds: [],
  tradingMode: "normal",
  ...overrides,
});

describe("av01/av02 — Window minimum enforcement", () => {
  // Cenário A: janelaAnalise = 1 → must normalize to 2, not block with "insufficient data"
  it("Cenário A: av02 com janelaAnalise=1 normaliza para 2 e opera", () => {
    const ticks = [makeTick(100.01, 3, 1), makeTick(100.02, 7, 2), makeTick(100.03, 5, 3)];
    const ctx = buildCtx({
      ticks,
      activeFilterIds: ["av02"],
      direction: "Over",
      filtersConfig: { av02: { janelaAnalise: 1, operador: ">=", frequencia: 1, digitoAlvo: "4" } },
    });

    const results = evaluateFilters(ctx);
    const av02Result = results.find(r => r.filterId === "av02");
    expect(av02Result).toBeDefined();
    expect(av02Result!.reason).not.toContain("insufficient data");
  });

  it("Cenário A: av01 com janelaAnalise=1 normaliza para 2 e opera", () => {
    const ticks = [makeTick(100.01, 3, 1), makeTick(100.02, 7, 2), makeTick(100.03, 5, 3)];
    const ctx = buildCtx({
      ticks,
      activeFilterIds: ["av01"],
      direction: "Over",
      filtersConfig: { av01: { janelaAnalise: 1, operador: ">=", frequencia: 1, digitoAlvo: "4" } },
    });

    const results = evaluateFilters(ctx);
    const av01Result = results.find(r => r.filterId === "av01");
    expect(av01Result).toBeDefined();
    expect(av01Result!.reason).not.toContain("insufficient data");
  });

  // Cenário B: janelaAnalise = 2 → operates normally
  it("Cenário B: av02 com janelaAnalise=2 opera normalmente", () => {
    const ticks = [makeTick(100.01, 3, 1), makeTick(100.02, 2, 2), makeTick(100.03, 1, 3)];
    const ctx = buildCtx({
      ticks,
      activeFilterIds: ["av02"],
      direction: "Over",
      filtersConfig: { av02: { janelaAnalise: 2, operador: ">=", frequencia: 1, digitoAlvo: "4" } },
    });

    const results = evaluateFilters(ctx);
    const av02Result = results.find(r => r.filterId === "av02");
    expect(av02Result).toBeDefined();
    expect(av02Result!.reason).toContain("virtual losses");
    expect(av02Result!.reason).not.toContain("insufficient data");
  });

  // Cenário C: buffer com apenas 1 tick → proteção mantida
  it("Cenário C: av02 com buffer de apenas 1 tick retorna insufficient data", () => {
    const ticks = [makeTick(100.01, 3, 1)]; // only 1 tick in buffer
    const ctx = buildCtx({
      ticks,
      activeFilterIds: ["av02"],
      direction: "Over",
      filtersConfig: { av02: { janelaAnalise: 5, operador: ">=", frequencia: 1, digitoAlvo: "4" } },
    });

    const results = evaluateFilters(ctx);
    const av02Result = results.find(r => r.filterId === "av02");
    expect(av02Result).toBeDefined();
    expect(av02Result!.reason).toContain("insufficient data");
    expect(av02Result!.passed).toBe(false);
  });

  it("Cenário D: av02 usa digit_prediction da estratégia quando legado trouxer digitoAlvo inválido", () => {
    const ticks = [makeTick(100.01, 4, 1), makeTick(100.02, 1, 2)];
    const ctx = buildCtx({
      ticks,
      activeFilterIds: ["av02"],
      direction: "Over",
      strategyConfig: { digit_prediction_entrada: "1" },
      filtersConfig: {
        av02: {
          janelaAnalise: 2,
          operador: "==",
          frequencia: 1,
          digitoAlvo: "0,1",
          strategyDigitPrediction: "1",
        },
      },
    });

    const results = evaluateFilters(ctx);
    const av02Result = results.find(r => r.filterId === "av02");
    expect(av02Result).toBeDefined();
    expect(av02Result!.passed).toBe(true);
    expect(av02Result!.reason).toContain("1 virtual losses in last 2 ticks");
  });
});
