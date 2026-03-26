import { describe, it, expect } from "vitest";
import {
  evaluateProtection,
  type ProtectionInput,
} from "../../worker/src/execution/strategyEngine/protectionManager";
import {
  adjustStake,
  type AdjustmentInput,
} from "../../worker/src/execution/strategyEngine/stakeAdjuster";

// ─── Helpers ───────────────────────────────────────────────

function baseProtection(overrides: Partial<ProtectionInput> = {}): ProtectionInput {
  return {
    lucroAtual: 0,
    lucroMaximo: 0,
    saldoInicial: 1000,
    totalTrades: 5,
    totalWins: 3,
    totalLosses: 2,
    consecutiveLosses: 0,
    lastOutcome: "win",
    lastProfit: 10,
    alvoLucro: 100,
    limitePerda: 50,
    stopBlindado: true,
    stopAtivarPct: 50,
    stopProtegerPct: 70,
    pausaTecnica: false,
    pausaLosses: null,
    pausaDuracao: null,
    ...overrides,
  };
}

function baseAdjustment(overrides: Partial<AdjustmentInput> = {}): AdjustmentInput {
  return {
    rawStake: 10,
    estimatedPayoutRate: 0.80,
    lucroAtual: 0,
    lucroMaximo: 0,
    alvoLucro: 100,
    limitePerda: 50,
    stopBlindado: true,
    stopAtivarPct: 50,
    stopProtegerPct: 70,
    saldoDisponivel: 1000,
    ...overrides,
  };
}

// ─── protectionManager: configurable blindado ─────────────

describe("Stop Blindado — protectionManager (configurable)", () => {
  it("does NOT activate when lucroMaximo < activation threshold", () => {
    // alvoLucro=100, ativarPct=50 → threshold=50. lucroMaximo=49 → not activated
    const verdict = evaluateProtection(baseProtection({
      lucroAtual: 45,
      lucroMaximo: 49,
      stopAtivarPct: 50,
    }));

    expect(verdict.action).toBe("continue");
  });

  it("does NOT trigger when activated but lucroAtual >= protected floor", () => {
    // lucroMaximo=60 (>= 50), protectedFloor = 60*0.70 = 42, lucroAtual=45 >= 42
    const verdict = evaluateProtection(baseProtection({
      lucroAtual: 45,
      lucroMaximo: 60,
      stopAtivarPct: 50,
      stopProtegerPct: 70,
    }));

    expect(verdict.action).toBe("continue");
  });

  it("triggers STOP when lucroAtual drops below protected floor", () => {
    // lucroMaximo=60 (>= 50), protectedFloor = 60*0.70 = 42, lucroAtual=40 < 42
    const verdict = evaluateProtection(baseProtection({
      lucroAtual: 40,
      lucroMaximo: 60,
      stopAtivarPct: 50,
      stopProtegerPct: 70,
    }));

    expect(verdict.action).toBe("stop");
    expect(verdict.rule).toBe("stop_blindado");
    expect(verdict.reason).toContain("ativarPct=50%");
    expect(verdict.reason).toContain("protegerPct=70%");
  });

  it("respects custom percentages (30/80)", () => {
    // alvoLucro=100, ativarPct=30 → threshold=30. lucroMaximo=35 (>= 30)
    // protegerPct=80 → floor=35*0.80=28. lucroAtual=25 < 28 → triggers
    const verdict = evaluateProtection(baseProtection({
      lucroAtual: 25,
      lucroMaximo: 35,
      stopAtivarPct: 30,
      stopProtegerPct: 80,
    }));

    expect(verdict.action).toBe("stop");
    expect(verdict.rule).toBe("stop_blindado");
  });

  it("is inactive when stopBlindado=false", () => {
    const verdict = evaluateProtection(baseProtection({
      stopBlindado: false,
      lucroAtual: 10,
      lucroMaximo: 80,
    }));

    expect(verdict.action).toBe("continue");
  });

  it("is inactive when stopAtivarPct or stopProtegerPct is null", () => {
    const verdict = evaluateProtection(baseProtection({
      stopAtivarPct: null,
      stopProtegerPct: null,
      lucroAtual: 10,
      lucroMaximo: 80,
    }));

    expect(verdict.rule).not.toBe("stop_blindado");
  });
});

// ─── stakeAdjuster: configurable blindado ─────────────────

describe("Stop Blindado — stakeAdjuster (configurable)", () => {
  it("does NOT cap stake when blindado not yet activated", () => {
    // alvoLucro=100, ativarPct=50 → threshold=50. lucroMaximo=30 < 50
    const result = adjustStake(baseAdjustment({
      rawStake: 10,
      lucroAtual: 30,
      lucroMaximo: 30,
      stopAtivarPct: 50,
    }));

    expect(result.approved).toBe(true);
    expect(result.finalStake).toBe(10);
  });

  it("caps stake to margin above protected floor", () => {
    // lucroMaximo=60 (>= 50), floor = 60*0.70 = 42, lucroAtual=47, margin=5
    const result = adjustStake(baseAdjustment({
      rawStake: 10,
      lucroAtual: 47,
      lucroMaximo: 60,
      stopAtivarPct: 50,
      stopProtegerPct: 70,
    }));

    expect(result.approved).toBe(true);
    expect(result.finalStake).toBe(5);
    expect(result.adjustments.some(a => a.includes("blindado"))).toBe(true);
  });

  it("blocks when lucroAtual already at or below floor", () => {
    // lucroMaximo=60, floor=42, lucroAtual=40
    const result = adjustStake(baseAdjustment({
      rawStake: 10,
      lucroAtual: 40,
      lucroMaximo: 60,
      stopAtivarPct: 50,
      stopProtegerPct: 70,
    }));

    expect(result.approved).toBe(false);
    expect(result.blockReason).toContain("Blindado");
  });

  it("falls back to 40/50 when pct fields are null", () => {
    // alvoLucro=100, fallback ativarPct=40 → threshold=40. lucroMaximo=50 (>= 40)
    // fallback protegerPct=50 → floor=50*0.50=25. lucroAtual=30, margin=5
    const result = adjustStake(baseAdjustment({
      rawStake: 10,
      lucroAtual: 30,
      lucroMaximo: 50,
      stopAtivarPct: null,
      stopProtegerPct: null,
    }));

    expect(result.approved).toBe(true);
    expect(result.finalStake).toBe(5);
  });

  it("sinaliza belowMinimum quando o ajuste cai abaixo do mínimo operacional", () => {
    const result = adjustStake(baseAdjustment({
      rawStake: 1,
      alvoLucro: null,
      limitePerda: 0.02,
      stopBlindado: false,
    }));

    expect(result.approved).toBe(false);
    expect(result.belowMinimum).toBe(true);
    expect(result.blockReason).toContain("abaixo do mínimo");
  });
});
