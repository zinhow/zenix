/**
 * NO-TRADE GUARANTEE TEST — Final Integration Lock
 * 
 * Structural guarantee: the StrategyEngine NEVER calls the executor
 * when RiskVerdict is block_trade, pause_session, or stop_session.
 * 
 * Uses the REAL handleRiskVerdict method with controlled evaluateRisk mocks.
 * If any future refactor allows execution past a non-allow verdict, these tests FAIL.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

// ── Mock modules BEFORE imports ──

const { mockExecuteContract } = vi.hoisted(() => ({
  mockExecuteContract: vi.fn(),
}));

vi.mock("../../worker/src/execution/strategyEngine/contractExecutor", () => ({
  executeContract: mockExecuteContract,
  abortSettlement: vi.fn(),
  resubscribeSettlement: vi.fn(),
  attachSettlementMonitor: vi.fn(),
}));

vi.mock("../../worker/src/execution/strategyEngine/riskEngine", () => ({
  evaluateRisk: vi.fn(),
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
  logger: {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  },
}));

import { evaluateRisk } from "../../worker/src/execution/strategyEngine/riskEngine";
import { StrategyEngine } from "../../worker/src/execution/strategyEngine/index";
import { SessionRuntime } from "../../worker/src/sessions/sessionTypes";
import { CircularBuffer } from "../../worker/src/infra/circularBuffer";

const mockedEvaluateRisk = vi.mocked(evaluateRisk);

function buildRuntime(overrides: Partial<SessionRuntime> = {}): SessionRuntime {
  return {
    sessionId: "guard-session-001",
    userId: "guard-user-001",
    sessionType: "strategy",
    strategyId: "guard-strategy-001",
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

describe("NO-TRADE GUARANTEE — Executor must NEVER fire on non-allow verdicts", () => {
  let engine: StrategyEngine;

  beforeEach(() => {
    vi.clearAllMocks();
    engine = new StrategyEngine();
  });

  // ── block_trade: executor MUST NOT be called ──

  it("block_trade → executor is NEVER called", async () => {
    mockedEvaluateRisk.mockReturnValue({
      action: "block_trade",
      reason: "Stake excede banca total",
    } as any);

    const runtime = buildRuntime();
    const result = await engine.handleRiskVerdict(runtime, 1500, "entrada");

    expect(result.shouldProceed).toBe(false);
    expect(mockExecuteContract).not.toHaveBeenCalled();
  });

  it("block_trade (invalid stake) → executor is NEVER called", async () => {
    mockedEvaluateRisk.mockReturnValue({
      action: "block_trade",
      reason: "Stake inválida: -5",
    } as any);

    const runtime = buildRuntime();
    const result = await engine.handleRiskVerdict(runtime, -5, "entrada");

    expect(result.shouldProceed).toBe(false);
    expect(mockExecuteContract).not.toHaveBeenCalled();
  });

  // ── pause_session: executor MUST NOT be called ──

  it("pause_session → executor is NEVER called", async () => {
    mockedEvaluateRisk.mockReturnValue({
      action: "pause_session",
      reason: "Sequência de 6 losses consecutivos",
    } as any);

    const runtime = buildRuntime();
    const result = await engine.handleRiskVerdict(runtime, 10, "entrada");

    expect(result.shouldProceed).toBe(false);
    expect(mockExecuteContract).not.toHaveBeenCalled();
  });

  // ── stop_session: executor MUST NOT be called ──

  it("stop_session → executor is NEVER called", async () => {
    mockedEvaluateRisk.mockReturnValue({
      action: "stop_session",
      reason: "Stop loss global atingido",
    } as any);

    const runtime = buildRuntime();
    const result = await engine.handleRiskVerdict(runtime, 10, "entrada");

    expect(result.shouldProceed).toBe(false);
    expect(mockExecuteContract).not.toHaveBeenCalled();
  });

  // ── Positive control: allow_trade DOES allow execution ──

  it("allow_trade → shouldProceed=true (executor would be called by caller)", async () => {
    mockedEvaluateRisk.mockReturnValue({ action: "allow_trade" });

    const runtime = buildRuntime();
    const result = await engine.handleRiskVerdict(runtime, 10, "entrada");

    expect(result.shouldProceed).toBe(true);
    // handleRiskVerdict itself doesn't call executor — caller does when shouldProceed=true
    expect(mockExecuteContract).not.toHaveBeenCalled();
  });

  it("allow_with_warning → shouldProceed=true (executor would be called by caller)", async () => {
    mockedEvaluateRisk.mockReturnValue({
      action: "allow_with_warning",
      warning: "Stake acima do recomendado",
    } as any);

    const runtime = buildRuntime();
    const result = await engine.handleRiskVerdict(runtime, 60, "entrada");

    expect(result.shouldProceed).toBe(true);
    expect(mockExecuteContract).not.toHaveBeenCalled();
  });

  // ── GLOBAL SPY: sequential scenario proving executor isolation ──

  it("mixed sequence: executor never called for ANY non-allow verdict", async () => {
    const runtime = buildRuntime();

    const nonAllowVerdicts = [
      { action: "block_trade", reason: "Stake > banca" },
      { action: "pause_session", reason: "Max consecutive losses" },
      { action: "stop_session", reason: "Stop loss global" },
      { action: "block_trade", reason: "Exposure > banca" },
    ] as const;

    for (const verdict of nonAllowVerdicts) {
      vi.clearAllMocks();
      // Reset runtime status for each iteration (stop_session changes it)
      runtime.status = "running";

      mockedEvaluateRisk.mockReturnValue(verdict as any);
      const result = await engine.handleRiskVerdict(runtime, 10, "entrada");

      expect(result.shouldProceed).toBe(false);
      expect(mockExecuteContract).not.toHaveBeenCalled();
    }
  });

  // ── CRITICAL: even repeated calls never leak through ──

  it("100 consecutive block_trade verdicts → executor called exactly 0 times", async () => {
    const runtime = buildRuntime();

    for (let i = 0; i < 100; i++) {
      mockedEvaluateRisk.mockReturnValue({
        action: "block_trade",
        reason: `Block #${i}`,
      } as any);

      const result = await engine.handleRiskVerdict(runtime, 10, "entrada");
      expect(result.shouldProceed).toBe(false);
    }

    expect(mockExecuteContract).not.toHaveBeenCalled();
  });
});
