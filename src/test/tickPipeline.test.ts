/**
 * tickPipeline.test.ts
 *
 * Tests for the extracted tick pipeline guards.
 * Exercises REAL code from tickPipeline.ts — no manual payload recreation.
 */

import { describe, it, expect } from "vitest";
import {
  evaluateTickGuards,
  acquireTickGuard,
  releaseTickGuard,
} from "../../worker/src/execution/strategyEngine/tickPipeline";
import { CircularBuffer, Tick } from "../../worker/src/infra/circularBuffer";

function makeTick(price = 1.2345, digit = 5, ts = Date.now() / 1000): Tick {
  return { price, digit, timestamp: ts };
}

function makeRuntime(overrides: Record<string, unknown> = {}): any {
  return {
    sessionId: "sess-test-001",
    userId: "user-001",
    status: "running",
    tradeLock: false,
    isProcessingTick: false,
    lastTradeAt: null,
    lastOutcome: null,
    emRecuperacao: false,
    currentTradingMode: "normal",
    currentContractId: null,
    strategyConfig: {},
    tickBuffer: new CircularBuffer<Tick>(100),
    eventIndex: 0,
    ...overrides,
  };
}

describe("tickPipeline — evaluateTickGuards", () => {
  it("returns 'process' when all guards pass", () => {
    const runtime = makeRuntime();
    // Add enough ticks
    for (let i = 0; i < 10; i++) runtime.tickBuffer.push(makeTick());
    const result = evaluateTickGuards(runtime, 5);
    expect(result.action).toBe("process");
  });

  it("returns skip/paused when session is paused", () => {
    const runtime = makeRuntime({ status: "paused" });
    const result = evaluateTickGuards(runtime, 0);
    expect(result.action).toBe("skip");
    expect(result).toHaveProperty("reason", "paused");
  });

  it("returns skip/trade_lock when tradeLock is active", () => {
    const runtime = makeRuntime({ tradeLock: true });
    const result = evaluateTickGuards(runtime, 0);
    expect(result.action).toBe("skip");
    expect(result).toHaveProperty("reason", "trade_lock");
  });

  it("returns skip/delay when delay is active", () => {
    const runtime = makeRuntime({
      lastTradeAt: Date.now() - 1000, // 1s ago
      lastOutcome: "win",
      strategyConfig: {
        delay_win: 5,
        delay_segundos: 10,
      },
    });
    const result = evaluateTickGuards(runtime, 0);
    expect(result.action).toBe("skip");
    expect(result).toHaveProperty("reason", "delay");
  });

  it("returns skip/insufficient_ticks when buffer is too small", () => {
    const runtime = makeRuntime();
    runtime.tickBuffer.push(makeTick());
    const result = evaluateTickGuards(runtime, 20);
    expect(result.action).toBe("skip");
    expect(result).toHaveProperty("reason", "insufficient_ticks");
  });

  it("checks guards in priority order: paused > trade_lock", () => {
    const runtime = makeRuntime({ status: "paused", tradeLock: true });
    const result = evaluateTickGuards(runtime, 0);
    expect(result).toHaveProperty("reason", "paused");
  });

  it("checks guards in priority order: trade_lock > delay", () => {
    const runtime = makeRuntime({
      tradeLock: true,
      lastTradeAt: Date.now() - 1000,
      lastOutcome: "win",
      strategyConfig: { delay_win: 5, delay_segundos: 10 },
    });
    const result = evaluateTickGuards(runtime, 0);
    expect(result).toHaveProperty("reason", "trade_lock");
  });
});

describe("tickPipeline — acquireTickGuard / releaseTickGuard", () => {
  it("acquires guard and blocks reentry", () => {
    const runtime = makeRuntime();
    expect(acquireTickGuard(runtime)).toBe(true);
    expect(runtime.isProcessingTick).toBe(true);
    expect(acquireTickGuard(runtime)).toBe(false); // blocked
  });

  it("releases guard", () => {
    const runtime = makeRuntime({ isProcessingTick: true });
    releaseTickGuard(runtime);
    expect(runtime.isProcessingTick).toBe(false);
  });

  it("acquire → release → acquire works", () => {
    const runtime = makeRuntime();
    expect(acquireTickGuard(runtime)).toBe(true);
    releaseTickGuard(runtime);
    expect(acquireTickGuard(runtime)).toBe(true);
  });

  it("release in finally pattern works even after error", () => {
    const runtime = makeRuntime();
    acquireTickGuard(runtime);
    try {
      throw new Error("simulated error");
    } catch {
      // expected
    } finally {
      releaseTickGuard(runtime);
    }
    expect(runtime.isProcessingTick).toBe(false);
    expect(acquireTickGuard(runtime)).toBe(true);
  });
});
