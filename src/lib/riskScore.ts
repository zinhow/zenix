/**
 * riskScore — Pure function to calculate a 0–100 risk score
 * from session runtime data. No side effects, no DB access.
 * 
 * Mirrors the Risk Engine's evaluation logic on the frontend
 * for visual feedback only.
 */

// ─── Risk Profile Configs (mirror of worker/riskProfiles.ts) ──

interface ProfileLimits {
  maxStakePercent: number;
  maxExposurePercent: number;
  stopLossPercent: number;
  maxConsecutiveLosses: number;
  drawdownReductionThreshold: number;
}

const PROFILES: Record<string, ProfileLimits> = {
  conservador: { maxStakePercent: 0.03, maxExposurePercent: 0.10, stopLossPercent: 0.15, maxConsecutiveLosses: 4, drawdownReductionThreshold: 0.05 },
  moderado:    { maxStakePercent: 0.05, maxExposurePercent: 0.20, stopLossPercent: 0.25, maxConsecutiveLosses: 6, drawdownReductionThreshold: 0.08 },
  agressivo:   { maxStakePercent: 0.08, maxExposurePercent: 0.30, stopLossPercent: 0.35, maxConsecutiveLosses: 8, drawdownReductionThreshold: 0.10 },
};

function getProfile(mode?: string | null): ProfileLimits {
  if (mode && mode in PROFILES) return PROFILES[mode];
  return PROFILES.moderado;
}

// ─── Types ─────────────────────────────────────────────────

export interface RiskScoreInput {
  saldoAtual: number;
  saldoInicial: number;
  lossAcumulado: number;
  consecutiveLosses: number;
  emRecuperacao: boolean;
  exposureAtual: number;
  perfilRisco?: string | null;
  totalTrades: number;
  totalLosses: number;
}

export type RiskLevel = "low" | "medium" | "high" | "critical";

export interface RiskFactor {
  id: string;
  label: string;
  /** Contribution to score (0-100 range, will be capped) */
  weight: number;
}

export interface RiskScoreResult {
  /** 0–100, higher = more risk */
  score: number;
  level: RiskLevel;
  label: string;
  factors: RiskFactor[];
}

// ─── Core ──────────────────────────────────────────────────

export function evaluateRiskScore(input: RiskScoreInput): RiskScoreResult {
  const {
    saldoAtual,
    saldoInicial,
    lossAcumulado,
    consecutiveLosses,
    emRecuperacao,
    exposureAtual,
    perfilRisco,
    totalTrades,
    totalLosses,
  } = input;

  const profile = getProfile(perfilRisco);
  const refBankroll = saldoInicial > 0 ? saldoInicial : saldoAtual;
  const factors: RiskFactor[] = [];
  let score = 0;

  // ── 1. Drawdown ratio (0-40 pts) ──
  const drawdown = refBankroll > 0 ? Math.max(0, (refBankroll - saldoAtual) / refBankroll) : 0;
  const drawdownScore = Math.min(40, (drawdown / profile.stopLossPercent) * 40);
  if (drawdownScore > 2) {
    factors.push({
      id: "drawdown",
      label: `Drawdown ${(drawdown * 100).toFixed(1)}%`,
      weight: Math.round(drawdownScore),
    });
  }
  score += drawdownScore;

  // ── 2. Stop loss proximity (0-25 pts) ──
  const stopLossLimit = refBankroll * profile.stopLossPercent;
  const stopLossRatio = stopLossLimit > 0 ? lossAcumulado / stopLossLimit : 0;
  const stopLossScore = Math.min(25, stopLossRatio * 25);
  if (stopLossScore > 2) {
    factors.push({
      id: "stop_loss",
      label: `Stop loss ${(stopLossRatio * 100).toFixed(0)}% consumido`,
      weight: Math.round(stopLossScore),
    });
  }
  score += stopLossScore;

  // ── 3. Consecutive losses (0-20 pts) ──
  const consLossRatio = consecutiveLosses / profile.maxConsecutiveLosses;
  const consLossScore = Math.min(20, consLossRatio * 20);
  if (consLossScore > 2) {
    factors.push({
      id: "consecutive",
      label: `${consecutiveLosses}/${profile.maxConsecutiveLosses} losses consecutivos`,
      weight: Math.round(consLossScore),
    });
  }
  score += consLossScore;

  // ── 4. Recovery exposure (0-10 pts, only if in recovery) ──
  if (emRecuperacao && saldoAtual > 0) {
    const maxExposure = saldoAtual * profile.maxExposurePercent;
    const expRatio = maxExposure > 0 ? exposureAtual / maxExposure : 0;
    const expScore = Math.min(10, expRatio * 10);
    if (expScore > 1) {
      factors.push({
        id: "exposure",
        label: `Exposição recovery ${(expRatio * 100).toFixed(0)}%`,
        weight: Math.round(expScore),
      });
    }
    score += expScore;
  }

  // ── 5. Loss rate (0-5 pts, only after 5+ trades) ──
  if (totalTrades >= 5) {
    const lossRate = totalLosses / totalTrades;
    if (lossRate > 0.5) {
      const lossRateScore = Math.min(5, (lossRate - 0.5) * 20);
      factors.push({
        id: "loss_rate",
        label: `Taxa de perda ${(lossRate * 100).toFixed(0)}%`,
        weight: Math.round(lossRateScore),
      });
      score += lossRateScore;
    }
  }

  // ── Clamp ──
  score = Math.max(0, Math.min(100, Math.round(score)));

  // ── Level classification ──
  let level: RiskLevel;
  let label: string;
  if (score <= 25) {
    level = "low";
    label = "Risco Baixo";
  } else if (score <= 50) {
    level = "medium";
    label = "Atenção";
  } else if (score <= 75) {
    level = "high";
    label = "Risco Elevado";
  } else {
    level = "critical";
    label = "Crítico";
  }

  return { score, level, label, factors };
}
