import { describe, it, expect } from "vitest";
import {
  evaluateRecovery,
  type RecoveryInput,
} from "../../worker/src/execution/strategyEngine/recoveryManager";

// ─── Helpers ───────────────────────────────────────────────

function baseInput(overrides: Partial<RecoveryInput> = {}): RecoveryInput {
  return {
    lastOutcome: "loss",
    lastProfit: -100,
    lastStake: 10,
    lastPayout: 19.5, // multiplier = 1.95
    lastPhase: "entrada",
    emRecuperacao: false,
    valorRecuperar: 0,
    parcelaAtual: 0,
    emRecuperacaoParcelada: false,
    prejuizoAcumuladoCiclo: 0,
    parcelasExecutadas: 0,
    consecutiveLossesRecovery: 0,
    recuperacaoAtiva: true,
    parcelasTotais: 3,
    valorEntrada: 10,
    perfilRisco: "conservador",
    percentualLucroRecuperacao: 0,
    installmentConfig: {
      ativarRecuperacaoParcelada: false,
      parcelamentoAposPerda: 4,
      quantidadeParcelasRecuperacao: 4,
      quantidadeMaxParcelas: 0,
      lucroAdicionalRecuperacaoPct: 0,
    },
    ...overrides,
  };
}

/** Round to 2 decimals for comparison */
const r2 = (n: number) => Math.round(n * 100) / 100;

// ─── 1. FIXA — no martingale recovery ─────────────────────

describe("FIXA profile", () => {
  it("does NOT enter recovery on entry loss", () => {
    const result = evaluateRecovery(
      baseInput({
        perfilRisco: "fixo",
        lastOutcome: "loss",
        lastProfit: -100,
        lastPhase: "entrada",
      })
    );

    expect(result.action).toBe("stay_normal");
    expect(result.emRecuperacao).toBe(false);
    expect(result.nextStake).toBe(10); // valorEntrada
  });
});

// ─── 2. CONSERVADOR — parcelled, break-even ───────────────

describe("CONSERVADOR profile", () => {
  // mult=1.95, netRate=0.95, parcelas=3
  // valorRecuperar=100, stake = 100/3 / 0.95 ≈ 35.09

  it("enters recovery with parcelamento on entry loss", () => {
    const result = evaluateRecovery(
      baseInput({
        perfilRisco: "conservador",
        parcelasTotais: 3,
        percentualLucroRecuperacao: 0,
      })
    );

    expect(result.action).toBe("enter_recovery");
    expect(result.emRecuperacao).toBe(true);
    expect(result.valorRecuperar).toBe(100); // break-even
    expect(result.parcelaAtual).toBe(1);
    expect(r2(result.nextStake)).toBeCloseTo(35.09, 1);
  });

  it("recovery win uses remaining parcels", () => {
    // parcelaAtual=1, parcelasTotais=3 → remaining=2
    // profit=20 → newValor = 100 - 20 = 80
    // stake = 80/2 / 0.95 ≈ 42.11
    const result = evaluateRecovery(
      baseInput({
        perfilRisco: "conservador",
        lastOutcome: "win",
        lastProfit: 20,
        lastPhase: "recuperacao",
        emRecuperacao: true,
        valorRecuperar: 100,
        parcelaAtual: 1,
        parcelasTotais: 3,
      })
    );

    expect(result.action).toBe("continue_recovery");
    expect(result.valorRecuperar).toBe(80);
    expect(result.parcelaAtual).toBe(2);
    expect(r2(result.nextStake)).toBeCloseTo(42.11, 1);
  });

  it("recovery loss restarts parcels to parcelasTotais", () => {
    // loss=-50 → added=50, newValor=100+50=150
    // stake = 150/3 / 0.95 ≈ 52.63
    const result = evaluateRecovery(
      baseInput({
        perfilRisco: "conservador",
        lastOutcome: "loss",
        lastProfit: -50,
        lastPhase: "recuperacao",
        emRecuperacao: true,
        valorRecuperar: 100,
        parcelaAtual: 2,
        parcelasTotais: 3,
      })
    );

    expect(result.action).toBe("continue_recovery");
    expect(result.valorRecuperar).toBe(150);
    expect(result.parcelaAtual).toBe(1);
    expect(r2(result.nextStake)).toBeCloseTo(52.63, 1);
  });
});

// ─── 3. MODERADO — 1-shot, dynamic % ─────────────────────

describe("MODERADO profile", () => {
  it("enters recovery with +15% target (1-shot)", () => {
    // loss=100, percentual=15 → factor=1.15 → valorRecuperar=115
    // 1-shot: stake = 115/1 / 0.95 ≈ 121.05
    const result = evaluateRecovery(
      baseInput({
        perfilRisco: "moderado",
        percentualLucroRecuperacao: 15,
        parcelasTotais: 3, // should be ignored
      })
    );

    expect(result.action).toBe("enter_recovery");
    expect(result.valorRecuperar).toBeCloseTo(115, 10);
    expect(r2(result.nextStake)).toBeCloseTo(121.05, 1);
  });

  it("recovery loss adds factored loss (1-shot)", () => {
    // in recovery, valorRecuperar=115, new loss=-50, factor=1.15 → added=57.5
    // newValor=115+57.5=172.5, stake=172.5/1/0.95≈181.58
    const result = evaluateRecovery(
      baseInput({
        perfilRisco: "moderado",
        percentualLucroRecuperacao: 15,
        lastOutcome: "loss",
        lastProfit: -50,
        lastPhase: "recuperacao",
        emRecuperacao: true,
        valorRecuperar: 115,
        parcelaAtual: 1,
        parcelasTotais: 3,
      })
    );

    expect(result.action).toBe("continue_recovery");
    expect(result.valorRecuperar).toBe(172.5);
    expect(r2(result.nextStake)).toBeCloseTo(181.58, 1);
  });

  it("recovery win abates real profit without factor", () => {
    // valorRecuperar=115, win profit=20 → newValor=95
    const result = evaluateRecovery(
      baseInput({
        perfilRisco: "moderado",
        percentualLucroRecuperacao: 15,
        lastOutcome: "win",
        lastProfit: 20,
        lastPhase: "recuperacao",
        emRecuperacao: true,
        valorRecuperar: 115,
        parcelaAtual: 1,
        parcelasTotais: 3,
      })
    );

    expect(result.action).toBe("continue_recovery");
    expect(result.valorRecuperar).toBe(95);
  });

  it("percentual=0 means break-even for moderado", () => {
    const result = evaluateRecovery(
      baseInput({
        perfilRisco: "moderado",
        percentualLucroRecuperacao: 0,
      })
    );

    expect(result.valorRecuperar).toBe(100); // 100 * 1.00
  });
});

// ─── 4. AGRESSIVO — 1-shot, higher dynamic % ─────────────

describe("AGRESSIVO profile", () => {
  it("enters recovery with +30% target (1-shot)", () => {
    // loss=100, percentual=30 → factor=1.30 → valorRecuperar=130
    // 1-shot: stake = 130/1 / 0.95 ≈ 136.84
    const result = evaluateRecovery(
      baseInput({
        perfilRisco: "agressivo",
        percentualLucroRecuperacao: 30,
        parcelasTotais: 3, // should be ignored
      })
    );

    expect(result.action).toBe("enter_recovery");
    expect(result.valorRecuperar).toBe(130);
    expect(r2(result.nextStake)).toBeCloseTo(136.84, 1);
  });

  it("recovery loss adds +30% factored loss (1-shot)", () => {
    // in recovery, valorRecuperar=130, loss=-50, factor=1.30 → added=65
    // newValor=195, stake=195/1/0.95≈205.26
    const result = evaluateRecovery(
      baseInput({
        perfilRisco: "agressivo",
        percentualLucroRecuperacao: 30,
        lastOutcome: "loss",
        lastProfit: -50,
        lastPhase: "recuperacao",
        emRecuperacao: true,
        valorRecuperar: 130,
        parcelaAtual: 1,
        parcelasTotais: 3,
      })
    );

    expect(result.action).toBe("continue_recovery");
    expect(result.valorRecuperar).toBe(195);
    expect(r2(result.nextStake)).toBeCloseTo(205.26, 1);
  });
});

// ─── 5. Recovery exit ─────────────────────────────────────

describe("recovery exit", () => {
  it("exits when profit clears remaining valorRecuperar", () => {
    const result = evaluateRecovery(
      baseInput({
        perfilRisco: "moderado",
        percentualLucroRecuperacao: 15,
        lastOutcome: "win",
        lastProfit: 120,
        lastPhase: "recuperacao",
        emRecuperacao: true,
        valorRecuperar: 100,
        parcelaAtual: 1,
      })
    );

    expect(result.action).toBe("exit_recovery");
    expect(result.emRecuperacao).toBe(false);
    expect(result.valorRecuperar).toBe(0);
    expect(result.nextStake).toBe(10); // back to valorEntrada
  });
});

// ─── 6. Recovery disabled ─────────────────────────────────

describe("recovery disabled", () => {
  it("stays normal when recuperacaoAtiva=false regardless of profile", () => {
    const result = evaluateRecovery(
      baseInput({
        perfilRisco: "conservador",
        recuperacaoAtiva: false,
        lastOutcome: "loss",
        lastPhase: "entrada",
      })
    );

    expect(result.action).toBe("stay_normal");
    expect(result.emRecuperacao).toBe(false);
  });
});

// ─── 7. Independence from Soros ───────────────────────────

describe("recovery independence", () => {
  it("always returns nextStake without any Soros dependency", () => {
    const result = evaluateRecovery(
      baseInput({
        perfilRisco: "conservador",
        parcelasTotais: 3,
      })
    );

    expect(result.nextStake).toBeGreaterThan(0);
    expect(result.nextStake).not.toBeNaN();
    expect(result).not.toHaveProperty("sorosLevel");
    expect(result).not.toHaveProperty("sorosStake");
  });
});

// ─── 8. Custom percentages ────────────────────────────────

describe("custom percentages", () => {
  it("moderado with 20% → valorRecuperar = 120", () => {
    const result = evaluateRecovery(
      baseInput({
        perfilRisco: "moderado",
        percentualLucroRecuperacao: 20,
      })
    );

    expect(result.valorRecuperar).toBe(120);
  });

  it("agressivo with 50% → valorRecuperar = 150", () => {
    const result = evaluateRecovery(
      baseInput({
        perfilRisco: "agressivo",
        percentualLucroRecuperacao: 50,
      })
    );

    expect(result.valorRecuperar).toBe(150);
  });

  it("conservador ignores percentualLucroRecuperacao", () => {
    const result = evaluateRecovery(
      baseInput({
        perfilRisco: "conservador",
        percentualLucroRecuperacao: 30, // should be ignored
      })
    );

    expect(result.valorRecuperar).toBe(100); // break-even
  });
});
