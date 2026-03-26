/**
 * riskProfiles — Centralized risk profile definitions.
 * Each profile controls per-trade limits, exposure caps, stop loss,
 * consecutive loss tolerance, and drawdown-based reduction.
 */

// ─── Types ─────────────────────────────────────────────────

export type RiskProfileMode = "fixo" | "conservador" | "moderado" | "agressivo";

export interface RiskProfileConfig {
  /** Max stake as fraction of bankroll (0-1) */
  maxStakePercent: number;
  /** Max recovery exposure as fraction of bankroll (0-1) */
  maxExposurePercent: number;
  /** Stop loss as fraction of initial bankroll (0-1) */
  stopLossPercent: number;
  /** Max consecutive losses before pause */
  maxConsecutiveLosses: number;
  /** Drawdown threshold (fraction) at which reduction kicks in */
  drawdownReductionThreshold: number;
  /** Factor applied to stake/exposure limits when drawdown exceeds threshold (0-1) */
  drawdownReductionFactor: number;
}

// ─── Official Profiles ─────────────────────────────────────

export const RISK_PROFILES: Record<RiskProfileMode, RiskProfileConfig> = {
  fixo: {
    /** Fixo: no recovery, generous per-trade limits, basic structural protections only */
    maxStakePercent: 0.10,
    maxExposurePercent: 1.00,  // no exposure limit (no recovery expected)
    stopLossPercent: 0.50,     // generous stop loss (50% of bankroll)
    maxConsecutiveLosses: 50,  // effectively unlimited — protections come from stop loss
    drawdownReductionThreshold: 1.00,  // never triggers drawdown reduction
    drawdownReductionFactor: 1.00,
  },
  conservador: {
    maxStakePercent: 0.03,
    maxExposurePercent: 0.10,
    stopLossPercent: 0.15,
    maxConsecutiveLosses: 4,
    drawdownReductionThreshold: 0.05,
    drawdownReductionFactor: 0.50,
  },
  moderado: {
    maxStakePercent: 0.05,
    maxExposurePercent: 0.20,
    stopLossPercent: 0.25,
    maxConsecutiveLosses: 6,
    drawdownReductionThreshold: 0.08,
    drawdownReductionFactor: 0.65,
  },
  agressivo: {
    maxStakePercent: 0.08,
    maxExposurePercent: 0.30,
    stopLossPercent: 0.35,
    maxConsecutiveLosses: 8,
    drawdownReductionThreshold: 0.10,
    drawdownReductionFactor: 0.80,
  },
};

// ─── Resolver ──────────────────────────────────────────────

/**
 * Resolve the active risk profile config.
 * Falls back to "moderado" for invalid/missing values.
 */
export function resolveRiskProfile(mode?: string | null): RiskProfileConfig {
  if (mode === "fixo" || mode === "conservador" || mode === "moderado" || mode === "agressivo") {
    return RISK_PROFILES[mode];
  }
  return RISK_PROFILES.moderado;
}
