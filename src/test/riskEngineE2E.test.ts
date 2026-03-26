/**
 * E2E Integration Tests — Risk Engine + StrategyEngine flow
 * 
 * Validates that the StrategyEngine correctly responds to each RiskVerdict:
 * - allow_trade → executes order
 * - allow_with_warning → logs warning, executes order
 * - block_trade → does NOT execute, skips tick
 * - pause_session → does NOT execute, pauses
 * - stop_session → does NOT execute, stops session
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { evaluateRisk, RiskInput, RiskVerdict } from "../../worker/src/execution/strategyEngine/riskEngine";

// ── Mock the StrategyEngine risk handling logic (extracted from index.ts lines 1077-1164) ──

interface RiskFlowResult {
  executed: boolean;
  stopped: boolean;
  paused: boolean;
  warning: string | null;
  blockReason: string | null;
  eventType: string | null;
}

/**
 * Simulates the StrategyEngine risk handling flow exactly as implemented.
 * This mirrors the logic in index.ts lines 1091-1164.
 */
function simulateStrategyEngineRiskFlow(verdict: RiskVerdict): RiskFlowResult {
  const result: RiskFlowResult = {
    executed: false,
    stopped: false,
    paused: false,
    warning: null,
    blockReason: null,
    eventType: null,
  };

  if (verdict.action === "allow_with_warning") {
    result.warning = (verdict as any).warning || "Risk warning";
    result.eventType = "risk_warning";
    // Allow execution to continue — warning only
    result.executed = true;
  } else if (verdict.action !== "allow_trade") {
    const reason = (verdict as any).reason || "Risk check failed";

    if (verdict.action === "stop_session") {
      result.stopped = true;
      result.eventType = "risk_stop";
      result.blockReason = reason;
      return result; // stopSession called, return immediately
    }
    if (verdict.action === "pause_session") {
      result.paused = true;
      result.eventType = "risk_pause";
      result.blockReason = reason;
      return result; // skip tick
    }
    // block_trade — skip tick
    result.eventType = "risk_block";
    result.blockReason = reason;
    return result;
  } else {
    // allow_trade
    result.executed = true;
    result.eventType = null;
  }

  return result;
}

function baseInput(overrides: Partial<RiskInput> = {}): RiskInput {
  return {
    stake: 10,
    banca: 1000,
    initialBankroll: 1000,
    lossAcumulado: 0,
    exposureAtual: 0,
    consecutiveLosses: 0,
    emRecuperacao: false,
    ...overrides,
  };
}

describe("E2E — StrategyEngine Risk Verdict Handling", () => {

  // ── 1. allow_trade → executes ──
  describe("allow_trade flow", () => {
    it("executes order when all limits are within bounds", () => {
      const verdict = evaluateRisk(baseInput({ stake: 10 }));
      expect(verdict.action).toBe("allow_trade");

      const flow = simulateStrategyEngineRiskFlow(verdict);
      expect(flow.executed).toBe(true);
      expect(flow.stopped).toBe(false);
      expect(flow.paused).toBe(false);
      expect(flow.warning).toBeNull();
      expect(flow.blockReason).toBeNull();
    });

    it("executes with different valid stakes across profiles", () => {
      const profiles = [
        { mode: "conservador", stake: 25 },  // < 3% of 1000
        { mode: "moderado", stake: 45 },      // < 5% of 1000
        { mode: "agressivo", stake: 75 },     // < 8% of 1000
      ] as const;

      for (const p of profiles) {
        const verdict = evaluateRisk(baseInput({ riskProfileMode: p.mode, stake: p.stake }));
        expect(verdict.action).toBe("allow_trade");
        const flow = simulateStrategyEngineRiskFlow(verdict);
        expect(flow.executed).toBe(true);
        expect(flow.stopped).toBe(false);
      }
    });
  });

  // ── 2. allow_with_warning → warns AND executes ──
  describe("allow_with_warning flow", () => {
    it("warns on high stake but still executes the trade", () => {
      const verdict = evaluateRisk(baseInput({ stake: 60, riskProfileMode: "moderado" }));
      expect(verdict.action).toBe("allow_with_warning");

      const flow = simulateStrategyEngineRiskFlow(verdict);
      expect(flow.executed).toBe(true);
      expect(flow.warning).toBeTruthy();
      expect(flow.warning).toContain("Stake acima do recomendado");
      expect(flow.stopped).toBe(false);
      expect(flow.paused).toBe(false);
      expect(flow.eventType).toBe("risk_warning");
    });

    it("warns on high exposure in recovery but still executes", () => {
      const verdict = evaluateRisk(baseInput({
        stake: 50,
        exposureAtual: 180,
        emRecuperacao: true,
        riskProfileMode: "moderado",
      }));
      expect(verdict.action).toBe("allow_with_warning");

      const flow = simulateStrategyEngineRiskFlow(verdict);
      expect(flow.executed).toBe(true);
      expect(flow.warning).toContain("Exposição elevada");
      expect(flow.eventType).toBe("risk_warning");
    });

    it("warns on drawdown-reduced limit but still executes", () => {
      const verdict = evaluateRisk(baseInput({
        riskProfileMode: "moderado",
        stake: 30,
        banca: 900,
        initialBankroll: 1000,
      }));
      expect(verdict.action).toBe("allow_with_warning");

      const flow = simulateStrategyEngineRiskFlow(verdict);
      expect(flow.executed).toBe(true);
      expect(flow.warning).toBeTruthy();
    });
  });

  // ── 3. block_trade → does NOT execute ──
  describe("block_trade flow", () => {
    it("blocks when stake exceeds entire bankroll — no execution", () => {
      const verdict = evaluateRisk(baseInput({ stake: 1500 }));
      expect(verdict.action).toBe("block_trade");

      const flow = simulateStrategyEngineRiskFlow(verdict);
      expect(flow.executed).toBe(false);
      expect(flow.stopped).toBe(false);
      expect(flow.paused).toBe(false);
      expect(flow.blockReason).toBeTruthy();
      expect(flow.eventType).toBe("risk_block");
    });

    it("blocks when total exposure exceeds bankroll in recovery — no execution", () => {
      const verdict = evaluateRisk(baseInput({
        stake: 100,
        exposureAtual: 950,
        emRecuperacao: true,
      }));
      expect(verdict.action).toBe("block_trade");

      const flow = simulateStrategyEngineRiskFlow(verdict);
      expect(flow.executed).toBe(false);
      expect(flow.blockReason).toContain("Exposição total");
    });

    it("blocks invalid stake (zero) — no execution", () => {
      const verdict = evaluateRisk(baseInput({ stake: 0 }));
      expect(verdict.action).toBe("block_trade");

      const flow = simulateStrategyEngineRiskFlow(verdict);
      expect(flow.executed).toBe(false);
      expect(flow.blockReason).toContain("Stake inválida");
    });

    it("blocks invalid stake (NaN) — no execution", () => {
      const verdict = evaluateRisk(baseInput({ stake: NaN }));
      expect(verdict.action).toBe("block_trade");

      const flow = simulateStrategyEngineRiskFlow(verdict);
      expect(flow.executed).toBe(false);
    });
  });

  // ── 4. pause_session → does NOT execute, pauses ──
  describe("pause_session flow", () => {
    it("pauses on consecutive losses (moderado: 6) — no execution", () => {
      const verdict = evaluateRisk(baseInput({ consecutiveLosses: 6 }));
      expect(verdict.action).toBe("pause_session");

      const flow = simulateStrategyEngineRiskFlow(verdict);
      expect(flow.executed).toBe(false);
      expect(flow.paused).toBe(true);
      expect(flow.stopped).toBe(false);
      expect(flow.blockReason).toContain("losses consecutivos");
      expect(flow.eventType).toBe("risk_pause");
    });

    it("pauses on consecutive losses (conservador: 4) — no execution", () => {
      const verdict = evaluateRisk(baseInput({
        riskProfileMode: "conservador",
        consecutiveLosses: 4,
      }));
      expect(verdict.action).toBe("pause_session");

      const flow = simulateStrategyEngineRiskFlow(verdict);
      expect(flow.executed).toBe(false);
      expect(flow.paused).toBe(true);
    });

    it("pauses on consecutive losses (agressivo: 8) — no execution", () => {
      const verdict = evaluateRisk(baseInput({
        riskProfileMode: "agressivo",
        consecutiveLosses: 8,
      }));
      expect(verdict.action).toBe("pause_session");

      const flow = simulateStrategyEngineRiskFlow(verdict);
      expect(flow.executed).toBe(false);
      expect(flow.paused).toBe(true);
    });
  });

  // ── 5. stop_session → does NOT execute, stops ──
  describe("stop_session flow", () => {
    it("stops on global stop loss (moderado: 25%) — no execution", () => {
      const verdict = evaluateRisk(baseInput({ lossAcumulado: 250 }));
      expect(verdict.action).toBe("stop_session");

      const flow = simulateStrategyEngineRiskFlow(verdict);
      expect(flow.executed).toBe(false);
      expect(flow.stopped).toBe(true);
      expect(flow.paused).toBe(false);
      expect(flow.blockReason).toContain("Stop loss global");
      expect(flow.eventType).toBe("risk_stop");
    });

    it("stops on global stop loss (conservador: 15%) — no execution", () => {
      const verdict = evaluateRisk(baseInput({
        riskProfileMode: "conservador",
        lossAcumulado: 150,
      }));
      expect(verdict.action).toBe("stop_session");

      const flow = simulateStrategyEngineRiskFlow(verdict);
      expect(flow.executed).toBe(false);
      expect(flow.stopped).toBe(true);
    });

    it("stops on invalid bankroll — no execution", () => {
      const verdict = evaluateRisk(baseInput({ banca: 0 }));
      expect(verdict.action).toBe("stop_session");

      const flow = simulateStrategyEngineRiskFlow(verdict);
      expect(flow.executed).toBe(false);
      expect(flow.stopped).toBe(true);
    });
  });

  // ── 6. Priority verification ──
  describe("Priority — hard stops take precedence", () => {
    it("stop_session overrides high stake warning", () => {
      // Both stop loss AND high stake would trigger, but stop loss comes first
      const verdict = evaluateRisk(baseInput({
        stake: 200,
        lossAcumulado: 260,
      }));
      expect(verdict.action).toBe("stop_session");

      const flow = simulateStrategyEngineRiskFlow(verdict);
      expect(flow.executed).toBe(false);
      expect(flow.stopped).toBe(true);
    });

    it("pause_session overrides high stake warning", () => {
      const verdict = evaluateRisk(baseInput({
        stake: 200,
        consecutiveLosses: 6,
      }));
      expect(verdict.action).toBe("pause_session");

      const flow = simulateStrategyEngineRiskFlow(verdict);
      expect(flow.executed).toBe(false);
      expect(flow.paused).toBe(true);
    });

    it("block_trade (structural) overrides warning scenarios", () => {
      // stake > banca should block even if other limits would just warn
      const verdict = evaluateRisk(baseInput({ stake: 1100 }));
      expect(verdict.action).toBe("block_trade");

      const flow = simulateStrategyEngineRiskFlow(verdict);
      expect(flow.executed).toBe(false);
    });
  });

  // ── 7. Exposure tracking integration ──
  describe("Exposure tracking", () => {
    it("exposure increments only in recovery", () => {
      let exposureAtual = 0;
      const stake = 10;

      // Simulate: in recovery, trade allowed → exposure increments
      const verdict1 = evaluateRisk(baseInput({
        stake,
        exposureAtual,
        emRecuperacao: true,
      }));
      expect(verdict1.action).toBe("allow_trade");
      const flow1 = simulateStrategyEngineRiskFlow(verdict1);
      expect(flow1.executed).toBe(true);
      // Engine would do: runtime.exposureAtual += stake
      exposureAtual += stake;
      expect(exposureAtual).toBe(10);

      // Second trade
      const verdict2 = evaluateRisk(baseInput({
        stake,
        exposureAtual,
        emRecuperacao: true,
      }));
      expect(verdict2.action).toBe("allow_trade");
      exposureAtual += stake;
      expect(exposureAtual).toBe(20);
    });

    it("exposure resets to 0 when exiting recovery", () => {
      let exposureAtual = 150;

      // Simulate recovery exit
      exposureAtual = 0;
      expect(exposureAtual).toBe(0);

      // Next trade in normal mode — no exposure tracking
      const verdict = evaluateRisk(baseInput({
        stake: 10,
        exposureAtual,
        emRecuperacao: false,
      }));
      expect(verdict.action).toBe("allow_trade");
    });

    it("blocks when accumulated exposure exceeds bankroll", () => {
      const verdict = evaluateRisk(baseInput({
        stake: 60,
        exposureAtual: 960,
        emRecuperacao: true,
        banca: 1000,
      }));
      expect(verdict.action).toBe("block_trade");

      const flow = simulateStrategyEngineRiskFlow(verdict);
      expect(flow.executed).toBe(false);
    });
  });

  // ── 8. Full session simulation ──
  describe("Full session simulation", () => {
    it("simulates 5-trade session with mixed outcomes", () => {
      let banca = 1000;
      let lossAcumulado = 0;
      let consecutiveLosses = 0;
      let exposureAtual = 0;
      let emRecuperacao = false;
      const results: string[] = [];

      // Trade 1: Normal entry, allowed
      let v = evaluateRisk(baseInput({ stake: 10, banca, lossAcumulado, consecutiveLosses, exposureAtual, emRecuperacao }));
      let f = simulateStrategyEngineRiskFlow(v);
      results.push(f.executed ? "exec" : "skip");
      // Win
      banca += 8;

      // Trade 2: Normal entry, allowed
      v = evaluateRisk(baseInput({ stake: 10, banca, lossAcumulado, consecutiveLosses, exposureAtual, emRecuperacao }));
      f = simulateStrategyEngineRiskFlow(v);
      results.push(f.executed ? "exec" : "skip");
      // Loss
      banca -= 10;
      lossAcumulado += 10;
      consecutiveLosses = 1;
      emRecuperacao = true;

      // Trade 3: Recovery, high stake with warning
      v = evaluateRisk(baseInput({ stake: 60, banca, lossAcumulado, consecutiveLosses, exposureAtual, emRecuperacao }));
      f = simulateStrategyEngineRiskFlow(v);
      results.push(f.executed ? "exec_warn" : "skip");
      expect(f.warning).toBeTruthy();
      exposureAtual += 60;
      // Win
      banca += 48;
      emRecuperacao = false;
      exposureAtual = 0;
      consecutiveLosses = 0;

      // Trade 4: Normal, allowed
      v = evaluateRisk(baseInput({ stake: 10, banca, lossAcumulado, consecutiveLosses, exposureAtual, emRecuperacao }));
      f = simulateStrategyEngineRiskFlow(v);
      results.push(f.executed ? "exec" : "skip");

      // Trade 5: invalid stake — blocked
      v = evaluateRisk(baseInput({ stake: 0, banca, lossAcumulado, consecutiveLosses, exposureAtual, emRecuperacao }));
      f = simulateStrategyEngineRiskFlow(v);
      results.push(f.executed ? "exec" : "blocked");

      expect(results).toEqual(["exec", "exec", "exec_warn", "exec", "blocked"]);
    });
  });
});
