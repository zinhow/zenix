import { describe, it, expect } from "vitest";
import type { TickPipelineContext } from "../../worker/src/execution/strategyEngine/tickProcessor";
import type { Tick } from "../../worker/src/infra/circularBuffer";

import "../../worker/src/filters/impl/mk03";

import { evaluateFilters } from "../../worker/src/filters/filterEngine";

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

describe("mk03 — Região de Spike", () => {
  it("PASS when current price is near a spike zone", () => {
    // 25 ticks with gentle trend + a spike, then price returns near spike
    const prices = Array.from({ length: 20 }, (_, i) => 100 + i * 0.01);
    prices[10] = 100.5; // big spike
    prices.push(100.48); // close to spike zone
    const ticks = prices.map((p) => makeTick(p, Math.round(p * 100) % 10));
    const ctx = makeCtx({ ticks, prices });
    const r = evalSingle("mk03", ctx, { janelaAnalise: 25, multiplicador: 2, limiar: 10 });
    expect(r.passed).toBe(true);
    expect(r.reason).toContain("PASS");
    expect(r.suggestedDirection).toBeUndefined();
  });

  it("FAIL when no spikes exist in window", () => {
    const prices = Array.from({ length: 25 }, (_, i) => 100 + i * 0.01);
    const ticks = prices.map((p) => makeTick(p, Math.round(p * 100) % 10));
    const ctx = makeCtx({ ticks, prices });
    const r = evalSingle("mk03", ctx, { janelaAnalise: 20, multiplicador: 2, limiar: 10 });
    expect(r.passed).toBe(false);
    expect(r.reason).toContain("FAIL");
  });

  it("FAIL when spikes exist but price is far from all zones", () => {
    // Create data where spike is far from current price
    const prices = Array.from({ length: 20 }, (_, i) => 100 + i * 0.01);
    prices[5] = 102; // spike far up
    // Current price at ~100.20 (end of gentle trend) — far from 102
    prices.push(100.20);
    const ticks = prices.map((p) => makeTick(p, Math.round(p * 100) % 10));
    const ctx = makeCtx({ ticks, prices });
    // proximityPct=2% of range (~2), so threshold=0.04. dist=1.8/2=90% >> 2%
    const r = evalSingle("mk03", ctx, { janelaAnalise: 25, multiplicador: 2, limiar: 2 });
    expect(r.passed).toBe(false);
    expect(r.reason).toContain("FAIL");
  });

  it("FAIL with insufficient data", () => {
    const prices = [100, 100.01, 100.02];
    const ticks = prices.map((p) => makeTick(p, 0));
    const ctx = makeCtx({ ticks, prices });
    const r = evalSingle("mk03", ctx, { janelaAnalise: 20, multiplicador: 2, limiar: 10 });
    expect(r.passed).toBe(false);
    expect(r.reason).toContain("insufficient");
  });

  it("FAIL with zero range (flat prices)", () => {
    const prices = Array.from({ length: 25 }, () => 100);
    const ticks = prices.map((p) => makeTick(p, 0));
    const ctx = makeCtx({ ticks, prices });
    const r = evalSingle("mk03", ctx, { janelaAnalise: 20, multiplicador: 2, limiar: 10 });
    expect(r.passed).toBe(false);
    expect(r.reason).toContain("FAIL");
  });

  it("uses default config values when not provided", () => {
    const prices = Array.from({ length: 25 }, (_, i) => 100 + i * 0.01);
    prices[10] = 100.5;
    prices.push(100.48);
    const ticks = prices.map((p) => makeTick(p, 0));
    const ctx = makeCtx({ ticks, prices });
    const r = evalSingle("mk03", ctx, {});
    expect(r.filterId).toBe("mk03");
    expect(typeof r.passed).toBe("boolean");
  });

  it("never returns suggestedDirection", () => {
    const prices = Array.from({ length: 15 }, (_, i) => 100 + i * 0.01);
    prices[10] = 100.5;
    prices.push(100.48);
    const ticks = prices.map((p) => makeTick(p, 0));
    const ctx = makeCtx({ ticks, prices });
    const r = evalSingle("mk03", ctx, { janelaAnalise: 20, multiplicador: 2, limiar: 10 });
    expect(r.suggestedDirection).toBeUndefined();
  });

  it("PASS with multiple spike zones — nearest one matters", () => {
    const prices = Array.from({ length: 20 }, (_, i) => 100 + i * 0.01);
    prices[5] = 101;   // spike 1
    prices[12] = 100.8; // spike 2
    prices.push(100.78); // close to spike 2
    const ticks = prices.map((p) => makeTick(p, 0));
    const ctx = makeCtx({ ticks, prices });
    const r = evalSingle("mk03", ctx, { janelaAnalise: 25, multiplicador: 2, limiar: 10 });
    expect(r.passed).toBe(true);
    expect(r.reason).toContain("PASS");
  });
});

describe("mk03 inventory check", () => {
  it("mk03 is now in IMPLEMENTED_FILTER_IDS", async () => {
    const { IMPLEMENTED_FILTER_IDS } = await import("../../src/lib/implementedFilters");
    expect(IMPLEMENTED_FILTER_IDS.has("mk03")).toBe(true);
  });
});
