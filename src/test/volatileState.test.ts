import { describe, it, expect } from "vitest";

/**
 * Tests validating volatile state persistence and hydration logic.
 * These are pure logic tests — no DB or network needed.
 */

// ─── Snapshot builder (mirrors runtimeStateSnapshot from StrategyEngine) ──

function runtimeStateSnapshot(runtime: TestRuntime) {
  return {
    lucro_atual: runtime.lucroAtual,
    lucro_maximo: runtime.lucroMaximo,
    total_trades: runtime.totalTrades,
    total_wins: runtime.totalWins,
    total_losses: runtime.totalLosses,
    losses_recuperacao: runtime.consecutiveLosses,
    em_recuperacao: runtime.emRecuperacao,
    valor_recuperar: runtime.valorRecuperar,
    parcela_atual: runtime.parcelaAtual,
    modo_atual: runtime.currentTradingMode,
    consecutive_wins: runtime.consecutiveWins,
    recovery_normal_losses: runtime.recoveryNormalLosses,
    last_outcome: runtime.lastOutcome,
    last_trade_at: runtime.lastTradeAt ? new Date(runtime.lastTradeAt).toISOString() : null,
  };
}

// ─── Hydration helper (mirrors recoverSessions logic) ──

function hydrateRuntime(dbRow: Record<string, unknown>): TestRuntime {
  return {
    lucroAtual: (dbRow.lucro_atual as number | null) ?? 0,
    lucroMaximo: (dbRow.lucro_maximo as number | null) ?? 0,
    totalTrades: (dbRow.total_trades as number | null) ?? 0,
    totalWins: (dbRow.total_wins as number | null) ?? 0,
    totalLosses: (dbRow.total_losses as number | null) ?? 0,
    consecutiveLosses: (dbRow.losses_recuperacao as number | null) ?? 0,
    emRecuperacao: (dbRow.em_recuperacao as boolean | null) ?? false,
    valorRecuperar: (dbRow.valor_recuperar as number | null) ?? 0,
    parcelaAtual: (dbRow.parcela_atual as number | null) ?? 0,
    currentTradingMode: (dbRow.modo_atual as string | null) ?? "normal",
    consecutiveWins: (dbRow.consecutive_wins as number | null) ?? 0,
    recoveryNormalLosses: (dbRow.recovery_normal_losses as number | null) ?? 0,
    lastOutcome: (dbRow.last_outcome as "win" | "loss" | null) ?? null,
    lastTradeAt: dbRow.last_trade_at ? new Date(dbRow.last_trade_at as string).getTime() : null,
  };
}

interface TestRuntime {
  lucroAtual: number;
  lucroMaximo: number;
  totalTrades: number;
  totalWins: number;
  totalLosses: number;
  consecutiveLosses: number;
  emRecuperacao: boolean;
  valorRecuperar: number;
  parcelaAtual: number;
  currentTradingMode: string;
  consecutiveWins: number;
  recoveryNormalLosses: number;
  lastOutcome: "win" | "loss" | null;
  lastTradeAt: number | null;
}

function makeRuntime(overrides: Partial<TestRuntime> = {}): TestRuntime {
  return {
    lucroAtual: 0,
    lucroMaximo: 0,
    totalTrades: 0,
    totalWins: 0,
    totalLosses: 0,
    consecutiveLosses: 0,
    emRecuperacao: false,
    valorRecuperar: 0,
    parcelaAtual: 0,
    currentTradingMode: "normal",
    consecutiveWins: 0,
    recoveryNormalLosses: 0,
    lastOutcome: null,
    lastTradeAt: null,
    ...overrides,
  };
}

// ─── Tests ──

describe("Volatile State Snapshot", () => {
  it("includes all 4 volatile fields in snapshot", () => {
    const rt = makeRuntime({
      consecutiveWins: 3,
      recoveryNormalLosses: 1,
      lastOutcome: "win",
      lastTradeAt: 1700000000000,
    });
    const snap = runtimeStateSnapshot(rt);

    expect(snap.consecutive_wins).toBe(3);
    expect(snap.recovery_normal_losses).toBe(1);
    expect(snap.last_outcome).toBe("win");
    expect(snap.last_trade_at).toBe(new Date(1700000000000).toISOString());
  });

  it("handles null lastTradeAt gracefully", () => {
    const snap = runtimeStateSnapshot(makeRuntime());
    expect(snap.last_trade_at).toBeNull();
    expect(snap.last_outcome).toBeNull();
  });
});

describe("Volatile State Hydration", () => {
  it("round-trips snapshot → hydrate without data loss", () => {
    const original = makeRuntime({
      consecutiveWins: 5,
      recoveryNormalLosses: 2,
      lastOutcome: "loss",
      lastTradeAt: 1700000000000,
      lucroAtual: 12.5,
      lucroMaximo: 15.0,
      totalTrades: 10,
      totalWins: 7,
      totalLosses: 3,
      emRecuperacao: true,
      valorRecuperar: 4.2,
      parcelaAtual: 1,
      currentTradingMode: "preciso",
    });

    const snap = runtimeStateSnapshot(original);
    const hydrated = hydrateRuntime(snap);

    expect(hydrated.consecutiveWins).toBe(5);
    expect(hydrated.recoveryNormalLosses).toBe(2);
    expect(hydrated.lastOutcome).toBe("loss");
    expect(hydrated.lastTradeAt).toBe(1700000000000);
    expect(hydrated.lucroAtual).toBe(12.5);
    expect(hydrated.emRecuperacao).toBe(true);
    expect(hydrated.currentTradingMode).toBe("preciso");
  });

  it("defaults volatile fields to safe values when DB row has nulls", () => {
    const hydrated = hydrateRuntime({});
    expect(hydrated.consecutiveWins).toBe(0);
    expect(hydrated.recoveryNormalLosses).toBe(0);
    expect(hydrated.lastOutcome).toBeNull();
    expect(hydrated.lastTradeAt).toBeNull();
  });
});

describe("Soros Continuity After Restart", () => {
  it("preserves consecutiveWins=3 so Soros stake multiplier continues", () => {
    const rt = makeRuntime({ consecutiveWins: 3 });
    const snap = runtimeStateSnapshot(rt);
    const hydrated = hydrateRuntime(snap);

    // Soros uses consecutiveWins to decide multiplier — must be preserved
    expect(hydrated.consecutiveWins).toBe(3);
  });

  it("resets consecutiveWins to 0 after a loss (pre-snapshot)", () => {
    const rt = makeRuntime({ consecutiveWins: 4 });
    // Simulate a loss
    rt.consecutiveWins = 0;
    rt.lastOutcome = "loss";

    const snap = runtimeStateSnapshot(rt);
    const hydrated = hydrateRuntime(snap);

    expect(hydrated.consecutiveWins).toBe(0);
    expect(hydrated.lastOutcome).toBe("loss");
  });
});

describe("Recovery Normal Losses Continuity", () => {
  it("preserves recoveryNormalLosses=1 so mode escalation continues", () => {
    const rt = makeRuntime({
      recoveryNormalLosses: 1,
      emRecuperacao: true,
      currentTradingMode: "normal",
    });
    const snap = runtimeStateSnapshot(rt);
    const hydrated = hydrateRuntime(snap);

    expect(hydrated.recoveryNormalLosses).toBe(1);
    // Next loss in NORMAL should trigger escalation to PRECISO
  });

  it("preserves post-escalation state (already in PRECISO)", () => {
    const rt = makeRuntime({
      recoveryNormalLosses: 2,
      emRecuperacao: true,
      currentTradingMode: "preciso",
    });
    const snap = runtimeStateSnapshot(rt);
    const hydrated = hydrateRuntime(snap);

    expect(hydrated.recoveryNormalLosses).toBe(2);
    expect(hydrated.currentTradingMode).toBe("preciso");
  });
});

describe("Delay Continuity via lastTradeAt", () => {
  it("preserves lastTradeAt timestamp for post-trade delay calculation", () => {
    const now = Date.now();
    const rt = makeRuntime({ lastTradeAt: now, lastOutcome: "win" });
    const snap = runtimeStateSnapshot(rt);
    const hydrated = hydrateRuntime(snap);

    // Allow 1ms tolerance for ISO serialization round-trip
    expect(Math.abs((hydrated.lastTradeAt ?? 0) - now)).toBeLessThanOrEqual(1);
    expect(hydrated.lastOutcome).toBe("win");
  });
});
