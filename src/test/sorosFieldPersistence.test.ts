/**
 * Soros Field Persistence — Proves lastTradeStake / lastTradePayout
 * are persisted in snapshot, hydrated on restart, and used by Soros + payout estimation.
 */
import { describe, it, expect, vi } from "vitest";

// ── 1. SNAPSHOT PERSISTENCE ──────────────────────────────────

// Import the pure snapshot function directly
import { runtimeStateSnapshot } from "../../worker/src/execution/strategyEngine/sessionLifecycle";
import { SessionRuntime } from "../../worker/src/sessions/sessionTypes";
import { CircularBuffer } from "../../worker/src/infra/circularBuffer";
import { resolveStake, StakeInput } from "../../worker/src/execution/strategyEngine/stakeManager";
import { estimatePayoutRate } from "../../worker/src/execution/strategyEngine/stakeAdjuster";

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

describe("Soros Field Persistence — snapshot", () => {
  it("includes lastTradeStake in snapshot when set", () => {
    const runtime = buildRuntime({ lastTradeStake: 25.50 });
    const snapshot = runtimeStateSnapshot(runtime);
    expect(snapshot.last_trade_stake).toBe(25.50);
  });

  it("includes lastTradePayout in snapshot when set", () => {
    const runtime = buildRuntime({ lastTradePayout: 48.75 });
    const snapshot = runtimeStateSnapshot(runtime);
    expect(snapshot.last_trade_payout).toBe(48.75);
  });

  it("includes null values when fields are null", () => {
    const runtime = buildRuntime({ lastTradeStake: null, lastTradePayout: null });
    const snapshot = runtimeStateSnapshot(runtime);
    expect(snapshot.last_trade_stake).toBeNull();
    expect(snapshot.last_trade_payout).toBeNull();
  });

  it("snapshot contains all expected recovery + soros fields together", () => {
    const runtime = buildRuntime({
      lastTradeStake: 10,
      lastTradePayout: 19.2,
      nextRecoveryStake: 20,
      exposureAtual: 30,
      emRecuperacaoParcelada: true,
    });
    const snapshot = runtimeStateSnapshot(runtime);

    // Recovery fields still present
    expect(snapshot.next_recovery_stake).toBe(20);
    expect(snapshot.exposure_atual).toBe(30);
    expect(snapshot.em_recuperacao_parcelada).toBe(true);

    // Soros fields present
    expect(snapshot.last_trade_stake).toBe(10);
    expect(snapshot.last_trade_payout).toBe(19.2);
  });
});

// ── 2. HYDRATION SIMULATION ──────────────────────────────────

describe("Soros Field Hydration — simulated recoverSessions", () => {
  // Simulate the hydration logic from sessionManager.ts
  function hydrateRuntime(
    runtime: SessionRuntime,
    dbRow: Record<string, unknown>,
  ): void {
    // This mirrors the EXACT hydration code in sessionManager.ts
    runtime.lastTradeStake = (dbRow.last_trade_stake as number | null) ?? null;
    runtime.lastTradePayout = (dbRow.last_trade_payout as number | null) ?? null;
  }

  it("hydrates lastTradeStake from DB row", () => {
    const runtime = buildRuntime();
    expect(runtime.lastTradeStake).toBeNull();

    hydrateRuntime(runtime, { last_trade_stake: 42.5, last_trade_payout: 81.6 });
    expect(runtime.lastTradeStake).toBe(42.5);
  });

  it("hydrates lastTradePayout from DB row", () => {
    const runtime = buildRuntime();
    hydrateRuntime(runtime, { last_trade_stake: 42.5, last_trade_payout: 81.6 });
    expect(runtime.lastTradePayout).toBe(81.6);
  });

  it("handles null values gracefully (backward compat)", () => {
    const runtime = buildRuntime();
    hydrateRuntime(runtime, { last_trade_stake: null, last_trade_payout: null });
    expect(runtime.lastTradeStake).toBeNull();
    expect(runtime.lastTradePayout).toBeNull();
  });

  it("handles missing columns gracefully (old DB rows)", () => {
    const runtime = buildRuntime();
    hydrateRuntime(runtime, {}); // columns don't exist in old rows
    expect(runtime.lastTradeStake).toBeNull();
    expect(runtime.lastTradePayout).toBeNull();
  });
});

// ── 3. REAL USAGE POST-RESTART: Soros reads hydrated values ──

describe("Soros uses hydrated lastTradeStake/lastTradePayout", () => {
  it("Soros computes correct reinvestment stake from hydrated values", () => {
    // Simulate post-restart: runtime hydrated with last trade data
    const stakeInput: StakeInput = {
      valorEntrada: 10,
      emRecuperacao: false,
      nextRecoveryStake: 0,
      perfilRisco: "moderado",
      sorosLevel: 3,
      consecutiveWins: 1, // mid-soros cycle
      lastTradeStake: 10,     // hydrated from DB
      lastTradePayout: 19.2,  // hydrated from DB (payout > stake = win)
    };

    const verdict = resolveStake(stakeInput);

    // Soros should reinvest: 10 + (19.2 - 10) = 19.2
    expect(verdict.source).toBe("soros");
    expect(verdict.stake).toBeCloseTo(19.2);
  });

  it("Soros falls back to base stake when hydrated values are null", () => {
    const stakeInput: StakeInput = {
      valorEntrada: 10,
      emRecuperacao: false,
      nextRecoveryStake: 0,
      perfilRisco: "moderado",
      sorosLevel: 3,
      consecutiveWins: 1,
      lastTradeStake: null,  // not available (old session)
      lastTradePayout: null,
    };

    const verdict = resolveStake(stakeInput);

    // Should fall back to base stake
    expect(verdict.source).toBe("base");
    expect(verdict.stake).toBe(10);
  });

  it("Soros does NOT activate when payout <= stake (loss scenario)", () => {
    const stakeInput: StakeInput = {
      valorEntrada: 10,
      emRecuperacao: false,
      nextRecoveryStake: 0,
      perfilRisco: "moderado",
      sorosLevel: 3,
      consecutiveWins: 1,
      lastTradeStake: 10,
      lastTradePayout: 8, // payout < stake = loss
    };

    const verdict = resolveStake(stakeInput);
    expect(verdict.source).toBe("base");
  });
});

// ── 4. REAL USAGE POST-RESTART: payout estimation ──

describe("Payout estimation uses hydrated values", () => {
  it("estimates payout rate from hydrated lastTradePayout/lastTradeStake", () => {
    // estimatePayoutRate(payout, stake) → payout / stake
    const rate = estimatePayoutRate(19.2, 10);
    expect(rate).toBeCloseTo(0.92); // (19.2 - 10) / 10 = net profit rate
  });

  it("returns fallback when values are null", () => {
    const rate = estimatePayoutRate(null, null);
    // Fallback is typically a default value (check implementation)
    expect(rate).toBeGreaterThan(0);
  });

  it("returns fallback when stake is 0", () => {
    const rate = estimatePayoutRate(19.2, 0);
    expect(rate).toBeGreaterThan(0);
  });
});

// ── 5. ROUND-TRIP: persist → hydrate → use ──

describe("Round-trip: snapshot → hydrate → Soros uses values", () => {
  it("full cycle: runtime → snapshot → DB sim → hydrate → Soros correct", () => {
    // Step 1: Runtime with trade data
    const original = buildRuntime({
      lastTradeStake: 15,
      lastTradePayout: 28.5,
      consecutiveWins: 2,
    });

    // Step 2: Snapshot (what goes to DB)
    const snapshot = runtimeStateSnapshot(original);
    expect(snapshot.last_trade_stake).toBe(15);
    expect(snapshot.last_trade_payout).toBe(28.5);

    // Step 3: Simulate DB row (what comes back on restart)
    const dbRow = {
      last_trade_stake: snapshot.last_trade_stake,
      last_trade_payout: snapshot.last_trade_payout,
    };

    // Step 4: Hydrate new runtime
    const restored = buildRuntime(); // fresh runtime, nulls
    restored.lastTradeStake = (dbRow.last_trade_stake as number | null) ?? null;
    restored.lastTradePayout = (dbRow.last_trade_payout as number | null) ?? null;
    restored.consecutiveWins = 2;

    // Step 5: Soros uses restored values
    const stakeInput: StakeInput = {
      valorEntrada: 10,
      emRecuperacao: false,
      nextRecoveryStake: 0,
      perfilRisco: "moderado",
      sorosLevel: 3,
      consecutiveWins: restored.consecutiveWins,
      lastTradeStake: restored.lastTradeStake,
      lastTradePayout: restored.lastTradePayout,
    };
    const verdict = resolveStake(stakeInput);

    expect(verdict.source).toBe("soros");
    // 15 + (28.5 - 15) = 28.5
    expect(verdict.stake).toBeCloseTo(28.5);
  });
});
