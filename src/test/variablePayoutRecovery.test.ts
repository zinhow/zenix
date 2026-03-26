/**
 * variablePayoutRecovery.test.ts
 *
 * Validates installment recovery behavior with variable payouts (real Deriv scenario).
 * Also validates that the corrected parcel division (N - parcelasExecutadas)
 * ensures recovery completes in exactly N consecutive wins.
 */

import { describe, it, expect } from "vitest";
import { evaluateRecovery, RecoveryInput, InstallmentConfig } from "../../worker/src/execution/strategyEngine/recoveryManager";

const INSTALLMENT_2: InstallmentConfig = {
  ativarRecuperacaoParcelada: true,
  parcelamentoAposPerda: 2,
  quantidadeParcelasRecuperacao: 2,
  quantidadeMaxParcelas: 0,
  lucroAdicionalRecuperacaoPct: 0,
};

const INSTALLMENT_4: InstallmentConfig = {
  ativarRecuperacaoParcelada: true,
  parcelamentoAposPerda: 2,
  quantidadeParcelasRecuperacao: 4,
  quantidadeMaxParcelas: 0,
  lucroAdicionalRecuperacaoPct: 0,
};

function makeInput(overrides: Partial<RecoveryInput> = {}): RecoveryInput {
  return {
    lastOutcome: "loss",
    lastProfit: -1,
    lastStake: 1,
    lastPayout: 1.80,
    lastPhase: "recuperacao",
    emRecuperacao: true,
    valorRecuperar: 100,
    parcelaAtual: 1,
    emRecuperacaoParcelada: true,
    prejuizoAcumuladoCiclo: 100,
    parcelasExecutadas: 0,
    consecutiveLossesRecovery: 2,
    recuperacaoAtiva: true,
    parcelasTotais: 1,
    valorEntrada: 10,
    perfilRisco: "moderado",
    percentualLucroRecuperacao: 0,
    installmentConfig: INSTALLMENT_2,
    ...overrides,
  };
}

// ─── TESTE 1: 2 parcelas → recovery encerra em exatamente 2 wins ────

describe("2 parcelas — recovery completa em exatamente 2 wins", () => {
  it("should have zero remaining after 2 consecutive wins", () => {
    const payout = 1.80;
    const netRate = 0.8;

    // Win 1: parcelasExecutadas=0, restantes=2, parcela = 100/2 = 50
    const v1 = evaluateRecovery(makeInput({
      lastOutcome: "win",
      lastProfit: 50, // exact parcel
      lastStake: 62.5, // 50 / 0.8
      lastPayout: 112.5,
      valorRecuperar: 100,
      parcelasExecutadas: 0,
    }));

    expect(v1.action).toBe("continue_installment_recovery");
    expect(v1.valorRecuperar).toBe(50);
    expect(v1.parcelasExecutadas).toBe(1);

    // Win 2: parcelasExecutadas=1, restantes=2-1=1, parcela = 50/1 = 50 (all remaining)
    const v2 = evaluateRecovery(makeInput({
      ...v1,
      lastOutcome: "win",
      lastProfit: 50, // recovers everything
      lastStake: 62.5,
      lastPayout: 112.5,
      valorRecuperar: v1.valorRecuperar,
      parcelasExecutadas: v1.parcelasExecutadas,
      parcelaAtual: v1.parcelaAtual,
    }));

    expect(v2.action).toBe("exit_recovery");
    expect(v2.valorRecuperar).toBe(0);
    expect(v2.emRecuperacao).toBe(false);
  });
});

// ─── TESTE 2: 4 parcelas → recovery encerra em exatamente 4 wins ────

describe("4 parcelas — recovery completa em exatamente 4 wins", () => {
  it("should have zero remaining after 4 consecutive wins", () => {
    let remaining = 100;
    let parcelasExec = 0;
    const totalParcels = 4;
    const netRate = 0.8;

    const steps: { profit: number; remaining: number }[] = [];

    for (let i = 0; i < totalParcels; i++) {
      const restantes = totalParcels - parcelasExec;
      const parcelaValor = remaining / restantes;
      const profit = parcelaValor; // exact recovery with constant payout

      const v = evaluateRecovery(makeInput({
        lastOutcome: "win",
        lastProfit: profit,
        lastStake: profit / netRate,
        lastPayout: (profit / netRate) * 1.80,
        valorRecuperar: remaining,
        parcelasExecutadas: parcelasExec,
        parcelaAtual: i + 1,
        installmentConfig: INSTALLMENT_4,
      }));

      remaining = v.valorRecuperar;
      parcelasExec = v.parcelasExecutadas;
      steps.push({ profit, remaining });
    }

    // Each win recovers exactly 1/N_remaining of the balance
    expect(steps[0].profit).toBe(25);     // 100/4
    expect(steps[0].remaining).toBe(75);
    expect(steps[1].profit).toBe(25);     // 75/3
    expect(steps[1].remaining).toBe(50);
    expect(steps[2].profit).toBe(25);     // 50/2
    expect(steps[2].remaining).toBe(25);
    expect(steps[3].profit).toBe(25);     // 25/1
    expect(steps[3].remaining).toBe(0);   // ZERO — recovery complete!
  });
});

// ─── TESTE 3: Payout variável — auto-corretivo e fecha em N wins ────

describe("Payout variável — auto-corretivo e fecha em N wins", () => {
  it("should adapt stake and close in N wins with variable payout", () => {
    // 2 parcels, variable payout
    // Win 1: payout 1.80 → net 0.8, parcela = 100/2 = 50
    const v1 = evaluateRecovery(makeInput({
      lastOutcome: "win",
      lastProfit: 50,
      lastStake: 62.5,
      lastPayout: 112.5,
      valorRecuperar: 100,
      parcelasExecutadas: 0,
    }));

    expect(v1.valorRecuperar).toBe(50);
    expect(v1.parcelasExecutadas).toBe(1);

    // Win 2: payout drops to 1.65 → net 0.65
    // parcelasRestantes = 2-1 = 1, parcela = 50/1 = 50 (all remaining)
    // stake = 50/0.65 = 76.92
    const v2 = evaluateRecovery(makeInput({
      ...v1,
      lastOutcome: "win",
      lastProfit: 50, // recovers exactly
      lastStake: 76.92,
      lastPayout: 126.92,
      valorRecuperar: v1.valorRecuperar,
      parcelasExecutadas: v1.parcelasExecutadas,
      parcelaAtual: v1.parcelaAtual,
    }));

    expect(v2.action).toBe("exit_recovery");
    expect(v2.valorRecuperar).toBe(0);
  });

  it("should increase stake when payout drops to compensate", () => {
    const highPayout = evaluateRecovery(makeInput({
      lastOutcome: "loss",
      lastProfit: -50,
      lastStake: 50,
      lastPayout: 90, // payout = 1.80
      lastPhase: "recuperacao",
      valorRecuperar: 100,
      prejuizoAcumuladoCiclo: 100,
      consecutiveLossesRecovery: 3,
      emRecuperacaoParcelada: true,
      installmentConfig: INSTALLMENT_2,
    }));

    const lowPayout = evaluateRecovery(makeInput({
      lastOutcome: "loss",
      lastProfit: -50,
      lastStake: 50,
      lastPayout: 75, // payout = 1.50
      lastPhase: "recuperacao",
      valorRecuperar: 100,
      prejuizoAcumuladoCiclo: 100,
      consecutiveLossesRecovery: 3,
      emRecuperacaoParcelada: true,
      installmentConfig: INSTALLMENT_2,
    }));

    // Lower payout → higher stake needed
    expect(lowPayout.nextStake).toBeGreaterThan(highPayout.nextStake);
  });
});

// ─── TESTE 4: Loss no meio do parcelado ─────────────────────

describe("Loss no meio do parcelado — redistribuição coerente", () => {
  it("loss adds to prejuizo, recalculates valorRecuperar, resets parcelasExecutadas", () => {
    // After 1 win (parcelasExec=1), a loss occurs
    const v = evaluateRecovery(makeInput({
      lastOutcome: "loss",
      lastProfit: -30,
      lastStake: 30,
      lastPayout: 54, // payout 1.80
      lastPhase: "recuperacao",
      emRecuperacao: true,
      emRecuperacaoParcelada: true,
      valorRecuperar: 50, // remaining after previous win
      parcelaAtual: 2,
      consecutiveLossesRecovery: 0, // was reset by previous win
      prejuizoAcumuladoCiclo: 100,
      parcelasExecutadas: 1,
      installmentConfig: INSTALLMENT_2,
    }));

    expect(v.action).toBe("continue_installment_recovery");
    expect(v.emRecuperacaoParcelada).toBe(true);
    // Raw loss added to prejuizo
    expect(v.prejuizoAcumuladoCiclo).toBe(130); // 100 + 30
    // valorRecuperar recalculated from full prejuizo (no lucro adicional in this config)
    expect(v.valorRecuperar).toBe(130);
    // parcelasExecutadas is NOT reset on loss when already in installment
    expect(v.parcelasExecutadas).toBe(1);
    expect(v.consecutiveLossesRecovery).toBe(1);
    expect(v.nextStake).toBeGreaterThan(0);
  });

  it("after loss, can still complete recovery with consecutive wins", () => {
    // valorRecuperar=130, parcelas=2, parcelasExec=1 (from previous loss path)
    // restantes = 2-1 = 1 → recovers all in 1 win (since we lost a parcel)
    // Actually after a loss, engine recalculates. Let's simulate fresh:
    // parcelasExecutadas stays at 1 after loss, restantes = 2-1=1
    // parcela = 130/1 = 130, stake = 130/0.8 = 162.5
    const v = evaluateRecovery(makeInput({
      lastOutcome: "win",
      lastProfit: 130,
      lastStake: 162.5,
      lastPayout: 292.5,
      valorRecuperar: 130,
      parcelasExecutadas: 1,
      parcelaAtual: 1,
      prejuizoAcumuladoCiclo: 130,
      installmentConfig: INSTALLMENT_2,
    }));

    expect(v.action).toBe("exit_recovery");
    expect(v.valorRecuperar).toBe(0);
  });
});

// ─── TESTE 5: Última parcela usa restante real ──────────────

describe("Última parcela — usa restante real e encerra", () => {
  it("last parcel targets all remaining and exits cleanly", () => {
    // 4 parcelas, 3 already executed, remaining = 25
    // restantes = 4-3 = 1, parcela = 25/1 = 25 (all remaining)
    const v = evaluateRecovery(makeInput({
      lastOutcome: "win",
      lastProfit: 25,
      lastStake: 31.25,
      lastPayout: 56.25,
      valorRecuperar: 25,
      parcelasExecutadas: 3,
      parcelaAtual: 4,
      prejuizoAcumuladoCiclo: 100,
      installmentConfig: INSTALLMENT_4,
    }));

    expect(v.action).toBe("exit_recovery");
    expect(v.valorRecuperar).toBe(0);
    expect(v.emRecuperacao).toBe(false);
    expect(v.emRecuperacaoParcelada).toBe(false);
    expect(v.prejuizoAcumuladoCiclo).toBe(0);
    expect(v.nextStake).toBe(10); // back to valorEntrada
  });
});

// ─── TESTE 6: Auto-correção com payout inesperado ───────────

describe("Auto-correção com payout inesperado", () => {
  it("if actual profit < expected, next parcel compensates via remaining", () => {
    // Expected profit = 50, actual = 40
    const v = evaluateRecovery(makeInput({
      lastOutcome: "win",
      lastProfit: 40,
      lastStake: 62.5,
      lastPayout: 102.5,
      valorRecuperar: 100,
      parcelasExecutadas: 0,
    }));

    expect(v.valorRecuperar).toBe(60); // 100 - 40
    expect(v.parcelasExecutadas).toBe(1);
    // restantes = 2-1 = 1, so next parcel = 60/1 = 60 (full remaining)
    // This self-corrects — next win recovers everything
  });

  it("if actual profit > expected, recovery exits faster", () => {
    const v = evaluateRecovery(makeInput({
      lastOutcome: "win",
      lastProfit: 100, // covers everything
      lastStake: 62.5,
      lastPayout: 162.5,
      valorRecuperar: 100,
      parcelasExecutadas: 0,
    }));

    expect(v.action).toBe("exit_recovery");
    expect(v.valorRecuperar).toBe(0);
  });
});

// ─── TESTE 7: Payout muito baixo eleva stake ────────────────

describe("Risco — payout muito baixo eleva stake", () => {
  it("payout 1.10 requires very high stake, clamped by ABSOLUTE_MAX", () => {
    const v = evaluateRecovery(makeInput({
      lastOutcome: "loss",
      lastProfit: -50,
      lastStake: 50,
      lastPayout: 55, // payout = 1.10
      lastPhase: "recuperacao",
      valorRecuperar: 100,
      prejuizoAcumuladoCiclo: 100,
      consecutiveLossesRecovery: 3,
      emRecuperacaoParcelada: true,
    }));

    expect(v.nextStake).toBeGreaterThan(100);
    expect(v.nextStake).toBeLessThanOrEqual(50000);
  });
});
