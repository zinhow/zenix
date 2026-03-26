/**
 * multiCycleRecovery.test.ts
 *
 * End-to-end cycle validation for the recovery engine.
 * Proves coherence across multiple recovery cycles in a single session,
 * including: normal recovery → installment transition → partial wins →
 * mid-installment losses → full exit → re-entry.
 *
 * NO REFACTORING — pure validation of existing evaluateRecovery().
 */

import { describe, it, expect } from "vitest";
import {
  evaluateRecovery,
  RecoveryInput,
  RecoveryVerdict,
  InstallmentConfig,
} from "../../worker/src/execution/strategyEngine/recoveryManager";

// ─── Helpers ───────────────────────────────────────────────

const IC_2: InstallmentConfig = {
  ativarRecuperacaoParcelada: true,
  parcelamentoAposPerda: 2,
  quantidadeParcelasRecuperacao: 2,
  quantidadeMaxParcelas: 0,
  lucroAdicionalRecuperacaoPct: 0,
};

const IC_4: InstallmentConfig = {
  ativarRecuperacaoParcelada: true,
  parcelamentoAposPerda: 3,
  quantidadeParcelasRecuperacao: 4,
  quantidadeMaxParcelas: 0,
  lucroAdicionalRecuperacaoPct: 0,
};

function base(overrides: Partial<RecoveryInput> = {}): RecoveryInput {
  return {
    lastOutcome: "loss",
    lastProfit: -10,
    lastStake: 10,
    lastPayout: 18,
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
    valorEntrada: 10,
    perfilRisco: "moderado",
    percentualLucroRecuperacao: 0,
    installmentConfig: IC_2,
    ...overrides,
  };
}

/** Chain a verdict back into input for next evaluation step */
function chain(prev: RecoveryVerdict, trade: Partial<RecoveryInput>): RecoveryInput {
  return base({
    emRecuperacao: prev.emRecuperacao,
    valorRecuperar: prev.valorRecuperar,
    parcelaAtual: prev.parcelaAtual,
    emRecuperacaoParcelada: prev.emRecuperacaoParcelada,
    prejuizoAcumuladoCiclo: prev.prejuizoAcumuladoCiclo,
    parcelasExecutadas: prev.parcelasExecutadas,
    consecutiveLossesRecovery: prev.consecutiveLossesRecovery,
    lastPhase: "recuperacao",
    ...trade,
  });
}


// ─── CICLO COMPLETO CORRETO ────────────────────────────────

describe("Ciclo completo — entry → recovery → installment → wins → exit → re-entry", () => {
  it("full lifecycle with 2-parcel installment (threshold=2)", () => {
    const PAYOUT_MULT = 1.8;
    const NET = 0.8;

    // ── TRADE 1: Entry loss (-10) → enter_recovery ──
    const t1 = evaluateRecovery(base({
      lastProfit: -10,
      lastStake: 10,
      lastPayout: 18,
    }));
    expect(t1.action).toBe("enter_recovery");
    expect(t1.emRecuperacao).toBe(true);
    expect(t1.emRecuperacaoParcelada).toBe(false);
    expect(t1.valorRecuperar).toBe(10);
    expect(t1.prejuizoAcumuladoCiclo).toBe(10);
    expect(t1.consecutiveLossesRecovery).toBe(1);

    // ── TRADE 2: Recovery loss (-12.5) → enter_installment (consecutive=2 >= threshold=2) ──
    const t2 = evaluateRecovery(chain(t1, {
      lastOutcome: "loss",
      lastProfit: -12.5,
      lastStake: 12.5,
      lastPayout: 22.5,
    }));
    expect(t2.action).toBe("enter_installment_recovery");
    expect(t2.emRecuperacaoParcelada).toBe(true);
    expect(t2.consecutiveLossesRecovery).toBe(2);
    expect(t2.prejuizoAcumuladoCiclo).toBe(22.5); // 10 + 12.5
    expect(t2.valorRecuperar).toBe(22.5); // no lucro adicional
    expect(t2.parcelasExecutadas).toBe(0);

    // ── TRADE 3: Installment win (parcela 1 of 2) ──
    // parcela = 22.5 / 2 = 11.25, stake = 11.25 / 0.8 = 14.0625
    const profit3 = 11.25;
    const t3 = evaluateRecovery(chain(t2, {
      lastOutcome: "win",
      lastProfit: profit3,
      lastStake: 14.0625,
      lastPayout: 25.3125,
    }));
    expect(t3.action).toBe("continue_installment_recovery");
    expect(t3.valorRecuperar).toBe(11.25); // 22.5 - 11.25
    expect(t3.parcelasExecutadas).toBe(1);
    expect(t3.prejuizoAcumuladoCiclo).toBe(22.5); // IMMUTABLE on win
    expect(t3.consecutiveLossesRecovery).toBe(0);

    // ── TRADE 4: Installment win (parcela 2 of 2) → exit ──
    // restantes = 2-1 = 1, parcela = 11.25 / 1 = 11.25
    const profit4 = 11.25;
    const t4 = evaluateRecovery(chain(t3, {
      lastOutcome: "win",
      lastProfit: profit4,
      lastStake: 14.0625,
      lastPayout: 25.3125,
    }));
    expect(t4.action).toBe("exit_recovery");
    expect(t4.valorRecuperar).toBe(0);
    expect(t4.emRecuperacao).toBe(false);
    expect(t4.emRecuperacaoParcelada).toBe(false);
    expect(t4.prejuizoAcumuladoCiclo).toBe(0);
    expect(t4.parcelasExecutadas).toBe(0);
    expect(t4.nextStake).toBe(10); // back to valorEntrada
  });
});

// ─── CICLO 2: Loss no meio do parcelado ────────────────────

describe("Ciclo com loss no meio do parcelado", () => {
  it("loss during installment adds to debt, continues, then exits on enough wins", () => {
    const NET = 0.8;

    // Setup: already in installment mode with valorRecuperar=100, 2 parcels
    // ── WIN 1: parcela = 100/2 = 50 ──
    const t1 = evaluateRecovery(base({
      lastOutcome: "win",
      lastProfit: 50,
      lastStake: 62.5,
      lastPayout: 112.5,
      lastPhase: "recuperacao",
      emRecuperacao: true,
      emRecuperacaoParcelada: true,
      valorRecuperar: 100,
      prejuizoAcumuladoCiclo: 100,
      parcelasExecutadas: 0,
      parcelaAtual: 1,
      consecutiveLossesRecovery: 2,
    }));
    expect(t1.action).toBe("continue_installment_recovery");
    expect(t1.valorRecuperar).toBe(50);
    expect(t1.parcelasExecutadas).toBe(1);

    // ── LOSS mid-installment: -30 ──
    const t2 = evaluateRecovery(chain(t1, {
      lastOutcome: "loss",
      lastProfit: -30,
      lastStake: 62.5,
      lastPayout: 112.5,
    }));
    expect(t2.action).toBe("continue_installment_recovery");
    expect(t2.emRecuperacaoParcelada).toBe(true);
    expect(t2.prejuizoAcumuladoCiclo).toBe(130); // 100 + 30
    expect(t2.valorRecuperar).toBe(130); // recalculated from full prejuizo
    // parcelasExecutadas preserved (was 1, stays 1)
    expect(t2.parcelasExecutadas).toBe(1);
    expect(t2.consecutiveLossesRecovery).toBe(1);

    // ── WIN after loss: restantes = 2-1 = 1, parcela = 130/1 = 130 → exit ──
    const t3 = evaluateRecovery(chain(t2, {
      lastOutcome: "win",
      lastProfit: 130,
      lastStake: 162.5,
      lastPayout: 292.5,
    }));
    expect(t3.action).toBe("exit_recovery");
    expect(t3.valorRecuperar).toBe(0);
    expect(t3.emRecuperacao).toBe(false);
    expect(t3.prejuizoAcumuladoCiclo).toBe(0);
    expect(t3.parcelasExecutadas).toBe(0);
    expect(t3.nextStake).toBe(10);
  });
});

// ─── CICLO 3: Múltiplos ciclos na mesma sessão ─────────────

describe("Múltiplos ciclos de recovery na mesma sessão", () => {
  it("cycle 1 exits cleanly, cycle 2 starts fresh with no residual", () => {
    // ── CYCLE 1: Quick 1-shot recovery (loss then win) ──
    const c1_loss = evaluateRecovery(base({
      lastProfit: -10,
      lastStake: 10,
      lastPayout: 18,
    }));
    expect(c1_loss.action).toBe("enter_recovery");

    const c1_win = evaluateRecovery(chain(c1_loss, {
      lastOutcome: "win",
      lastProfit: 10,
      lastStake: 12.5,
      lastPayout: 22.5,
    }));
    expect(c1_win.action).toBe("exit_recovery");
    expect(c1_win.valorRecuperar).toBe(0);
    expect(c1_win.emRecuperacao).toBe(false);
    expect(c1_win.prejuizoAcumuladoCiclo).toBe(0);

    // ── Normal win between cycles ──
    const normal_win = evaluateRecovery(base({
      lastOutcome: "win",
      lastProfit: 8,
      lastStake: 10,
      lastPayout: 18,
      lastPhase: "entrada",
      emRecuperacao: false,
    }));
    expect(normal_win.action).toBe("stay_normal");

    // ── CYCLE 2: New entry loss → new recovery ──
    const c2_loss = evaluateRecovery(base({
      lastProfit: -15,
      lastStake: 15,
      lastPayout: 27,
    }));
    expect(c2_loss.action).toBe("enter_recovery");
    expect(c2_loss.valorRecuperar).toBe(15); // fresh, no cycle 1 residual
    expect(c2_loss.prejuizoAcumuladoCiclo).toBe(15);
    expect(c2_loss.parcelasExecutadas).toBe(0);
    expect(c2_loss.consecutiveLossesRecovery).toBe(1);

    // Loss in cycle 2 → triggers installment (threshold=2)
    const c2_loss2 = evaluateRecovery(chain(c2_loss, {
      lastOutcome: "loss",
      lastProfit: -18.75,
      lastStake: 18.75,
      lastPayout: 33.75,
    }));
    expect(c2_loss2.action).toBe("enter_installment_recovery");
    expect(c2_loss2.emRecuperacaoParcelada).toBe(true);
    expect(c2_loss2.prejuizoAcumuladoCiclo).toBe(33.75); // 15 + 18.75
    expect(c2_loss2.parcelasExecutadas).toBe(0);

    // Win parcela 1: parcela = 33.75 / 2 = 16.875
    const c2_win1 = evaluateRecovery(chain(c2_loss2, {
      lastOutcome: "win",
      lastProfit: 16.875,
      lastStake: 21.09,
      lastPayout: 37.97,
    }));
    expect(c2_win1.action).toBe("continue_installment_recovery");
    expect(c2_win1.valorRecuperar).toBeCloseTo(16.875);
    expect(c2_win1.parcelasExecutadas).toBe(1);

    // Win parcela 2: restantes=1, parcela = 16.875 → exit
    const c2_win2 = evaluateRecovery(chain(c2_win1, {
      lastOutcome: "win",
      lastProfit: 16.875,
      lastStake: 21.09,
      lastPayout: 37.97,
    }));
    expect(c2_win2.action).toBe("exit_recovery");
    expect(c2_win2.valorRecuperar).toBe(0);
    expect(c2_win2.emRecuperacao).toBe(false);
    expect(c2_win2.emRecuperacaoParcelada).toBe(false);
    expect(c2_win2.prejuizoAcumuladoCiclo).toBe(0);
    expect(c2_win2.nextStake).toBe(10); // back to valorEntrada
  });
});

// ─── CICLO 4: 4 parcelas com loss intercalada ──────────────

describe("4 parcelas com loss intercalada no meio", () => {
  it("handles loss during 4-parcel installment, redistributes correctly", () => {
    const ic = IC_4;

    // Already in installment, valorRecuperar=120, 4 parcelas, 0 exec
    // Win 1: parcela = 120/4 = 30
    const t1 = evaluateRecovery(base({
      lastOutcome: "win",
      lastProfit: 30,
      lastStake: 37.5,
      lastPayout: 67.5,
      lastPhase: "recuperacao",
      emRecuperacao: true,
      emRecuperacaoParcelada: true,
      valorRecuperar: 120,
      prejuizoAcumuladoCiclo: 120,
      parcelasExecutadas: 0,
      parcelaAtual: 1,
      consecutiveLossesRecovery: 3,
      installmentConfig: ic,
    }));
    expect(t1.valorRecuperar).toBe(90); // 120-30
    expect(t1.parcelasExecutadas).toBe(1);

    // Win 2: restantes = 4-1 = 3, parcela = 90/3 = 30
    const t2 = evaluateRecovery(chain(t1, {
      lastOutcome: "win",
      lastProfit: 30,
      lastStake: 37.5,
      lastPayout: 67.5,
      installmentConfig: ic,
    }));
    expect(t2.valorRecuperar).toBe(60);
    expect(t2.parcelasExecutadas).toBe(2);

    // LOSS mid-installment: -20
    const t3 = evaluateRecovery(chain(t2, {
      lastOutcome: "loss",
      lastProfit: -20,
      lastStake: 37.5,
      lastPayout: 67.5,
      installmentConfig: ic,
    }));
    expect(t3.emRecuperacaoParcelada).toBe(true);
    expect(t3.prejuizoAcumuladoCiclo).toBe(140); // 120 + 20
    expect(t3.valorRecuperar).toBe(140); // recalculated
    // parcelasExecutadas preserved at 2
    expect(t3.parcelasExecutadas).toBe(2);

    // Win 3: restantes = 4-2 = 2, parcela = 140/2 = 70
    const t4 = evaluateRecovery(chain(t3, {
      lastOutcome: "win",
      lastProfit: 70,
      lastStake: 87.5,
      lastPayout: 157.5,
      installmentConfig: ic,
    }));
    expect(t4.valorRecuperar).toBe(70);
    expect(t4.parcelasExecutadas).toBe(3);

    // Win 4: restantes = 4-3 = 1, parcela = 70/1 = 70 → exit
    const t5 = evaluateRecovery(chain(t4, {
      lastOutcome: "win",
      lastProfit: 70,
      lastStake: 87.5,
      lastPayout: 157.5,
      installmentConfig: ic,
    }));
    expect(t5.action).toBe("exit_recovery");
    expect(t5.valorRecuperar).toBe(0);
    expect(t5.emRecuperacao).toBe(false);
    expect(t5.prejuizoAcumuladoCiclo).toBe(0);
    expect(t5.nextStake).toBe(10);
  });
});

// ─── CICLO 5: Conservador NÃO entra em installment ────────

describe("Conservador — usa parcelled martingale, nunca installment", () => {
  it("conservador loss never triggers installment mode", () => {
    const v = evaluateRecovery(base({
      perfilRisco: "conservador",
      lastOutcome: "loss",
      lastProfit: -10,
      lastStake: 10,
      lastPayout: 18,
      lastPhase: "recuperacao",
      emRecuperacao: true,
      valorRecuperar: 20,
      parcelaAtual: 1,
      consecutiveLossesRecovery: 10, // way above any threshold
      prejuizoAcumuladoCiclo: 20,
      parcelasTotais: 3,
    }));

    expect(v.action).toBe("continue_recovery");
    expect(v.emRecuperacaoParcelada).toBe(false);
  });
});

// ─── CICLO 6: Fixo nunca entra em recovery ─────────────────

describe("Fixo — nunca entra em recovery", () => {
  it("entry loss with fixo profile stays normal", () => {
    const v = evaluateRecovery(base({
      perfilRisco: "fixo",
      lastProfit: -10,
      lastStake: 10,
      lastPayout: 18,
    }));
    expect(v.action).toBe("stay_normal");
    expect(v.emRecuperacao).toBe(false);
    expect(v.nextStake).toBe(10);
  });
});

// ─── CICLO 7: Verificação de estado limpo entre ciclos ─────

describe("Estado limpo — nenhum residual entre ciclos", () => {
  it("all state fields reset to zero after exit_recovery", () => {
    // Force exit via full win
    const v = evaluateRecovery(base({
      lastOutcome: "win",
      lastProfit: 100,
      lastStake: 125,
      lastPayout: 225,
      lastPhase: "recuperacao",
      emRecuperacao: true,
      emRecuperacaoParcelada: true,
      valorRecuperar: 80,
      prejuizoAcumuladoCiclo: 200,
      parcelasExecutadas: 3,
      parcelaAtual: 4,
      consecutiveLossesRecovery: 0,
    }));

    expect(v.action).toBe("exit_recovery");
    expect(v.emRecuperacao).toBe(false);
    expect(v.emRecuperacaoParcelada).toBe(false);
    expect(v.valorRecuperar).toBe(0);
    expect(v.prejuizoAcumuladoCiclo).toBe(0);
    expect(v.parcelasExecutadas).toBe(0);
    expect(v.consecutiveLossesRecovery).toBe(0);
    expect(v.parcelaAtual).toBe(0);
    expect(v.nextStake).toBe(10);
  });
});
