/**
 * restartResilience.test.ts
 *
 * Tests for P0/P1 production blockers:
 * 1. saldoInicial preservation after restart
 * 2. Recovery state persistence in snapshot
 * 3. "fixo" profile resolved correctly (not as "moderado")
 * 4. stop_reason persistence
 */

import { describe, it, expect } from "vitest";
import { resolveRiskProfile, RISK_PROFILES } from "../../worker/src/execution/strategyEngine/riskProfiles";
import { runtimeStateSnapshot } from "../../worker/src/execution/strategyEngine/sessionLifecycle";

// ─── 1. Risk Profile "fixo" ───────────────────────────────

describe("riskProfiles — fixo profile", () => {
  it("resolves 'fixo' as its own profile, NOT as moderado", () => {
    const fixo = resolveRiskProfile("fixo");
    const moderado = resolveRiskProfile("moderado");

    expect(fixo).not.toEqual(moderado);
    expect(fixo.maxConsecutiveLosses).toBeGreaterThan(moderado.maxConsecutiveLosses);
    expect(fixo.stopLossPercent).toBeGreaterThan(moderado.stopLossPercent);
  });

  it("fixo profile exists in RISK_PROFILES", () => {
    expect(RISK_PROFILES).toHaveProperty("fixo");
    expect(RISK_PROFILES.fixo.maxStakePercent).toBe(0.10);
  });

  it("still falls back to moderado for unknown profiles", () => {
    const unknown = resolveRiskProfile("unknown_profile");
    const moderado = resolveRiskProfile("moderado");
    expect(unknown).toEqual(moderado);
  });

  it("null/undefined falls back to moderado", () => {
    expect(resolveRiskProfile(null)).toEqual(RISK_PROFILES.moderado);
    expect(resolveRiskProfile(undefined)).toEqual(RISK_PROFILES.moderado);
  });
});

// ─── 2. Runtime State Snapshot — recovery fields ──────────

describe("runtimeStateSnapshot — recovery persistence", () => {
  const makeRuntime = (overrides: Record<string, unknown> = {}) => ({
    sessionId: "test-session",
    userId: "test-user",
    lucroAtual: 5.0,
    lucroMaximo: 8.0,
    totalTrades: 10,
    totalWins: 6,
    totalLosses: 4,
    consecutiveLosses: 2,
    emRecuperacao: true,
    valorRecuperar: 3.5,
    parcelaAtual: 2,
    currentTradingMode: "normal",
    consecutiveWins: 0,
    recoveryNormalLosses: 1,
    lastOutcome: "loss" as const,
    lastTradeAt: Date.now(),
    derivClient: { accountBalance: 100 },
    // Recovery fields
    nextRecoveryStake: 2.5,
    exposureAtual: 7.0,
    emRecuperacaoParcelada: true,
    prejuizoAcumuladoCiclo: 5.0,
    parcelasExecutadas: 1,
    consecutiveLossesRecovery: 3,
    ...overrides,
  } as any);

  it("includes all 6 recovery fields in snapshot", () => {
    const snapshot = runtimeStateSnapshot(makeRuntime());

    expect(snapshot).toHaveProperty("next_recovery_stake", 2.5);
    expect(snapshot).toHaveProperty("exposure_atual", 7.0);
    expect(snapshot).toHaveProperty("em_recuperacao_parcelada", true);
    expect(snapshot).toHaveProperty("prejuizo_acumulado_ciclo", 5.0);
    expect(snapshot).toHaveProperty("parcelas_executadas", 1);
    expect(snapshot).toHaveProperty("consecutive_losses_recovery", 3);
  });

  it("includes existing fields unchanged", () => {
    const snapshot = runtimeStateSnapshot(makeRuntime());

    expect(snapshot.lucro_atual).toBe(5.0);
    expect(snapshot.em_recuperacao).toBe(true);
    expect(snapshot.valor_recuperar).toBe(3.5);
    expect(snapshot.saldo_atual).toBe(100);
  });
});
