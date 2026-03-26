import { describe, it, expect } from "vitest";
import { evaluateRecovery, type RecoveryInput } from "../../worker/src/execution/strategyEngine/recoveryManager";

const baseInstallmentConfig = {
  ativarRecuperacaoParcelada: true,
  parcelamentoAposPerda: 2,
  quantidadeParcelasRecuperacao: 4,
  quantidadeMaxParcelas: 0,
  lucroAdicionalRecuperacaoPct: 0,
};

function makeInput(overrides: Partial<RecoveryInput>): RecoveryInput {
  return {
    lastOutcome: "win",
    lastProfit: 0,
    lastStake: 1,
    lastPayout: 1.80,
    lastPhase: "recuperacao",
    emRecuperacao: true,
    valorRecuperar: 0,
    parcelaAtual: 1,
    emRecuperacaoParcelada: true,
    prejuizoAcumuladoCiclo: 100,
    parcelasExecutadas: 0,
    consecutiveLossesRecovery: 0,
    recuperacaoAtiva: true,
    parcelasTotais: 4,
    valorEntrada: 1,
    perfilRisco: "moderado",
    percentualLucroRecuperacao: 0,
    installmentConfig: baseInstallmentConfig,
    ...overrides,
  };
}

describe("Recovery Plateau & Rounding Edge Cases", () => {
  it("exits when valorRecuperar falls below epsilon (0.01)", () => {
    const result = evaluateRecovery(
      makeInput({
        valorRecuperar: 0.005 + 0.005, // 0.01 remaining
        lastProfit: 0.005, // leaves 0.005 < epsilon
        parcelasExecutadas: 2,
      }),
    );
    expect(result.action).toBe("exit_recovery");
    expect(result.valorRecuperar).toBe(0);
    expect(result.emRecuperacao).toBe(false);
  });

  it("exits when stake would round to zero", () => {
    // Very tiny remaining with high payout → stake rounds to 0
    const result = evaluateRecovery(
      makeInput({
        valorRecuperar: 0.10,
        lastProfit: 0.08, // leaves 0.02 > epsilon but...
        lastStake: 0.01,
        lastPayout: 100, // extreme payout → stake = 0.02/99/3 ≈ 0.00
        parcelasExecutadas: 0,
        installmentConfig: {
          ...baseInstallmentConfig,
          quantidadeParcelasRecuperacao: 4,
        },
      }),
    );
    // Should exit because stake rounds to 0
    expect(result.action).toBe("exit_recovery");
    expect(result.emRecuperacao).toBe(false);
  });

  it("exits when stake falls below MIN_STAKE (0.35)", () => {
    const result = evaluateRecovery(
      makeInput({
        valorRecuperar: 1.00,
        lastProfit: 0.50, // leaves 0.50
        lastStake: 1,
        lastPayout: 1.80,
        parcelasExecutadas: 0,
        installmentConfig: {
          ...baseInstallmentConfig,
          quantidadeParcelasRecuperacao: 100, // spread across many → tiny stake
        },
      }),
    );
    // stake = (0.50/99) / 0.80 ≈ 0.006 → below MIN_STAKE → exit
    expect(result.action).toBe("exit_recovery");
    expect(result.emRecuperacao).toBe(false);
  });

  it("exits when payout is <= 1 (invalid netRate)", () => {
    const result = evaluateRecovery(
      makeInput({
        valorRecuperar: 50,
        lastProfit: 10, // leaves 40
        lastStake: 10,
        lastPayout: 10, // multiplier = 1.0 → netRate = 0
        parcelasExecutadas: 0,
      }),
    );
    expect(result.action).toBe("exit_recovery");
    expect(result.emRecuperacao).toBe(false);
  });

  it("exits when payout is <= 1 in normal recovery", () => {
    const result = evaluateRecovery(
      makeInput({
        emRecuperacaoParcelada: false,
        valorRecuperar: 50,
        lastProfit: 10,
        lastStake: 10,
        lastPayout: 10, // multiplier = 1.0
        parcelasExecutadas: 0,
        perfilRisco: "moderado",
      }),
    );
    expect(result.action).toBe("exit_recovery");
    expect(result.emRecuperacao).toBe(false);
  });

  it("exits when parcelasExecutadas overflows total parcels", () => {
    const result = evaluateRecovery(
      makeInput({
        valorRecuperar: 10,
        lastProfit: 5,
        parcelasExecutadas: 3, // after +1 = 4 = total
        installmentConfig: {
          ...baseInstallmentConfig,
          quantidadeParcelasRecuperacao: 4,
        },
      }),
    );
    expect(result.action).toBe("exit_recovery");
    expect(result.emRecuperacao).toBe(false);
  });

  it("exits cleanly when parcelasExecutadas exceeds total (corrupted state)", () => {
    const result = evaluateRecovery(
      makeInput({
        valorRecuperar: 10,
        lastProfit: 5,
        parcelasExecutadas: 10, // way past total of 4
        installmentConfig: {
          ...baseInstallmentConfig,
          quantidadeParcelasRecuperacao: 4,
        },
      }),
    );
    expect(result.action).toBe("exit_recovery");
  });

  it("normal recovery also exits on stake zero", () => {
    const result = evaluateRecovery(
      makeInput({
        emRecuperacaoParcelada: false,
        valorRecuperar: 0.10,
        lastProfit: 0.08, // leaves 0.02
        lastStake: 0.01,
        lastPayout: 100, // extreme → stake ≈ 0
        parcelasExecutadas: 0,
        perfilRisco: "moderado",
      }),
    );
    expect(result.action).toBe("exit_recovery");
  });

  it("does not affect normal operation — standard win still continues", () => {
    const result = evaluateRecovery(
      makeInput({
        valorRecuperar: 100,
        lastProfit: 25,
        lastStake: 31.25,
        lastPayout: 31.25 * 1.80,
        parcelasExecutadas: 0,
        installmentConfig: {
          ...baseInstallmentConfig,
          quantidadeParcelasRecuperacao: 4,
        },
      }),
    );
    expect(result.action).toBe("continue_installment_recovery");
    expect(result.valorRecuperar).toBe(75);
    expect(result.nextStake).toBeGreaterThan(0.35);
  });
});
