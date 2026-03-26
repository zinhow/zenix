/**
 * multiCycleRecovery.profit.test.ts
 *
 * Validates that lucro adicional (percentualLucroRecuperacaoPct / lucroAdicionalRecuperacaoPct)
 * works correctly with installment recovery.
 *
 * NO changes to recoveryManager — pure validation.
 */

import { describe, it, expect } from "vitest";
import {
  evaluateRecovery,
  RecoveryInput,
  InstallmentConfig,
} from "../../worker/src/execution/strategyEngine/recoveryManager";

function makeIC(parcelas: number, lucroPct: number, triggerAfter = 2): InstallmentConfig {
  return {
    ativarRecuperacaoParcelada: true,
    parcelamentoAposPerda: triggerAfter,
    quantidadeParcelasRecuperacao: parcelas,
    quantidadeMaxParcelas: 0,
    lucroAdicionalRecuperacaoPct: lucroPct,
  };
}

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
    percentualLucroRecuperacao: 20,
    installmentConfig: makeIC(2, 20),
    ...overrides,
  };
}

/**
 * Helper: chain calls through the engine, feeding each verdict back as input.
 * outcomes: array of { outcome, stake, payout }
 */
function chainTrades(
  initial: Partial<RecoveryInput>,
  outcomes: Array<{ outcome: "win" | "loss"; stake: number; payoutMult: number }>,
) {
  const verdicts: ReturnType<typeof evaluateRecovery>[] = [];
  let state = initial;

  for (const o of outcomes) {
    const profit = o.outcome === "win" ? o.stake * (o.payoutMult - 1) : -o.stake;
    const v = evaluateRecovery(base({
      ...state,
      lastOutcome: o.outcome,
      lastProfit: profit,
      lastStake: o.stake,
      lastPayout: o.stake * o.payoutMult,
      lastPhase: state.emRecuperacao ? "recuperacao" : "entrada",
    }));
    verdicts.push(v);
    // Feed verdict state forward
    state = {
      ...state,
      emRecuperacao: v.emRecuperacao,
      valorRecuperar: v.valorRecuperar,
      parcelaAtual: v.parcelaAtual,
      emRecuperacaoParcelada: v.emRecuperacaoParcelada,
      prejuizoAcumuladoCiclo: v.prejuizoAcumuladoCiclo,
      parcelasExecutadas: v.parcelasExecutadas,
      consecutiveLossesRecovery: v.consecutiveLossesRecovery,
    };
  }
  return verdicts;
}

describe("Installment recovery with lucro adicional", () => {

  // ─── TEST 1: 2 parcelas + 20% lucro ────────────────────────
  it("TEST 1: 2 parcels + 20% profit — closes in exactly 2 wins", () => {
    const ic = makeIC(2, 20, 2);
    const mult = 1.8;
    const netRate = 0.8;

    // Step 1: entry loss of 10
    const v1 = evaluateRecovery(base({
      lastProfit: -10, lastStake: 10, lastPayout: 18,
      percentualLucroRecuperacao: 20, installmentConfig: ic,
    }));
    expect(v1.action).toBe("enter_recovery");
    expect(v1.valorRecuperar).toBeCloseTo(12, 2); // 10 * 1.20
    expect(v1.prejuizoAcumuladoCiclo).toBe(10);

    // Step 2: recovery loss of v1.nextStake → triggers installment (2nd consecutive loss)
    const v2 = evaluateRecovery(base({
      lastOutcome: "loss",
      lastProfit: -v1.nextStake,
      lastStake: v1.nextStake,
      lastPayout: v1.nextStake * mult,
      lastPhase: "recuperacao",
      emRecuperacao: true,
      valorRecuperar: v1.valorRecuperar,
      parcelaAtual: v1.parcelaAtual,
      prejuizoAcumuladoCiclo: v1.prejuizoAcumuladoCiclo,
      parcelasExecutadas: 0,
      consecutiveLossesRecovery: v1.consecutiveLossesRecovery,
      percentualLucroRecuperacao: 20,
      installmentConfig: ic,
    }));
    expect(v2.action).toBe("enter_installment_recovery");
    expect(v2.emRecuperacaoParcelada).toBe(true);
    // totalRecuperar = newPrejuizo * 1.20
    const expectedPrejuizo = 10 + v1.nextStake;
    expect(v2.prejuizoAcumuladoCiclo).toBeCloseTo(expectedPrejuizo, 2);
    expect(v2.valorRecuperar).toBeCloseTo(expectedPrejuizo * 1.20, 2);

    // Step 3: WIN 1 — use the suggested stake
    const win1Stake = v2.nextStake;
    const win1Profit = win1Stake * netRate;

    const v3 = evaluateRecovery(base({
      lastOutcome: "win",
      lastProfit: win1Profit,
      lastStake: win1Stake,
      lastPayout: win1Stake * mult,
      lastPhase: "recuperacao",
      emRecuperacao: true,
      valorRecuperar: v2.valorRecuperar,
      parcelaAtual: v2.parcelaAtual,
      emRecuperacaoParcelada: true,
      prejuizoAcumuladoCiclo: v2.prejuizoAcumuladoCiclo,
      parcelasExecutadas: v2.parcelasExecutadas,
      consecutiveLossesRecovery: 0,
      percentualLucroRecuperacao: 20,
      installmentConfig: ic,
    }));
    expect(v3.action).toBe("continue_installment_recovery");
    expect(v3.parcelasExecutadas).toBe(1);
    // Half the debt should be recovered
    expect(v3.valorRecuperar).toBeCloseTo(v2.valorRecuperar / 2, 1);

    // Step 4: WIN 2 — last parcel, should exit
    const win2Stake = v3.nextStake;
    const win2Profit = win2Stake * netRate;

    const v4 = evaluateRecovery(base({
      lastOutcome: "win",
      lastProfit: win2Profit,
      lastStake: win2Stake,
      lastPayout: win2Stake * mult,
      lastPhase: "recuperacao",
      emRecuperacao: true,
      valorRecuperar: v3.valorRecuperar,
      parcelaAtual: v3.parcelaAtual,
      emRecuperacaoParcelada: true,
      prejuizoAcumuladoCiclo: v3.prejuizoAcumuladoCiclo,
      parcelasExecutadas: 1,
      consecutiveLossesRecovery: 0,
      percentualLucroRecuperacao: 20,
      installmentConfig: ic,
    }));
    expect(v4.action).toBe("exit_recovery");
    expect(v4.valorRecuperar).toBe(0);
    expect(v4.prejuizoAcumuladoCiclo).toBe(0);
  });

  // ─── TEST 2: 4 parcelas + 15% lucro ────────────────────────
  it("TEST 2: 4 parcels + 15% profit — closes in exactly 4 wins", () => {
    const ic = makeIC(4, 15, 2);
    const mult = 1.8;
    const netRate = 0.8;

    // Entry loss
    const v1 = evaluateRecovery(base({
      lastProfit: -10, lastStake: 10, lastPayout: 18,
      percentualLucroRecuperacao: 15, installmentConfig: ic,
    }));
    expect(v1.action).toBe("enter_recovery");

    // Recovery loss → triggers installment
    const v2 = evaluateRecovery(base({
      lastOutcome: "loss",
      lastProfit: -v1.nextStake,
      lastStake: v1.nextStake,
      lastPayout: v1.nextStake * mult,
      lastPhase: "recuperacao",
      emRecuperacao: true,
      valorRecuperar: v1.valorRecuperar,
      parcelaAtual: v1.parcelaAtual,
      prejuizoAcumuladoCiclo: v1.prejuizoAcumuladoCiclo,
      parcelasExecutadas: 0,
      consecutiveLossesRecovery: v1.consecutiveLossesRecovery,
      percentualLucroRecuperacao: 15,
      installmentConfig: ic,
    }));
    expect(v2.action).toBe("enter_installment_recovery");

    // Chain 4 wins using suggested stakes
    let state = {
      emRecuperacao: v2.emRecuperacao,
      valorRecuperar: v2.valorRecuperar,
      parcelaAtual: v2.parcelaAtual,
      emRecuperacaoParcelada: v2.emRecuperacaoParcelada,
      prejuizoAcumuladoCiclo: v2.prejuizoAcumuladoCiclo,
      parcelasExecutadas: v2.parcelasExecutadas,
      consecutiveLossesRecovery: v2.consecutiveLossesRecovery,
      nextStake: v2.nextStake,
    };

    for (let i = 0; i < 4; i++) {
      const stake = state.nextStake;
      const profit = stake * netRate;
      const v = evaluateRecovery(base({
        lastOutcome: "win",
        lastProfit: profit,
        lastStake: stake,
        lastPayout: stake * mult,
        lastPhase: "recuperacao",
        emRecuperacao: true,
        valorRecuperar: state.valorRecuperar,
        parcelaAtual: state.parcelaAtual,
        emRecuperacaoParcelada: true,
        prejuizoAcumuladoCiclo: state.prejuizoAcumuladoCiclo,
        parcelasExecutadas: state.parcelasExecutadas,
        consecutiveLossesRecovery: 0,
        percentualLucroRecuperacao: 15,
        installmentConfig: ic,
      }));

      if (i < 3) {
        expect(v.action).toBe("continue_installment_recovery");
      } else {
        expect(v.action).toBe("exit_recovery");
        expect(v.valorRecuperar).toBe(0);
      }

      state = {
        emRecuperacao: v.emRecuperacao,
        valorRecuperar: v.valorRecuperar,
        parcelaAtual: v.parcelaAtual,
        emRecuperacaoParcelada: v.emRecuperacaoParcelada,
        prejuizoAcumuladoCiclo: v.prejuizoAcumuladoCiclo,
        parcelasExecutadas: v.parcelasExecutadas,
        consecutiveLossesRecovery: v.consecutiveLossesRecovery,
        nextStake: v.nextStake,
      };
    }
  });

  // ─── TEST 3: lucro + payout variável ───────────────────────
  it("TEST 3: variable payout + 20% profit — auto-corrects and closes in N wins", () => {
    const ic = makeIC(2, 20, 2);

    // Entry loss: 50
    const v1 = evaluateRecovery(base({
      lastProfit: -50, lastStake: 50, lastPayout: 90,
      percentualLucroRecuperacao: 20, installmentConfig: ic,
    }));
    expect(v1.valorRecuperar).toBeCloseTo(60, 2); // 50*1.20

    // Recovery loss → installment
    const v2 = evaluateRecovery(base({
      lastOutcome: "loss",
      lastProfit: -v1.nextStake,
      lastStake: v1.nextStake,
      lastPayout: v1.nextStake * 1.8,
      lastPhase: "recuperacao",
      emRecuperacao: true,
      valorRecuperar: v1.valorRecuperar,
      parcelaAtual: v1.parcelaAtual,
      prejuizoAcumuladoCiclo: v1.prejuizoAcumuladoCiclo,
      parcelasExecutadas: 0,
      consecutiveLossesRecovery: v1.consecutiveLossesRecovery,
      percentualLucroRecuperacao: 20,
      installmentConfig: ic,
    }));
    expect(v2.action).toBe("enter_installment_recovery");
    const totalPrejuizo = v2.prejuizoAcumuladoCiclo;
    expect(v2.valorRecuperar).toBeCloseTo(totalPrejuizo * 1.20, 2);

    // Alternate payouts: 1.9, 1.8, 1.8... until exit or near-zero residual
    // Variable payout means the stake sized for one payout may under/over-recover
    // The system auto-corrects by recalculating from last observed payout
    const payouts = [1.9, 1.8, 1.8, 1.8, 1.8, 1.8, 1.8, 1.8];
    let state = {
      valorRecuperar: v2.valorRecuperar,
      parcelaAtual: v2.parcelaAtual,
      prejuizoAcumuladoCiclo: v2.prejuizoAcumuladoCiclo,
      parcelasExecutadas: v2.parcelasExecutadas,
      consecutiveLossesRecovery: 0 as number,
      nextStake: v2.nextStake,
    };

    let exited = false;
    for (let i = 0; i < payouts.length; i++) {
      const mult = payouts[i];
      const stake = state.nextStake;
      if (stake <= 0) break; // rounding plateau — residual is negligible
      const profit = stake * (mult - 1);

      const v = evaluateRecovery(base({
        lastOutcome: "win",
        lastProfit: profit,
        lastStake: stake,
        lastPayout: stake * mult,
        lastPhase: "recuperacao",
        emRecuperacao: true,
        valorRecuperar: state.valorRecuperar,
        parcelaAtual: state.parcelaAtual,
        emRecuperacaoParcelada: true,
        prejuizoAcumuladoCiclo: state.prejuizoAcumuladoCiclo,
        parcelasExecutadas: state.parcelasExecutadas,
        consecutiveLossesRecovery: 0,
        percentualLucroRecuperacao: 20,
        installmentConfig: ic,
      }));

      if (v.action === "exit_recovery") {
        expect(v.valorRecuperar).toBe(0);
        exited = true;
        break;
      }

      state = {
        valorRecuperar: v.valorRecuperar,
        parcelaAtual: v.parcelaAtual,
        prejuizoAcumuladoCiclo: v.prejuizoAcumuladoCiclo,
        parcelasExecutadas: v.parcelasExecutadas,
        consecutiveLossesRecovery: v.consecutiveLossesRecovery,
        nextStake: v.nextStake,
      };
    }

    // With variable payout, either exited cleanly or residual is negligible (< 0.01)
    if (!exited) {
      expect(state.valorRecuperar).toBeLessThan(0.01);
    }
  });

  // ─── TEST 4: lucro + loss no meio ──────────────────────────
  it("TEST 4: loss mid-installment + 20% profit — debt updated, parcels preserved", () => {
    const ic = makeIC(3, 20, 1);
    const mult = 1.8;
    const netRate = 0.8;

    // Already in installment: prejuizo=30, valorRecuperar=36 (30*1.20)
    const prejuizo = 30;
    const valorRecuperar = 36;

    // WIN 1: covers 1/3
    const stake1 = (valorRecuperar / 3) / netRate;
    const profit1 = stake1 * netRate; // = valorRecuperar/3 = 12
    const remaining1 = valorRecuperar - profit1; // 24

    const v1 = evaluateRecovery(base({
      lastOutcome: "win",
      lastProfit: profit1,
      lastStake: stake1,
      lastPayout: stake1 * mult,
      lastPhase: "recuperacao",
      emRecuperacao: true,
      valorRecuperar: valorRecuperar,
      emRecuperacaoParcelada: true,
      prejuizoAcumuladoCiclo: prejuizo,
      parcelasExecutadas: 0,
      consecutiveLossesRecovery: 0,
      percentualLucroRecuperacao: 20,
      installmentConfig: ic,
    }));
    expect(v1.action).toBe("continue_installment_recovery");
    expect(v1.valorRecuperar).toBeCloseTo(remaining1, 1);
    expect(v1.parcelasExecutadas).toBe(1);

    // LOSS during installment
    const lossStake = v1.nextStake;
    const v2 = evaluateRecovery(base({
      lastOutcome: "loss",
      lastProfit: -lossStake,
      lastStake: lossStake,
      lastPayout: lossStake * mult,
      lastPhase: "recuperacao",
      emRecuperacao: true,
      valorRecuperar: v1.valorRecuperar,
      emRecuperacaoParcelada: true,
      prejuizoAcumuladoCiclo: v1.prejuizoAcumuladoCiclo,
      parcelasExecutadas: v1.parcelasExecutadas,
      consecutiveLossesRecovery: 1,
      percentualLucroRecuperacao: 20,
      installmentConfig: ic,
    }));

    expect(v2.emRecuperacaoParcelada).toBe(true);
    // Prejuizo increased by lossStake
    expect(v2.prejuizoAcumuladoCiclo).toBeCloseTo(prejuizo + lossStake, 1);
    // valorRecuperar recalculated from new prejuizo
    expect(v2.valorRecuperar).toBeCloseTo(v2.prejuizoAcumuladoCiclo * 1.20, 1);
    // parcelasExecutadas preserved
    expect(v2.parcelasExecutadas).toBe(v1.parcelasExecutadas);
  });

  // ─── TEST 5: lucro alto (stress) ───────────────────────────
  it("TEST 5: 100% profit target — closes in exactly 2 wins", () => {
    const ic = makeIC(2, 100, 1);
    const mult = 1.8;
    const netRate = 0.8;
    const loss = 10000;

    // Already in installment: prejuizo=10000, valorRecuperar=20000 (10000*2.0)
    const valorRecuperar = 20000;

    // WIN 1: half = 10000, stake = 10000/0.8 = 12500
    const stake1 = 12500;
    const profit1 = stake1 * netRate; // 10000

    const v1 = evaluateRecovery(base({
      lastOutcome: "win",
      lastProfit: profit1,
      lastStake: stake1,
      lastPayout: stake1 * mult,
      lastPhase: "recuperacao",
      emRecuperacao: true,
      valorRecuperar: valorRecuperar,
      emRecuperacaoParcelada: true,
      prejuizoAcumuladoCiclo: loss,
      parcelasExecutadas: 0,
      consecutiveLossesRecovery: 0,
      percentualLucroRecuperacao: 100,
      installmentConfig: ic,
    }));
    expect(v1.action).toBe("continue_installment_recovery");
    expect(v1.valorRecuperar).toBeCloseTo(10000, 1);

    // WIN 2
    const stake2 = v1.nextStake;
    const profit2 = stake2 * netRate;
    const v2 = evaluateRecovery(base({
      lastOutcome: "win",
      lastProfit: profit2,
      lastStake: stake2,
      lastPayout: stake2 * mult,
      lastPhase: "recuperacao",
      emRecuperacao: true,
      valorRecuperar: v1.valorRecuperar,
      emRecuperacaoParcelada: true,
      prejuizoAcumuladoCiclo: v1.prejuizoAcumuladoCiclo,
      parcelasExecutadas: 1,
      consecutiveLossesRecovery: 0,
      percentualLucroRecuperacao: 100,
      installmentConfig: ic,
    }));
    expect(v2.action).toBe("exit_recovery");
    expect(v2.valorRecuperar).toBe(0);
  });

  // ─── TEST 5b: clampStake com lucro alto ────────────────────
  it("TEST 5b: massive loss + 100% profit — stake clamped to 50000", () => {
    const ic = makeIC(1, 100, 1);

    const v1 = evaluateRecovery(base({
      lastOutcome: "loss",
      lastProfit: -100000,
      lastStake: 100000,
      lastPayout: 180000,
      lastPhase: "recuperacao",
      emRecuperacao: true,
      valorRecuperar: 200000,
      emRecuperacaoParcelada: true,
      prejuizoAcumuladoCiclo: 100000,
      parcelasExecutadas: 0,
      consecutiveLossesRecovery: 1,
      percentualLucroRecuperacao: 100,
      installmentConfig: ic,
    }));
    expect(v1.nextStake).toBeLessThanOrEqual(50000);
  });
});
