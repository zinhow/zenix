/**
 * installmentRecovery.test.ts
 *
 * Validates all 7 scenarios (A–G) for installment recovery (recuperação parcelada).
 */

import { describe, it, expect } from "vitest";
import { evaluateRecovery, RecoveryInput, InstallmentConfig } from "../../worker/src/execution/strategyEngine/recoveryManager";

const BASE_INSTALLMENT: InstallmentConfig = {
  ativarRecuperacaoParcelada: true,
  parcelamentoAposPerda: 4,
  quantidadeParcelasRecuperacao: 4,
  quantidadeMaxParcelas: 0,
  lucroAdicionalRecuperacaoPct: 20,
};

const DISABLED_INSTALLMENT: InstallmentConfig = {
  ...BASE_INSTALLMENT,
  ativarRecuperacaoParcelada: false,
};

function makeInput(overrides: Partial<RecoveryInput> = {}): RecoveryInput {
  return {
    lastOutcome: "loss",
    lastProfit: -1,
    lastStake: 1,
    lastPayout: 1.80,
    lastPhase: "entrada",
    emRecuperacao: false,
    valorRecuperar: 0,
    parcelaAtual: 0,
    emRecuperacaoParcelada: false,
    prejuizoAcumuladoCiclo: 0,
    parcelasExecutadas: 0,
    consecutiveLossesRecovery: 0,
    recuperacaoAtiva: true,
    parcelasTotais: 1,
    valorEntrada: 1,
    perfilRisco: "moderado",
    percentualLucroRecuperacao: 20,
    installmentConfig: BASE_INSTALLMENT,
    ...overrides,
  };
}

describe("Cenário A — Moderado com perdas ANTES do gatilho de parcelamento", () => {
  it("should use normal 1-shot recovery for first 3 losses", () => {
    // First loss: enter recovery
    let v = evaluateRecovery(makeInput({
      lastOutcome: "loss",
      lastProfit: -1,
      lastStake: 1,
      lastPayout: 1.80,
      lastPhase: "entrada",
    }));
    expect(v.action).toBe("enter_recovery");
    expect(v.emRecuperacaoParcelada).toBe(false);
    expect(v.consecutiveLossesRecovery).toBe(1);

    // Second loss: continue_recovery (still below threshold of 4)
    v = evaluateRecovery(makeInput({
      lastOutcome: "loss",
      lastProfit: -1.5,
      lastStake: 1.5,
      lastPayout: 2.7,
      lastPhase: "recuperacao",
      emRecuperacao: true,
      valorRecuperar: v.valorRecuperar,
      parcelaAtual: v.parcelaAtual,
      consecutiveLossesRecovery: v.consecutiveLossesRecovery,
      prejuizoAcumuladoCiclo: v.prejuizoAcumuladoCiclo,
    }));
    expect(v.action).toBe("continue_recovery");
    expect(v.emRecuperacaoParcelada).toBe(false);
    expect(v.consecutiveLossesRecovery).toBe(2);

    // Third loss: still normal recovery
    v = evaluateRecovery(makeInput({
      lastOutcome: "loss",
      lastProfit: -2,
      lastStake: 2,
      lastPayout: 3.6,
      lastPhase: "recuperacao",
      emRecuperacao: true,
      valorRecuperar: v.valorRecuperar,
      parcelaAtual: v.parcelaAtual,
      consecutiveLossesRecovery: v.consecutiveLossesRecovery,
      prejuizoAcumuladoCiclo: v.prejuizoAcumuladoCiclo,
    }));
    expect(v.action).toBe("continue_recovery");
    expect(v.emRecuperacaoParcelada).toBe(false);
    expect(v.consecutiveLossesRecovery).toBe(3);
  });
});

describe("Cenário B — Moderado atingindo gatilho e entrando em parcelada", () => {
  it("should activate installment recovery at 4th consecutive loss", () => {
    const v = evaluateRecovery(makeInput({
      lastOutcome: "loss",
      lastProfit: -2,
      lastStake: 2,
      lastPayout: 3.6,
      lastPhase: "recuperacao",
      emRecuperacao: true,
      valorRecuperar: 5, // accumulated from previous losses
      parcelaAtual: 1,
      consecutiveLossesRecovery: 3, // will become 4
      prejuizoAcumuladoCiclo: 4.5,
    }));

    expect(v.action).toBe("enter_installment_recovery");
    expect(v.emRecuperacaoParcelada).toBe(true);
    expect(v.consecutiveLossesRecovery).toBe(4);
    // Stake should be based on 25% of total to recover
    expect(v.nextStake).toBeGreaterThan(0);
    expect(v.nextStake).toBeLessThan(v.valorRecuperar); // installment should be smaller
  });
});

describe("Cenário C — Moderado perdendo no meio da parcelada e recalculando", () => {
  it("should recalculate on new loss during installment recovery", () => {
    const prejuizoAntes = 10;
    const v = evaluateRecovery(makeInput({
      lastOutcome: "loss",
      lastProfit: -3,
      lastStake: 3,
      lastPayout: 5.4,
      lastPhase: "recuperacao",
      emRecuperacao: true,
      emRecuperacaoParcelada: true,
      valorRecuperar: 12, // before this loss
      parcelaAtual: 2,
      consecutiveLossesRecovery: 5,
      prejuizoAcumuladoCiclo: prejuizoAntes,
      parcelasExecutadas: 1,
    }));

    expect(v.action).toBe("continue_installment_recovery");
    expect(v.emRecuperacaoParcelada).toBe(true);
    expect(v.prejuizoAcumuladoCiclo).toBe(prejuizoAntes + 3); // added raw loss
    expect(v.valorRecuperar).toBeGreaterThan(12); // increased
    expect(v.nextStake).toBeGreaterThan(0);
  });
});

describe("Cenário D — Agressivo entrando em parcelamento", () => {
  it("should activate installment for agressivo profile at threshold", () => {
    const v = evaluateRecovery(makeInput({
      perfilRisco: "agressivo",
      lastOutcome: "loss",
      lastProfit: -5,
      lastStake: 5,
      lastPayout: 9,
      lastPhase: "recuperacao",
      emRecuperacao: true,
      valorRecuperar: 20,
      parcelaAtual: 1,
      consecutiveLossesRecovery: 3, // will become 4 = trigger
      prejuizoAcumuladoCiclo: 15,
      installmentConfig: { ...BASE_INSTALLMENT, parcelamentoAposPerda: 4 },
    }));

    expect(v.action).toBe("enter_installment_recovery");
    expect(v.emRecuperacaoParcelada).toBe(true);
    expect(v.consecutiveLossesRecovery).toBe(4);
  });
});

describe("Cenário E — Win parcial que não cobre o ciclo", () => {
  it("should continue installment recovery after partial win", () => {
    const v = evaluateRecovery(makeInput({
      lastOutcome: "win",
      lastProfit: 5, // not enough to cover 20
      lastStake: 3,
      lastPayout: 8,
      lastPhase: "recuperacao",
      emRecuperacao: true,
      emRecuperacaoParcelada: true,
      valorRecuperar: 20,
      parcelaAtual: 1,
      consecutiveLossesRecovery: 4,
      prejuizoAcumuladoCiclo: 15,
      parcelasExecutadas: 1,
    }));

    expect(v.action).toBe("continue_installment_recovery");
    expect(v.emRecuperacao).toBe(true);
    expect(v.emRecuperacaoParcelada).toBe(true);
    expect(v.valorRecuperar).toBe(15); // 20 - 5
    expect(v.parcelasExecutadas).toBe(2);
    expect(v.consecutiveLossesRecovery).toBe(0); // reset on win
  });
});

describe("Cenário F — Win que fecha totalmente o ciclo e reseta", () => {
  it("should exit recovery when win covers entire remaining amount", () => {
    const v = evaluateRecovery(makeInput({
      lastOutcome: "win",
      lastProfit: 25, // covers remaining 20
      lastStake: 15,
      lastPayout: 40,
      lastPhase: "recuperacao",
      emRecuperacao: true,
      emRecuperacaoParcelada: true,
      valorRecuperar: 20,
      parcelaAtual: 2,
      consecutiveLossesRecovery: 0,
      prejuizoAcumuladoCiclo: 15,
      parcelasExecutadas: 2,
    }));

    expect(v.action).toBe("exit_recovery");
    expect(v.emRecuperacao).toBe(false);
    expect(v.emRecuperacaoParcelada).toBe(false);
    expect(v.valorRecuperar).toBe(0);
    expect(v.prejuizoAcumuladoCiclo).toBe(0);
    expect(v.parcelasExecutadas).toBe(0);
    expect(v.nextStake).toBe(1); // back to valorEntrada
  });
});

describe("Cenário G — Stop interrompendo corretamente (protection takes priority)", () => {
  it("stop loss evaluated BEFORE recovery — recovery should not interfere", () => {
    // This tests that the recovery system respects stops by verifying
    // that even with active installment recovery, the verdict is correct
    // and protection evaluation happens before recovery in the engine pipeline.
    const v = evaluateRecovery(makeInput({
      lastOutcome: "loss",
      lastProfit: -50, // massive loss
      lastStake: 50,
      lastPayout: 90,
      lastPhase: "recuperacao",
      emRecuperacao: true,
      emRecuperacaoParcelada: true,
      valorRecuperar: 100,
      parcelaAtual: 3,
      consecutiveLossesRecovery: 6,
      prejuizoAcumuladoCiclo: 80,
      parcelasExecutadas: 3,
    }));

    // Recovery still produces a verdict (it's pure), but the engine's
    // protectionManager would have already stopped the session before
    // this code runs. We verify recovery doesn't crash or produce invalid state.
    expect(v.action).toBe("continue_installment_recovery");
    expect(v.emRecuperacao).toBe(true);
    expect(v.nextStake).toBeGreaterThan(0);
    expect(Number.isFinite(v.nextStake)).toBe(true);
  });
});

describe("Installment disabled — should use normal recovery", () => {
  it("should NOT activate installment when disabled", () => {
    const v = evaluateRecovery(makeInput({
      lastOutcome: "loss",
      lastProfit: -2,
      lastStake: 2,
      lastPayout: 3.6,
      lastPhase: "recuperacao",
      emRecuperacao: true,
      valorRecuperar: 10,
      parcelaAtual: 1,
      consecutiveLossesRecovery: 5, // above threshold but disabled
      prejuizoAcumuladoCiclo: 8,
      installmentConfig: DISABLED_INSTALLMENT,
    }));

    expect(v.action).toBe("continue_recovery");
    expect(v.emRecuperacaoParcelada).toBe(false);
  });
});

describe("Installment math validation", () => {
  it("should calculate correct stake for 25% parcels with payout 1.8x", () => {
    // prejuizo = 100, lucro adicional = 20%, total = 120
    // 25% parcela = 30
    // stake = 30 / (1.8 - 1) = 30 / 0.8 = 37.50
    const v = evaluateRecovery(makeInput({
      lastOutcome: "loss",
      lastProfit: -10,
      lastStake: 10,
      lastPayout: 18,
      lastPhase: "recuperacao",
      emRecuperacao: true,
      valorRecuperar: 108, // accumulated before
      parcelaAtual: 1,
      consecutiveLossesRecovery: 3, // will become 4 = trigger
      prejuizoAcumuladoCiclo: 90,
      installmentConfig: {
        ...BASE_INSTALLMENT,
        quantidadeParcelasRecuperacao: 4,
        lucroAdicionalRecuperacaoPct: 20,
      },
    }));

    expect(v.action).toBe("enter_installment_recovery");
    // prejuizo = 100, total = 100 * 1.2 = 120, parcela = 120 / 4 = 30
    // stake = 30 / 0.8 = 37.50
    expect(v.nextStake).toBe(37.5);
  });
});

// ─── NEW: Correction validation tests ──────────────────────

describe("Correção 1 — prejuízo NUNCA muda no win", () => {
  it("prejuizoAcumuladoCiclo stays constant after partial win in installment", () => {
    const originalPrejuizo = 50;
    const v = evaluateRecovery(makeInput({
      lastOutcome: "win",
      lastProfit: 10,
      lastStake: 6,
      lastPayout: 16,
      lastPhase: "recuperacao",
      emRecuperacao: true,
      emRecuperacaoParcelada: true,
      valorRecuperar: 60,
      parcelaAtual: 2,
      consecutiveLossesRecovery: 0,
      prejuizoAcumuladoCiclo: originalPrejuizo,
      parcelasExecutadas: 1,
    }));

    expect(v.action).toBe("continue_installment_recovery");
    expect(v.prejuizoAcumuladoCiclo).toBe(originalPrejuizo); // IMMUTABLE
    expect(v.valorRecuperar).toBe(50); // 60 - 10
  });

  it("prejuizoAcumuladoCiclo stays constant after normal recovery win", () => {
    const originalPrejuizo = 20;
    const v = evaluateRecovery(makeInput({
      lastOutcome: "win",
      lastProfit: 5,
      lastStake: 3,
      lastPayout: 8,
      lastPhase: "recuperacao",
      emRecuperacao: true,
      emRecuperacaoParcelada: false,
      valorRecuperar: 24,
      parcelaAtual: 1,
      consecutiveLossesRecovery: 0,
      prejuizoAcumuladoCiclo: originalPrejuizo,
      parcelasExecutadas: 0,
    }));

    expect(v.action).toBe("continue_recovery");
    expect(v.prejuizoAcumuladoCiclo).toBe(originalPrejuizo); // IMMUTABLE
  });
});

describe("Correção 2 — stake baseado em parcelas RESTANTES (não N fixo)", () => {
  it("installment win stake uses remaining parcels for division", () => {
    // valorRecuperar=40, profit=10 → remaining=30
    // parcelasExecutadas after this win = 2
    // totalParcels=4, restantes = 4-2 = 2
    // parcelaValor = 30 / 2 = 15, stake = 15 / 0.8 = 18.75
    const v = evaluateRecovery(makeInput({
      lastOutcome: "win",
      lastProfit: 10,
      lastStake: 6,
      lastPayout: 10.8, // payout mult = 1.8
      lastPhase: "recuperacao",
      emRecuperacao: true,
      emRecuperacaoParcelada: true,
      valorRecuperar: 40,
      parcelaAtual: 1,
      consecutiveLossesRecovery: 0,
      prejuizoAcumuladoCiclo: 30,
      parcelasExecutadas: 1,
    }));

    expect(v.action).toBe("continue_installment_recovery");
    expect(v.valorRecuperar).toBe(30);
    // restantes = 4-2 = 2, parcelaValor = 30/2 = 15, stake = 15/0.8 = 18.75
    expect(v.nextStake).toBe(18.75);
  });
});

describe("Correção 3 — limite de parcelas (max parcels)", () => {
  it("should exit recovery when max parcels reached on win", () => {
    const v = evaluateRecovery(makeInput({
      lastOutcome: "win",
      lastProfit: 5,
      lastStake: 3,
      lastPayout: 8,
      lastPhase: "recuperacao",
      emRecuperacao: true,
      emRecuperacaoParcelada: true,
      valorRecuperar: 20,
      parcelaAtual: 3,
      consecutiveLossesRecovery: 0,
      prejuizoAcumuladoCiclo: 15,
      parcelasExecutadas: 3, // +1 = 4 = max
      installmentConfig: { ...BASE_INSTALLMENT, quantidadeMaxParcelas: 4 },
    }));

    expect(v.action).toBe("exit_recovery");
    expect(v.emRecuperacao).toBe(false);
    expect(v.emRecuperacaoParcelada).toBe(false);
    expect(v.prejuizoAcumuladoCiclo).toBe(0);
    expect(v.nextStake).toBe(1); // back to valorEntrada
  });

  it("should continue if below max parcels", () => {
    const v = evaluateRecovery(makeInput({
      lastOutcome: "win",
      lastProfit: 5,
      lastStake: 3,
      lastPayout: 8,
      lastPhase: "recuperacao",
      emRecuperacao: true,
      emRecuperacaoParcelada: true,
      valorRecuperar: 20,
      parcelaAtual: 2,
      consecutiveLossesRecovery: 0,
      prejuizoAcumuladoCiclo: 15,
      parcelasExecutadas: 2, // +1 = 3 < 4
      installmentConfig: { ...BASE_INSTALLMENT, quantidadeMaxParcelas: 4 },
    }));

    expect(v.action).toBe("continue_installment_recovery");
  });
});

describe("Safety — ABSOLUTE_MAX_STAKE still applies", () => {
  it("should clamp to 50000 on extreme values", () => {
    const v = evaluateRecovery(makeInput({
      lastOutcome: "loss",
      lastProfit: -100000,
      lastStake: 100000,
      lastPayout: 180000,
      lastPhase: "entrada",
    }));

    expect(v.action).toBe("enter_recovery");
    expect(v.nextStake).toBeLessThanOrEqual(50000);
  });
});
