/**
 * Integration Test — onTick uses unified evaluateTickGuards()
 *
 * Proves the REAL onTick pipeline delegates to the central guard function
 * in tickPipeline.ts, eliminating the previous inline duplication.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

// ── Spy on evaluateTickGuards to prove it's called by onTick ──
const evaluateTickGuardsSpy = vi.fn();

vi.mock("../../worker/src/execution/strategyEngine/tickPipeline", async (importOriginal) => {
  const original = await importOriginal<typeof import("../../worker/src/execution/strategyEngine/tickPipeline")>();
  return {
    ...original,
    evaluateTickGuards: (...args: Parameters<typeof original.evaluateTickGuards>) => {
      const result = original.evaluateTickGuards(...args);
      evaluateTickGuardsSpy(args, result);
      return result;
    },
  };
});

vi.mock("../../worker/src/execution/strategyEngine/riskEngine", () => ({
  evaluateRisk: vi.fn().mockReturnValue({ action: "allow_trade" }),
}));

vi.mock("../../worker/src/infra/engineLogger", () => ({
  emitEngineLog: vi.fn(),
  emitThrottledLog: vi.fn(),
}));

vi.mock("../../worker/src/infra/supabaseClient", () => ({
  getSupabase: () => ({
    from: () => ({
      update: () => ({ eq: () => Promise.resolve({ error: null }) }),
      insert: () => ({ select: () => ({ single: () => Promise.resolve({ data: null, error: null }) }) }),
      upsert: () => Promise.resolve({ error: null }),
    }),
  }),
}));

vi.mock("../../worker/src/infra/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

import { StrategyEngine } from "../../worker/src/execution/strategyEngine/index";
import { SessionRuntime } from "../../worker/src/sessions/sessionTypes";
import { CircularBuffer } from "../../worker/src/infra/circularBuffer";
import { emitThrottledLog } from "../../worker/src/infra/engineLogger";

const mockedEmitThrottled = vi.mocked(emitThrottledLog);

function buildRuntime(overrides: Partial<SessionRuntime> = {}): SessionRuntime {
  return {
    sessionId: "guard-test-session",
    userId: "guard-test-user",
    sessionType: "strategy",
    strategyId: "guard-test-strategy",
    status: "running",
    engine: null,
    derivClient: { accountBalance: 1000 } as any,
    tickStream: null,
    tickBuffer: new CircularBuffer(100),
    strategyConfig: { perfil_risco: "moderado" },
    derivToken: "test-token",
    lastActivityAt: Date.now(),
    tradeLock: false,
    currentContractId: null,
    heartbeatTimer: null,
    lucroAtual: 0,
    lucroMaximo: 0,
    consecutiveLosses: 0,
    consecutiveWins: 0,
    totalTrades: 0,
    totalWins: 0,
    totalLosses: 0,
    pausaTimer: null,
    emRecuperacao: false,
    valorRecuperar: 0,
    parcelaAtual: 0,
    nextRecoveryStake: 0,
    emRecuperacaoParcelada: false,
    prejuizoAcumuladoCiclo: 0,
    parcelasExecutadas: 0,
    consecutiveLossesRecovery: 0,
    lastTradeAt: null,
    lastOutcome: null,
    lastTradePayout: null,
    lastTradeStake: null,
    initialTradingMode: "normal",
    currentTradingMode: "normal",
    recoveryNormalLosses: 0,
    recoveryActivations: 0,
    pauseCount: 0,
    maxConsecutiveLosses: 0,
    lucroMinimo: 0,
    isProcessingTick: false,
    eventIndex: 0,
    saldoInicial: 1000,
    exposureAtual: 0,
    ...overrides,
  };
}

const tick = { price: 1.2345, digit: 5, timestamp: Date.now() };

describe("onTick — unified guard integration", () => {
  let engine: StrategyEngine;

  beforeEach(() => {
    vi.clearAllMocks();
    engine = new StrategyEngine();
  });

  // ── PROOF: evaluateTickGuards is called from onTick ──
  it("calls evaluateTickGuards from the real onTick path", async () => {
    const runtime = buildRuntime({ status: "paused" });
    await engine.onTick(tick, runtime);

    expect(evaluateTickGuardsSpy).toHaveBeenCalledTimes(1);
    const [args, result] = evaluateTickGuardsSpy.mock.calls[0];
    expect(args[0]).toBe(runtime); // first arg is the runtime
    expect(result.action).toBe("skip");
    expect(result.reason).toBe("paused");
  });

  // ── Guard 1: paused → blocks tick, emits paused_tick_skipped ──
  it("paused session blocks tick via central guard", async () => {
    const runtime = buildRuntime({ status: "paused" });
    await engine.onTick(tick, runtime);

    const pausedEvents = mockedEmitThrottled.mock.calls.filter(
      (c) => (c[0] as any).eventType === "paused_tick_skipped"
    );
    expect(pausedEvents.length).toBeGreaterThanOrEqual(1);
  });

  // ── Guard 2: tradeLock → blocks tick, emits trade_lock_tick_skipped ──
  it("tradeLock blocks tick via central guard", async () => {
    const runtime = buildRuntime({ tradeLock: true });
    await engine.onTick(tick, runtime);

    expect(evaluateTickGuardsSpy).toHaveBeenCalledTimes(1);
    const [, result] = evaluateTickGuardsSpy.mock.calls[0];
    expect(result.action).toBe("skip");
    expect(result.reason).toBe("trade_lock");

    const lockEvents = mockedEmitThrottled.mock.calls.filter(
      (c) => (c[0] as any).eventType === "trade_lock_tick_skipped"
    );
    expect(lockEvents.length).toBeGreaterThanOrEqual(1);
  });

  // ── Guard 3: delay → blocks tick, emits delay_active ──
  it("delay blocks tick via central guard", async () => {
    const runtime = buildRuntime({
      lastTradeAt: Date.now(), // just traded
      lastOutcome: "win",
      strategyConfig: {
        perfil_risco: "moderado",
        delay_win: 1,
        delay_segundos: 30, // 30s delay
      },
    });
    await engine.onTick(tick, runtime);

    expect(evaluateTickGuardsSpy).toHaveBeenCalledTimes(1);
    const [, result] = evaluateTickGuardsSpy.mock.calls[0];
    expect(result.action).toBe("skip");
    expect(result.reason).toBe("delay");

    const delayEvents = mockedEmitThrottled.mock.calls.filter(
      (c) => (c[0] as any).eventType === "delay_active"
    );
    expect(delayEvents.length).toBeGreaterThanOrEqual(1);
  });

  // ── Guard 4: insufficient ticks → REAL block via central guard ──
  it("insufficient ticks blocks tick via central guard with data_collection event", async () => {
    const runtime = buildRuntime({
      strategyConfig: {
        perfil_risco: "moderado",
        filtros_entrada: ["dg01"], // dg01 requires 5 ticks
        filtros_entrada_config: {},
      },
    });
    // Buffer has only 1 tick (from onTick push) but dg01 needs 5
    // Force requiredTicksEntrada = 5 via the private field (same as initialize would)
    (engine as any).requiredTicksEntrada = 5;

    await engine.onTick(tick, runtime);

    // Guard was called and returned skip/insufficient_ticks
    expect(evaluateTickGuardsSpy).toHaveBeenCalledTimes(1);
    const [args, result] = evaluateTickGuardsSpy.mock.calls[0];
    expect(args[1]).toBe(5); // requiredTicks passed to guard
    expect(result.action).toBe("skip");
    expect(result.reason).toBe("insufficient_ticks");

    // data_collection event was emitted
    const dataCollectionEvents = mockedEmitThrottled.mock.calls.filter(
      (c) => (c[0] as any).eventType === "data_collection"
    );
    expect(dataCollectionEvents.length).toBeGreaterThanOrEqual(1);
  });

  // ── Guard pass → pipeline continues ──
  it("when all guards pass, evaluateTickGuards returns process", async () => {
    const runtime = buildRuntime();
    await engine.onTick(tick, runtime);

    expect(evaluateTickGuardsSpy).toHaveBeenCalledTimes(1);
    const [, result] = evaluateTickGuardsSpy.mock.calls[0];
    expect(result.action).toBe("process");
  });

  // ── Reentrance guard (acquireTickGuard) prevents double processing ──
  it("reentrance guard prevents concurrent onTick execution", async () => {
    const runtime = buildRuntime({ isProcessingTick: true });
    await engine.onTick(tick, runtime);

    // evaluateTickGuards should NOT be called — blocked by acquireTickGuard before
    expect(evaluateTickGuardsSpy).not.toHaveBeenCalled();
  });
});
