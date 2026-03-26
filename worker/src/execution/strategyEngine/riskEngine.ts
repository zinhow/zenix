/**
 * riskEngine — Pure risk validation layer between Recovery/Stake and Executor.
 * No side-effects, no runtime mutation, no DB access.
 * 
 * Supports dynamic risk profiles with drawdown-based reduction.
 */

import { logger } from "../../infra/logger";
import { resolveRiskProfile, RiskProfileMode } from "./riskProfiles";

const CTX = "RiskEngine";

// ─── Types ─────────────────────────────────────────────────

export interface RiskInput {
  /** Stake calculated by recovery/stake manager */
  stake: number;
  /** Current bankroll (dynamic account balance) */
  banca: number;
  /** Initial bankroll at session start (fixed reference for stop loss) */
  initialBankroll: number;
  /** Accumulated loss in current session */
  lossAcumulado: number;
  /** Current exposure in recovery (sum of stakes placed in recovery cycle) */
  exposureAtual: number;
  /** Consecutive losses count */
  consecutiveLosses: number;
  /** Whether currently in recovery mode */
  emRecuperacao: boolean;

  // ── Dynamic risk profile ──
  /** Risk profile mode. Default: "moderado" */
  riskProfileMode?: RiskProfileMode | string | null;

  // ── Legacy overrides (still supported for backwards compat) ──
  maxStakePercent?: number;
  maxExposurePercent?: number;
  stopLossPercent?: number;
  maxConsecutiveLosses?: number;
}

export type RiskVerdict =
  | { action: "allow_trade" }
  | { action: "allow_with_warning"; warning: string }
  | { action: "block_trade"; reason: string }
  | { action: "stop_session"; reason: string }
  | { action: "pause_session"; reason: string };

// ─── Core ──────────────────────────────────────────────────

/**
 * Evaluate risk constraints for a proposed trade.
 * 
 * Priority order:
 * 1. Sanity check (stake validity)
 * 2. Stop loss global (based on INITIAL bankroll — fixed reference)
 * 3. Consecutive losses limiter
 * 4. Per-trade stake limit (with drawdown reduction)
 * 5. Recovery exposure limit (with drawdown reduction)
 */
export function evaluateRisk(input: RiskInput): RiskVerdict {
  const {
    stake,
    banca,
    initialBankroll,
    lossAcumulado,
    exposureAtual,
    consecutiveLosses,
    emRecuperacao,
  } = input;

  // ── Resolve profile ──
  const profile = resolveRiskProfile(input.riskProfileMode);

  // Use explicit overrides if provided, otherwise use profile values
  const profileMaxStake = input.maxStakePercent ?? profile.maxStakePercent;
  const profileMaxExposure = input.maxExposurePercent ?? profile.maxExposurePercent;
  const stopLossPercent = input.stopLossPercent ?? profile.stopLossPercent;
  const maxConsecutiveLosses = input.maxConsecutiveLosses ?? profile.maxConsecutiveLosses;

  // ── Drawdown calculation ──
  const refBankroll = initialBankroll > 0 ? initialBankroll : banca;
  const drawdown = refBankroll > 0
    ? Math.max(0, (refBankroll - banca) / refBankroll)
    : 0;

  // ── Apply drawdown reduction ──
  const inDrawdown = drawdown >= profile.drawdownReductionThreshold;
  const effectiveMaxStakePercent = inDrawdown
    ? profileMaxStake * profile.drawdownReductionFactor
    : profileMaxStake;
  const effectiveMaxExposurePercent = inDrawdown
    ? profileMaxExposure * profile.drawdownReductionFactor
    : profileMaxExposure;

  // ── Log profile resolution (only when drawdown reduction is active) ──
  if (inDrawdown) {
    logger.info(CTX, "RISK_PROFILE_EVENT", {
      riskProfileMode: input.riskProfileMode ?? "moderado",
      drawdown: +drawdown.toFixed(4),
      drawdownThreshold: profile.drawdownReductionThreshold,
      reductionFactor: profile.drawdownReductionFactor,
      effectiveMaxStakePercent: +effectiveMaxStakePercent.toFixed(4),
      effectiveMaxExposurePercent: +effectiveMaxExposurePercent.toFixed(4),
      stopLossPercent,
      maxConsecutiveLosses,
      banca,
      initialBankroll: refBankroll,
      timestamp: Date.now(),
    });
  }

  // ── 1. SANITY CHECK ──
  if (stake <= 0 || !Number.isFinite(stake)) {
    logger.warn(CTX, "RISK_EVENT", {
      action: "block_trade",
      reason: `Stake inválida: ${stake}`,
      stake, banca, exposureAtual, lossAcumulado, consecutiveLosses,
      timestamp: Date.now(),
    });
    return {
      action: "block_trade",
      reason: `Stake inválida: ${stake}`,
    };
  }

  if (banca <= 0 || !Number.isFinite(banca)) {
    logger.warn(CTX, "RISK_EVENT", {
      action: "stop_session",
      reason: `Banca inválida: ${banca}`,
      stake, banca, exposureAtual, lossAcumulado, consecutiveLosses,
      timestamp: Date.now(),
    });
    return {
      action: "stop_session",
      reason: `Banca inválida: ${banca}`,
    };
  }

  // ── 2. STOP LOSS GLOBAL (based on INITIAL bankroll — NEVER drawdown-adjusted) ──
  const stopLossLimit = refBankroll * stopLossPercent;
  if (lossAcumulado >= stopLossLimit) {
    logger.warn(CTX, "RISK_EVENT", {
      action: "stop_session",
      reason: "Stop loss global atingido",
      stake, banca, initialBankroll: refBankroll,
      exposureAtual, lossAcumulado, stopLossLimit, stopLossPercent,
      consecutiveLosses, timestamp: Date.now(),
    });
    return {
      action: "stop_session",
      reason: `Stop loss global atingido: perda ${lossAcumulado.toFixed(2)} >= limite ${stopLossLimit.toFixed(2)} (${(stopLossPercent * 100).toFixed(0)}% da banca inicial ${refBankroll.toFixed(2)})`,
    };
  }

  // ── 3. LIMITADOR DE SEQUÊNCIA (NEVER drawdown-adjusted) ──
  if (consecutiveLosses >= maxConsecutiveLosses) {
    logger.warn(CTX, "RISK_EVENT", {
      action: "pause_session",
      reason: "Limite de perdas consecutivas",
      stake, banca, exposureAtual, lossAcumulado,
      consecutiveLosses, maxConsecutiveLosses,
      timestamp: Date.now(),
    });
    return {
      action: "pause_session",
      reason: `Sequência de ${consecutiveLosses} losses consecutivos >= limite ${maxConsecutiveLosses}`,
    };
  }

  // ── 4. HARD BLOCK — stake exceeds entire bankroll (structural protection) ──
  if (stake > banca) {
    logger.warn(CTX, "RISK_EVENT", {
      action: "block_trade",
      reason: "Stake excede banca total",
      stake, banca, timestamp: Date.now(),
    });
    return {
      action: "block_trade",
      reason: `Stake ${stake.toFixed(2)} excede banca total ${banca.toFixed(2)}`,
    };
  }

  // ── 5. HARD BLOCK — total exposure exceeds entire bankroll (structural) ──
  if (emRecuperacao) {
    const totalExposure = exposureAtual + stake;
    if (totalExposure > banca) {
      logger.warn(CTX, "RISK_EVENT", {
        action: "block_trade",
        reason: "Exposição total excede banca",
        stake, banca, exposureAtual, totalExposure, timestamp: Date.now(),
      });
      return {
        action: "block_trade",
        reason: `Exposição total ${totalExposure.toFixed(2)} excede banca ${banca.toFixed(2)}`,
      };
    }
  }

  // ── 6. WARNING — stake above recommended limit (drawdown-adjusted) ──
  const maxStake = banca * effectiveMaxStakePercent;
  if (stake > maxStake) {
    logger.warn(CTX, "RISK_WARNING", {
      warning: "Stake acima do recomendado",
      stake, banca, maxStake,
      maxStakePercent: effectiveMaxStakePercent,
      drawdown: +drawdown.toFixed(4),
      exposureAtual, lossAcumulado, consecutiveLosses,
      timestamp: Date.now(),
    });
    return {
      action: "allow_with_warning",
      warning: `Stake acima do recomendado (${stake.toFixed(2)} > ${maxStake.toFixed(2)})`,
    };
  }

  // ── 7. WARNING — recovery exposure above recommended limit (drawdown-adjusted) ──
  if (emRecuperacao) {
    const maxExposure = banca * effectiveMaxExposurePercent;
    const totalExposure = exposureAtual + stake;
    if (totalExposure > maxExposure) {
      logger.warn(CTX, "RISK_WARNING", {
        warning: "Exposição elevada em recovery",
        stake, banca, exposureAtual, totalExposure, maxExposure,
        maxExposurePercent: effectiveMaxExposurePercent,
        drawdown: +drawdown.toFixed(4),
        lossAcumulado, consecutiveLosses,
        timestamp: Date.now(),
      });
      return {
        action: "allow_with_warning",
        warning: `Exposição elevada (${totalExposure.toFixed(2)} > ${maxExposure.toFixed(2)})`,
      };
    }
  }

  // ── ALL CHECKS PASSED ──
  return { action: "allow_trade" };
}
