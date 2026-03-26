import { describe, it, expect } from "vitest";
import { evaluateRisk, RiskInput } from "../../worker/src/execution/strategyEngine/riskEngine";
import { RISK_PROFILES } from "../../worker/src/execution/strategyEngine/riskProfiles";

function baseInput(overrides: Partial<RiskInput> = {}): RiskInput {
  return {
    stake: 1,
    banca: 1000,
    initialBankroll: 1000,
    lossAcumulado: 0,
    exposureAtual: 0,
    consecutiveLosses: 0,
    emRecuperacao: false,
    ...overrides,
  };
}

describe("RiskEngine — evaluateRisk", () => {
  // ── 1. SANITY CHECK (still blocks) ──
  describe("Sanity check", () => {
    it("blocks stake = 0", () => {
      expect(evaluateRisk(baseInput({ stake: 0 })).action).toBe("block_trade");
    });
    it("blocks stake < 0", () => {
      expect(evaluateRisk(baseInput({ stake: -5 })).action).toBe("block_trade");
    });
    it("blocks NaN stake", () => {
      expect(evaluateRisk(baseInput({ stake: NaN })).action).toBe("block_trade");
    });
    it("blocks Infinity stake", () => {
      expect(evaluateRisk(baseInput({ stake: Infinity })).action).toBe("block_trade");
    });
    it("stops on invalid bankroll", () => {
      expect(evaluateRisk(baseInput({ banca: 0 })).action).toBe("stop_session");
    });
    it("stops on negative bankroll", () => {
      expect(evaluateRisk(baseInput({ banca: -100 })).action).toBe("stop_session");
    });
  });

  // ── 2. HARD STOPS ──
  describe("Hard stops", () => {
    it("stops when loss >= 25% of initial bankroll (moderado default)", () => {
      const v = evaluateRisk(baseInput({ lossAcumulado: 250 }));
      expect(v.action).toBe("stop_session");
    });
    it("pauses at 6 consecutive losses (moderado default)", () => {
      const v = evaluateRisk(baseInput({ consecutiveLosses: 6 }));
      expect(v.action).toBe("pause_session");
    });
    it("stops at 15% loss (conservador)", () => {
      const v = evaluateRisk(baseInput({ riskProfileMode: "conservador", lossAcumulado: 150 }));
      expect(v.action).toBe("stop_session");
    });
    it("pauses at 4 consecutive losses (conservador)", () => {
      const v = evaluateRisk(baseInput({ riskProfileMode: "conservador", consecutiveLosses: 4 }));
      expect(v.action).toBe("pause_session");
    });
    it("stops at 35% loss (agressivo)", () => {
      const v = evaluateRisk(baseInput({ riskProfileMode: "agressivo", lossAcumulado: 350 }));
      expect(v.action).toBe("stop_session");
    });
    it("pauses at 8 consecutive losses (agressivo)", () => {
      const v = evaluateRisk(baseInput({ riskProfileMode: "agressivo", consecutiveLosses: 8 }));
      expect(v.action).toBe("pause_session");
    });
  });

  // ── 3. STRUCTURAL BLOCKS (stake > banca, exposure > banca) ──
  describe("Structural blocks", () => {
    it("blocks stake exceeding entire bankroll", () => {
      const v = evaluateRisk(baseInput({ stake: 1001 }));
      expect(v.action).toBe("block_trade");
    });
    it("blocks total exposure exceeding entire bankroll", () => {
      const v = evaluateRisk(baseInput({ stake: 100, exposureAtual: 950, emRecuperacao: true }));
      expect(v.action).toBe("block_trade");
    });
    it("does NOT block exposure > banca when not in recovery", () => {
      const v = evaluateRisk(baseInput({ stake: 50, exposureAtual: 980, emRecuperacao: false }));
      // exposure check only applies in recovery
      expect(v.action).not.toBe("block_trade");
    });
  });

  // ── 4. WARNINGS (stake/exposure above recommended — NOT blocked) ──
  describe("Warnings (allow_with_warning)", () => {
    it("warns when stake above recommended (moderado 5%)", () => {
      const v = evaluateRisk(baseInput({ stake: 51 }));
      expect(v.action).toBe("allow_with_warning");
      expect((v as any).warning).toContain("Stake acima do recomendado");
    });
    it("warns when stake above recommended (conservador 3%)", () => {
      const v = evaluateRisk(baseInput({ riskProfileMode: "conservador", stake: 31 }));
      expect(v.action).toBe("allow_with_warning");
    });
    it("warns when stake above recommended (agressivo 8%)", () => {
      const v = evaluateRisk(baseInput({ riskProfileMode: "agressivo", stake: 81 }));
      expect(v.action).toBe("allow_with_warning");
    });
    it("warns when exposure above recommended (moderado 20%)", () => {
      const v = evaluateRisk(baseInput({
        riskProfileMode: "moderado",
        stake: 50, exposureAtual: 160, emRecuperacao: true,
      }));
      expect(v.action).toBe("allow_with_warning");
      expect((v as any).warning).toContain("Exposição elevada");
    });
    it("warns when exposure above recommended (conservador 10%)", () => {
      const v = evaluateRisk(baseInput({
        riskProfileMode: "conservador",
        stake: 20, exposureAtual: 85, emRecuperacao: true,
      }));
      expect(v.action).toBe("allow_with_warning");
    });
    it("warns when exposure above recommended (agressivo 30%)", () => {
      const v = evaluateRisk(baseInput({
        riskProfileMode: "agressivo",
        stake: 50, exposureAtual: 260, emRecuperacao: true,
      }));
      expect(v.action).toBe("allow_with_warning");
    });
  });

  // ── 5. ALLOW TRADE ──
  describe("Allow trade", () => {
    it("allows valid trade within all limits", () => {
      expect(evaluateRisk(baseInput({ stake: 10 })).action).toBe("allow_trade");
    });
    it("allows stake at 5% (moderado)", () => {
      expect(evaluateRisk(baseInput({ riskProfileMode: "moderado", stake: 50 })).action).toBe("allow_trade");
    });
    it("allows stake at 3% (conservador)", () => {
      expect(evaluateRisk(baseInput({ riskProfileMode: "conservador", stake: 30 })).action).toBe("allow_trade");
    });
    it("allows stake at 8% (agressivo)", () => {
      expect(evaluateRisk(baseInput({ riskProfileMode: "agressivo", stake: 80 })).action).toBe("allow_trade");
    });
    it("allows when loss below moderado threshold", () => {
      expect(evaluateRisk(baseInput({ lossAcumulado: 249 })).action).toBe("allow_trade");
    });
  });

  // ── D. DRAWDOWN DINÂMICO ──
  describe("Drawdown dinâmico", () => {
    it("warns (not blocks) when drawdown reduces effective limit (moderado)", () => {
      // 10% drawdown > 8% threshold → reduced
      // effectiveMaxStake = 0.05 * 0.65 = 0.0325
      // maxStake = 900 * 0.0325 = 29.25
      const v = evaluateRisk(baseInput({
        riskProfileMode: "moderado",
        stake: 30,
        banca: 900,
        initialBankroll: 1000,
      }));
      expect(v.action).toBe("allow_with_warning");
    });

    it("allows smaller stake in drawdown (moderado)", () => {
      const v = evaluateRisk(baseInput({
        riskProfileMode: "moderado",
        stake: 29,
        banca: 900,
        initialBankroll: 1000,
      }));
      expect(v.action).toBe("allow_trade");
    });

    it("warns on exposure in drawdown (conservador)", () => {
      // 6% drawdown > 5% threshold
      // effectiveMaxExposure = 0.10 * 0.50 = 0.05
      // maxExposure = 940 * 0.05 = 47
      const v = evaluateRisk(baseInput({
        riskProfileMode: "conservador",
        stake: 10,
        banca: 940,
        initialBankroll: 1000,
        exposureAtual: 40,
        emRecuperacao: true,
      }));
      // totalExposure = 50 > 47 → warn
      expect(v.action).toBe("allow_with_warning");
    });

    it("stop loss is NOT affected by drawdown", () => {
      const v = evaluateRisk(baseInput({
        riskProfileMode: "moderado",
        stake: 1,
        banca: 850,
        initialBankroll: 1000,
        lossAcumulado: 249,
      }));
      expect(v.action).toBe("allow_trade");
    });

    it("maxConsecutiveLosses is NOT affected by drawdown", () => {
      const v = evaluateRisk(baseInput({
        riskProfileMode: "moderado",
        stake: 1,
        banca: 800,
        initialBankroll: 1000,
        consecutiveLosses: 5,
      }));
      expect(v.action).toBe("allow_trade");
    });
  });

  // ── E. FALLBACK ──
  describe("Fallback", () => {
    it("uses moderado for invalid profile", () => {
      const v = evaluateRisk(baseInput({ riskProfileMode: "invalid_profile" as any, stake: 51 }));
      expect(v.action).toBe("allow_with_warning");
    });
    it("uses moderado when profile is null", () => {
      const v = evaluateRisk(baseInput({ riskProfileMode: null, stake: 51 }));
      expect(v.action).toBe("allow_with_warning");
    });
    it("uses moderado when profile is undefined", () => {
      const v = evaluateRisk(baseInput({ riskProfileMode: undefined, stake: 51 }));
      expect(v.action).toBe("allow_with_warning");
    });
  });

  // ── F. REGRESSION ──
  describe("Regression", () => {
    it("allows valid trade", () => {
      expect(evaluateRisk(baseInput({ stake: 10 })).action).toBe("allow_trade");
    });

    it("pause_session works", () => {
      const v = evaluateRisk(baseInput({ consecutiveLosses: 6 }));
      expect(v.action).toBe("pause_session");
      expect((v as any).reason).toBeDefined();
    });

    it("stop_session works", () => {
      const v = evaluateRisk(baseInput({ lossAcumulado: 250 }));
      expect(v.action).toBe("stop_session");
      expect((v as any).reason).toBeDefined();
    });

    it("uses initialBankroll for stop loss, not dynamic banca", () => {
      const v = evaluateRisk(baseInput({
        lossAcumulado: 200,
        banca: 600,
        initialBankroll: 1000,
      }));
      expect(v.action).toBe("allow_trade");
    });

    it("per-trade limit warns (not blocks) on dynamic banca", () => {
      const v = evaluateRisk(baseInput({
        stake: 30,
        banca: 500,
        initialBankroll: 1000,
      }));
      // 30 > 5% of 500 = 25 → warning (not block)
      expect(v.action).toBe("allow_with_warning");
    });

    it("exposure check only in recovery", () => {
      const v = evaluateRisk(baseInput({
        stake: 50,
        exposureAtual: 500,
        emRecuperacao: false,
      }));
      expect(v.action).not.toBe("block_trade");
    });
  });

  // ── PRIORITY ORDER ──
  describe("Priority order", () => {
    it("stop loss > consecutive losses", () => {
      const v = evaluateRisk(baseInput({ lossAcumulado: 250, consecutiveLosses: 10 }));
      expect(v.action).toBe("stop_session");
    });
    it("consecutive losses > stake warning", () => {
      const v = evaluateRisk(baseInput({ stake: 200, consecutiveLosses: 6 }));
      expect(v.action).toBe("pause_session");
    });
  });

  // ── EXPLICIT OVERRIDES ──
  describe("Explicit overrides take precedence over profile", () => {
    it("uses explicit maxStakePercent over profile value (warns)", () => {
      const v = evaluateRisk(baseInput({
        riskProfileMode: "agressivo",
        stake: 25,
        maxStakePercent: 0.02,
      }));
      // 25 > 2% of 1000 = 20 → warn (not block)
      expect(v.action).toBe("allow_with_warning");
    });

    it("uses explicit stopLossPercent over profile value", () => {
      const v = evaluateRisk(baseInput({
        riskProfileMode: "agressivo",
        lossAcumulado: 100,
        stopLossPercent: 0.10,
      }));
      expect(v.action).toBe("stop_session");
    });
  });
});
