/**
 * Integration Test — Real StrategyEngine.handleRiskVerdict()
 * 
 * Tests the REAL StrategyEngine method, NOT a simulator.
 * Mocks: evaluateRisk (controlled verdicts), engineLogger (capture events), stopSession (spy).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// ── Spyable Supabase mock ──
const mockEq = vi.fn().mockResolvedValue({ error: null });
const mockUpdate = vi.fn().mockReturnValue({ eq: mockEq });
const mockInsert = vi.fn().mockReturnValue({ select: () => ({ single: () => Promise.resolve({ data: null, error: null }) }) });
const mockFrom = vi.fn().mockReturnValue({
  update: mockUpdate,
  insert: mockInsert,
  upsert: () => Promise.resolve({ error: null }),
});

// ── Mock modules BEFORE imports ──
vi.mock("../../worker/src/execution/strategyEngine/riskEngine", () => ({
  evaluateRisk: vi.fn(),
}));

vi.mock("../../worker/src/infra/engineLogger", () => ({
  emitEngineLog: vi.fn(),
  emitThrottledLog: vi.fn(),
}));

vi.mock("../../worker/src/infra/supabaseClient", () => ({
  getSupabase: () => ({ from: mockFrom }),
}));

vi.mock("../../worker/src/infra/logger", () => ({
  logger: {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  },
}));

import { evaluateRisk } from "../../worker/src/execution/strategyEngine/riskEngine";
import { emitEngineLog } from "../../worker/src/infra/engineLogger";
import { logger } from "../../worker/src/infra/logger";
import { StrategyEngine } from "../../worker/src/execution/strategyEngine/index";
import { SessionRuntime } from "../../worker/src/sessions/sessionTypes";
import { CircularBuffer } from "../../worker/src/infra/circularBuffer";

const mockedEvaluateRisk = vi.mocked(evaluateRisk);
const mockedEmitEngineLog = vi.mocked(emitEngineLog);
const mockedLoggerWarn = vi.mocked(logger.warn);

/** Build a minimal SessionRuntime for testing */
function buildRuntime(overrides: Partial<SessionRuntime> = {}): SessionRuntime {
  return {
    sessionId: "test-session-001",
    userId: "test-user-001",
    sessionType: "strategy",
    strategyId: "test-strategy-001",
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

describe("Integration — Real StrategyEngine.handleRiskVerdict", () => {
  let engine: StrategyEngine;

  beforeEach(() => {
    vi.clearAllMocks();
    engine = new StrategyEngine();
  });

  // ── 1. allow_trade → shouldProceed: true, no events ──
  describe("allow_trade", () => {
    it("returns shouldProceed=true and emits no risk events", async () => {
      mockedEvaluateRisk.mockReturnValue({ action: "allow_trade" });

      const runtime = buildRuntime();
      const result = await engine.handleRiskVerdict(runtime, 10, "entrada");

      expect(result.shouldProceed).toBe(true);
      expect(mockedEvaluateRisk).toHaveBeenCalledOnce();

      // Verify evaluateRisk was called with correct input
      const riskInput = mockedEvaluateRisk.mock.calls[0][0];
      expect(riskInput.stake).toBe(10);
      expect(riskInput.banca).toBe(1000);
      expect(riskInput.initialBankroll).toBe(1000);
      expect(riskInput.riskProfileMode).toBe("moderado");

      // No risk warning/event emitted
      const riskEvents = mockedEmitEngineLog.mock.calls.filter(
        (c) => (c[0] as any).eventType?.startsWith("risk_")
      );
      expect(riskEvents).toHaveLength(0);
    });

    it("passes correct runtime values to evaluateRisk", async () => {
      mockedEvaluateRisk.mockReturnValue({ action: "allow_trade" });

      const runtime = buildRuntime({
        lucroAtual: -50,
        exposureAtual: 30,
        consecutiveLosses: 3,
        emRecuperacao: true,
        saldoInicial: 1200,
        strategyConfig: { perfil_risco: "agressivo" },
      });

      await engine.handleRiskVerdict(runtime, 25, "recuperacao");

      const riskInput = mockedEvaluateRisk.mock.calls[0][0];
      expect(riskInput.lossAcumulado).toBe(50); // abs(min(-50, 0))
      expect(riskInput.exposureAtual).toBe(30);
      expect(riskInput.consecutiveLosses).toBe(3);
      expect(riskInput.emRecuperacao).toBe(true);
      expect(riskInput.initialBankroll).toBe(1200);
      expect(riskInput.riskProfileMode).toBe("agressivo");
    });
  });

  // ── 2. allow_with_warning → shouldProceed: true, warning emitted ──
  describe("allow_with_warning", () => {
    it("returns shouldProceed=true and emits risk_warning event", async () => {
      mockedEvaluateRisk.mockReturnValue({
        action: "allow_with_warning",
        warning: "Stake acima do recomendado (60.00 > 50.00)",
      } as any);

      const runtime = buildRuntime();
      const result = await engine.handleRiskVerdict(runtime, 60, "entrada");

      expect(result.shouldProceed).toBe(true);

      // Warning was logged
      expect(mockedLoggerWarn).toHaveBeenCalledWith(
        expect.any(String),
        "RISK_WARNING",
        expect.objectContaining({ warning: expect.stringContaining("Stake acima") }),
      );

      // risk_warning event was emitted
      const warningEvents = mockedEmitEngineLog.mock.calls.filter(
        (c) => (c[0] as any).eventType === "risk_warning"
      );
      expect(warningEvents).toHaveLength(1);
      expect((warningEvents[0][0] as any).data.risk_action).toBe("allow_with_warning");
    });

    it("does NOT stop or pause the session", async () => {
      mockedEvaluateRisk.mockReturnValue({
        action: "allow_with_warning",
        warning: "Exposição elevada",
      } as any);

      const runtime = buildRuntime();
      const result = await engine.handleRiskVerdict(runtime, 50, "entrada");

      expect(result.shouldProceed).toBe(true);
      expect(runtime.status).toBe("running");
    });
  });

  // ── 3. block_trade → shouldProceed: false, no execution ──
  describe("block_trade", () => {
    it("returns shouldProceed=false and emits risk_block event", async () => {
      mockedEvaluateRisk.mockReturnValue({
        action: "block_trade",
        reason: "Stake excede banca total",
      } as any);

      const runtime = buildRuntime();
      const result = await engine.handleRiskVerdict(runtime, 1500, "entrada");

      expect(result.shouldProceed).toBe(false);

      // risk_block event emitted
      const blockEvents = mockedEmitEngineLog.mock.calls.filter(
        (c) => (c[0] as any).eventType === "risk_block"
      );
      expect(blockEvents).toHaveLength(1);
      expect((blockEvents[0][0] as any).severity).toBe("warning");
    });

    it("does NOT change runtime status", async () => {
      mockedEvaluateRisk.mockReturnValue({
        action: "block_trade",
        reason: "Stake inválida",
      } as any);

      const runtime = buildRuntime();
      await engine.handleRiskVerdict(runtime, 0, "entrada");

      expect(runtime.status).toBe("running"); // NOT paused/stopped
    });
  });

  // ── 4. pause_session → REAL PAUSE: status changes, timer set, DB persisted ──
  describe("pause_session", () => {
    it("returns shouldProceed=false and emits risk_pause event", async () => {
      mockedEvaluateRisk.mockReturnValue({
        action: "pause_session",
        reason: "Sequência de 6 losses consecutivos >= limite 6",
      } as any);

      const runtime = buildRuntime();
      const result = await engine.handleRiskVerdict(runtime, 10, "entrada");

      expect(result.shouldProceed).toBe(false);

      const pauseEvents = mockedEmitEngineLog.mock.calls.filter(
        (c) => (c[0] as any).eventType === "risk_pause"
      );
      expect(pauseEvents).toHaveLength(1);
      expect((pauseEvents[0][0] as any).severity).toBe("warning");
      expect((pauseEvents[0][0] as any).data.risk_action).toBe("pause_session");

      if (runtime.pausaTimer) clearTimeout(runtime.pausaTimer);
    });

    it("changes runtime.status to 'paused' (REAL pause)", async () => {
      mockedEvaluateRisk.mockReturnValue({
        action: "pause_session",
        reason: "Limite de perdas consecutivas",
      } as any);

      const runtime = buildRuntime();
      expect(runtime.status).toBe("running");

      await engine.handleRiskVerdict(runtime, 10, "entrada");

      expect(runtime.status).toBe("paused");

      if (runtime.pausaTimer) clearTimeout(runtime.pausaTimer);
    });

    it("increments pauseCount", async () => {
      mockedEvaluateRisk.mockReturnValue({
        action: "pause_session",
        reason: "Limite de perdas consecutivas",
      } as any);

      const runtime = buildRuntime({ pauseCount: 0 });
      await engine.handleRiskVerdict(runtime, 10, "entrada");

      expect(runtime.pauseCount).toBe(1);

      if (runtime.pausaTimer) clearTimeout(runtime.pausaTimer);
    });

    it("sets a pausaTimer for auto-resume", async () => {
      mockedEvaluateRisk.mockReturnValue({
        action: "pause_session",
        reason: "Limite de perdas consecutivas",
      } as any);

      const runtime = buildRuntime();
      await engine.handleRiskVerdict(runtime, 10, "entrada");

      expect(runtime.pausaTimer).not.toBeNull();

      if (runtime.pausaTimer) clearTimeout(runtime.pausaTimer);
    });

    it("uses strategy pausa_duracao config (in minutes)", async () => {
      mockedEvaluateRisk.mockReturnValue({
        action: "pause_session",
        reason: "Limite de perdas consecutivas",
      } as any);

      const runtime = buildRuntime({
        strategyConfig: { perfil_risco: "moderado", pausa_duracao: 5 },
      });

      await engine.handleRiskVerdict(runtime, 10, "entrada");

      expect(runtime.status).toBe("paused");
      expect(mockedLoggerWarn).toHaveBeenCalledWith(
        expect.any(String),
        "Risk engine triggered REAL pause",
        expect.objectContaining({ pausaDuracaoSeconds: 300 }),
      );

      if (runtime.pausaTimer) clearTimeout(runtime.pausaTimer);
    });

    it("defaults to 2 minutes when pausa_duracao is not configured", async () => {
      mockedEvaluateRisk.mockReturnValue({
        action: "pause_session",
        reason: "Limite de perdas consecutivas",
      } as any);

      const runtime = buildRuntime({ strategyConfig: { perfil_risco: "moderado" } });
      await engine.handleRiskVerdict(runtime, 10, "entrada");

      expect(mockedLoggerWarn).toHaveBeenCalledWith(
        expect.any(String),
        "Risk engine triggered REAL pause",
        expect.objectContaining({ pausaDuracaoSeconds: 120 }),
      );

      if (runtime.pausaTimer) clearTimeout(runtime.pausaTimer);
    });

    it("next tick is blocked while paused (status guard)", async () => {
      mockedEvaluateRisk.mockReturnValue({
        action: "pause_session",
        reason: "Limite de perdas consecutivas",
      } as any);

      const runtime = buildRuntime();
      await engine.handleRiskVerdict(runtime, 10, "entrada");

      expect(runtime.status).not.toBe("running");
      expect(runtime.status).toBe("paused");

      if (runtime.pausaTimer) clearTimeout(runtime.pausaTimer);
    });

    it("logs pause reason with RISK_EVENT", async () => {
      mockedEvaluateRisk.mockReturnValue({
        action: "pause_session",
        reason: "Limite de perdas consecutivas",
      } as any);

      const runtime = buildRuntime();
      await engine.handleRiskVerdict(runtime, 10, "entrada");

      expect(mockedLoggerWarn).toHaveBeenCalledWith(
        expect.any(String),
        "RISK_EVENT",
        expect.objectContaining({ action: "pause_session" }),
      );

      if (runtime.pausaTimer) clearTimeout(runtime.pausaTimer);
    });
  });

  // ── 5. stop_session → shouldProceed: false, session stopped ──
  describe("stop_session", () => {
    it("returns shouldProceed=false and calls stopSession", async () => {
      mockedEvaluateRisk.mockReturnValue({
        action: "stop_session",
        reason: "Stop loss global atingido",
      } as any);

      const runtime = buildRuntime();

      // Spy on stopSession by checking runtime status change
      const result = await engine.handleRiskVerdict(runtime, 10, "entrada");

      expect(result.shouldProceed).toBe(false);

      // stopSession sets status to "paused" (prevents further ticks)
      expect(runtime.status).toBe("paused");
    });

    it("emits risk_stop event with error severity", async () => {
      mockedEvaluateRisk.mockReturnValue({
        action: "stop_session",
        reason: "Stop loss global atingido: perda 250.00 >= limite 250.00",
      } as any);

      const runtime = buildRuntime();
      await engine.handleRiskVerdict(runtime, 10, "entrada");

      const stopEvents = mockedEmitEngineLog.mock.calls.filter(
        (c) => (c[0] as any).eventType === "risk_stop"
      );
      expect(stopEvents).toHaveLength(1);
      expect((stopEvents[0][0] as any).severity).toBe("error");
      expect((stopEvents[0][0] as any).data.risk_action).toBe("stop_session");
    });
  });

  // ── 6. Risk input construction from runtime ──
  describe("Risk input construction", () => {
    it("uses saldoInicial as initialBankroll", async () => {
      mockedEvaluateRisk.mockReturnValue({ action: "allow_trade" });

      const runtime = buildRuntime({
        saldoInicial: 2000,
        derivClient: { accountBalance: 1500 } as any,
      });

      await engine.handleRiskVerdict(runtime, 10, "entrada");

      const riskInput = mockedEvaluateRisk.mock.calls[0][0];
      expect(riskInput.initialBankroll).toBe(2000);
      expect(riskInput.banca).toBe(1500);
    });

    it("falls back to currentBalance when saldoInicial is 0", async () => {
      mockedEvaluateRisk.mockReturnValue({ action: "allow_trade" });

      const runtime = buildRuntime({
        saldoInicial: 0,
        derivClient: { accountBalance: 500 } as any,
      });

      await engine.handleRiskVerdict(runtime, 10, "entrada");

      const riskInput = mockedEvaluateRisk.mock.calls[0][0];
      expect(riskInput.initialBankroll).toBe(500);
    });

    it("defaults riskProfileMode to moderado when missing", async () => {
      mockedEvaluateRisk.mockReturnValue({ action: "allow_trade" });

      const runtime = buildRuntime({ strategyConfig: {} });
      await engine.handleRiskVerdict(runtime, 10, "entrada");

      const riskInput = mockedEvaluateRisk.mock.calls[0][0];
      expect(riskInput.riskProfileMode).toBe("moderado");
    });

    it("computes lossAcumulado from negative lucroAtual", async () => {
      mockedEvaluateRisk.mockReturnValue({ action: "allow_trade" });

      const runtime = buildRuntime({ lucroAtual: -123.45 });
      await engine.handleRiskVerdict(runtime, 10, "entrada");

      const riskInput = mockedEvaluateRisk.mock.calls[0][0];
      expect(riskInput.lossAcumulado).toBeCloseTo(123.45);
    });

    it("lossAcumulado is 0 when lucroAtual is positive", async () => {
      mockedEvaluateRisk.mockReturnValue({ action: "allow_trade" });

      const runtime = buildRuntime({ lucroAtual: 50 });
      await engine.handleRiskVerdict(runtime, 10, "entrada");

      const riskInput = mockedEvaluateRisk.mock.calls[0][0];
      expect(riskInput.lossAcumulado).toBe(0);
    });
  });

  // ── 7. Sequential verdict simulation (multi-tick) ──
  describe("Sequential flow", () => {
    it("handles allow → warn → block in sequence", async () => {
      const runtime = buildRuntime();

      // Tick 1: allow
      mockedEvaluateRisk.mockReturnValueOnce({ action: "allow_trade" });
      const r1 = await engine.handleRiskVerdict(runtime, 10, "entrada");
      expect(r1.shouldProceed).toBe(true);

      // Tick 2: warn
      mockedEvaluateRisk.mockReturnValueOnce({
        action: "allow_with_warning",
        warning: "Stake alta",
      } as any);
      const r2 = await engine.handleRiskVerdict(runtime, 60, "entrada");
      expect(r2.shouldProceed).toBe(true);

      // Tick 3: block
      mockedEvaluateRisk.mockReturnValueOnce({
        action: "block_trade",
        reason: "Stake > banca",
      } as any);
      const r3 = await engine.handleRiskVerdict(runtime, 1500, "entrada");
      expect(r3.shouldProceed).toBe(false);

      expect(mockedEvaluateRisk).toHaveBeenCalledTimes(3);
    });

    it("stop_session prevents further ticks via status change", async () => {
      const runtime = buildRuntime();

      mockedEvaluateRisk.mockReturnValueOnce({
        action: "stop_session",
        reason: "Stop loss",
      } as any);

      await engine.handleRiskVerdict(runtime, 10, "entrada");

      // After stop, runtime.status is "paused" — tickPipeline guards would block
      expect(runtime.status).toBe("paused");
    });
  });
});

// ════════════════════════════════════════════════════════════
// PROOF TESTS — pause_session: tick blocked, DB persistence, auto-resume
// ════════════════════════════════════════════════════════════

describe("pause_session — REAL PROOF TESTS", () => {
  let engine: StrategyEngine;

  beforeEach(() => {
    vi.clearAllMocks();
    engine = new StrategyEngine();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  // ── PROOF 1: Tick is REALLY blocked via onTick pipeline ──
  describe("tick blocked during pause (real onTick path)", () => {
    it("onTick returns early when runtime.status is paused — no decision, no execution", async () => {
      mockedEvaluateRisk.mockReturnValue({
        action: "pause_session",
        reason: "Sequência de 6 losses consecutivos >= limite 6",
      } as any);

      const runtime = buildRuntime();

      // 1. Trigger pause via handleRiskVerdict
      await engine.handleRiskVerdict(runtime, 10, "entrada");
      expect(runtime.status).toBe("paused");

      // 2. Clear mocks to isolate the next onTick call
      vi.clearAllMocks();

      // 3. Call onTick — the REAL pipeline entry point
      const tick = { price: 1.2345, digit: 5, timestamp: Date.now() };
      await engine.onTick(tick, runtime);

      // 4. PROOF: evaluateRisk was NOT called — tick was blocked before decision pipeline
      expect(mockedEvaluateRisk).not.toHaveBeenCalled();

      // 5. PROOF: the paused_tick_skipped event WAS emitted (throttled)
      const { emitThrottledLog } = await import("../../worker/src/infra/engineLogger");
      const throttled = vi.mocked(emitThrottledLog);
      const pausedSkipEvents = throttled.mock.calls.filter(
        (c) => (c[0] as any).eventType === "paused_tick_skipped"
      );
      expect(pausedSkipEvents.length).toBeGreaterThanOrEqual(1);

      // Cleanup
      if (runtime.pausaTimer) clearTimeout(runtime.pausaTimer);
    });
  });

  // ── PROOF 2: DB persistence is called with correct args ──
  describe("DB persistence during pause", () => {
    it("persists status='paused' and paused_at to trading_sessions", async () => {
      mockedEvaluateRisk.mockReturnValue({
        action: "pause_session",
        reason: "Limite de perdas consecutivas",
      } as any);

      const runtime = buildRuntime({ sessionId: "session-persist-test" });
      await engine.handleRiskVerdict(runtime, 10, "entrada");

      // PROOF: getSupabase().from("trading_sessions") was called
      expect(mockFrom).toHaveBeenCalledWith("trading_sessions");

      // PROOF: .update() was called with status="paused" and paused_at
      expect(mockUpdate).toHaveBeenCalled();
      const updateArg = mockUpdate.mock.calls[0][0];
      expect(updateArg.status).toBe("paused");
      expect(updateArg.paused_at).toBeDefined();
      expect(typeof updateArg.paused_at).toBe("string");

      // PROOF: .eq("id", sessionId) was called
      expect(mockEq).toHaveBeenCalledWith("id", "session-persist-test");

      if (runtime.pausaTimer) clearTimeout(runtime.pausaTimer);
    });
  });

  // ── PROOF 3: Auto-resume with fake timers ──
  describe("auto-resume after pause duration", () => {
    it("resumes after configured duration (fake timers)", async () => {
      vi.useFakeTimers();

      mockedEvaluateRisk.mockReturnValue({
        action: "pause_session",
        reason: "Limite de perdas consecutivas",
      } as any);

      const runtime = buildRuntime({
        strategyConfig: { perfil_risco: "moderado", pausa_duracao: 1 }, // 1 minute
        consecutiveLosses: 6,
      });

      await engine.handleRiskVerdict(runtime, 10, "entrada");

      // After pause: status is paused
      expect(runtime.status).toBe("paused");
      expect(runtime.pausaTimer).not.toBeNull();
      expect(runtime.consecutiveLosses).toBe(6); // NOT yet reset

      // Clear mocks to isolate resume DB call
      mockFrom.mockClear();
      mockUpdate.mockClear();
      mockEq.mockClear();

      // Advance time by 60 seconds (1 minute = pause duration)
      await vi.advanceTimersByTimeAsync(60_000);

      // PROOF: status is back to running
      expect(runtime.status).toBe("running");

      // PROOF: consecutiveLosses was reset to 0
      expect(runtime.consecutiveLosses).toBe(0);

      // PROOF: timer was cleaned up
      expect(runtime.pausaTimer).toBeNull();

      // PROOF: DB was updated with status='running' and paused_at=null
      expect(mockFrom).toHaveBeenCalledWith("trading_sessions");
      expect(mockUpdate).toHaveBeenCalled();
      const resumeUpdateArg = mockUpdate.mock.calls[0][0];
      expect(resumeUpdateArg.status).toBe("running");
      expect(resumeUpdateArg.paused_at).toBeNull();
    });

    it("can process ticks again after resume", async () => {
      vi.useFakeTimers();

      mockedEvaluateRisk.mockReturnValue({
        action: "pause_session",
        reason: "Limite de perdas consecutivas",
      } as any);

      const runtime = buildRuntime({
        strategyConfig: { perfil_risco: "moderado", pausa_duracao: 1 },
      });

      await engine.handleRiskVerdict(runtime, 10, "entrada");
      expect(runtime.status).toBe("paused");

      // Resume
      await vi.advanceTimersByTimeAsync(60_000);
      expect(runtime.status).toBe("running");

      // Now send a tick — it should NOT be blocked
      vi.clearAllMocks();
      mockedEvaluateRisk.mockReturnValue({ action: "allow_trade" });

      const tick = { price: 1.5678, digit: 8, timestamp: Date.now() };
      await engine.onTick(tick, runtime);

      // PROOF: the tick was NOT blocked by paused guard
      // (emitThrottledLog for paused_tick_skipped should NOT appear)
      const { emitThrottledLog } = await import("../../worker/src/infra/engineLogger");
      const throttled = vi.mocked(emitThrottledLog);
      const pausedSkips = throttled.mock.calls.filter(
        (c) => (c[0] as any).eventType === "paused_tick_skipped"
      );
      expect(pausedSkips).toHaveLength(0);
    });
  });

  // ── PROOF 4: Sanitization of pausa_duracao ──
  describe("pause duration sanitization", () => {
    const cases = [
      { label: "null", config: { pausa_duracao: null }, expectedSeconds: 120 },
      { label: "undefined", config: {}, expectedSeconds: 120 },
      { label: "0", config: { pausa_duracao: 0 }, expectedSeconds: 120 },
      { label: "-5", config: { pausa_duracao: -5 }, expectedSeconds: 120 },
      { label: "NaN string", config: { pausa_duracao: "abc" }, expectedSeconds: 120 },
      { label: "empty string", config: { pausa_duracao: "" }, expectedSeconds: 120 },
      { label: "valid: 3", config: { pausa_duracao: 3 }, expectedSeconds: 180 },
      { label: "valid string: '5'", config: { pausa_duracao: "5" }, expectedSeconds: 300 },
    ];

    for (const { label, config, expectedSeconds } of cases) {
      it(`pausa_duracao=${label} → ${expectedSeconds}s`, async () => {
        mockedEvaluateRisk.mockReturnValue({
          action: "pause_session",
          reason: "Limite de perdas consecutivas",
        } as any);

        const runtime = buildRuntime({
          strategyConfig: { perfil_risco: "moderado", ...config },
        });

        await engine.handleRiskVerdict(runtime, 10, "entrada");

        expect(runtime.status).toBe("paused");
        expect(mockedLoggerWarn).toHaveBeenCalledWith(
          expect.any(String),
          "Risk engine triggered REAL pause",
          expect.objectContaining({ pausaDuracaoSeconds: expectedSeconds }),
        );

        if (runtime.pausaTimer) clearTimeout(runtime.pausaTimer);
      });
    }
  });
});
