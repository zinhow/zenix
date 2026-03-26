/**
 * stakeAdjuster.ts
 *
 * Pure function that takes the raw stake (from stakeManager) and adjusts it
 * to respect session constraints: meta, stop, blindado, and saldo.
 *
 * Order of adjustments (per ZENIX spec):
 *   1. Raw stake (base / soros / recovery) — already resolved upstream
 *   2. Cap for meta (don't overshoot profit target)
 *   3. Cap for stop (don't breach stop loss)
 *   4. Cap for blindado (don't breach protected floor)
 *   5. Final balance check (block if > available balance)
 *
 * No side-effects, no runtime mutation, no DB access.
 */

import { logger } from "../../infra/logger";

const CTX = "StakeAdjuster";

// ─── Types ─────────────────────────────────────────────────

export interface AdjustmentInput {
  /** Raw stake from stakeManager (base, soros, or recovery) */
  rawStake: number;

  /** Estimated net payout rate: (payout / stake) - 1. E.g. 0.80 for 80% return. */
  estimatedPayoutRate: number;

  // ─── Session state ─────────────────────────────────────
  lucroAtual: number;
  lucroMaximo: number;

  // ─── Strategy rules ────────────────────────────────────
  alvoLucro: number | null;
  limitePerda: number | null;

  // ─── Blindado ──────────────────────────────────────────
  stopBlindado: boolean;
  stopAtivarPct: number | null;
  stopProtegerPct: number | null;

  // ─── Balance ───────────────────────────────────────────
  saldoDisponivel: number | null;
}

export interface AdjustmentVerdict {
  approved: boolean;
  finalStake: number;
  adjustments: string[];
  blockReason: string | null;
  /** When true, the block is because the final stake is below MIN_STAKE.
   *  The engine should exit recovery and retry with base stake, NOT stop the session. */
  belowMinimum?: boolean;
}

// ─── Constants ─────────────────────────────────────────────

/** Minimum meaningful payout rate to avoid division issues */
const MIN_PAYOUT_RATE = 0.01;

/** Minimum viable stake after adjustments (Deriv minimum is typically 0.35) */
const MIN_STAKE = 0.35;

// ─── Core ──────────────────────────────────────────────────

export function adjustStake(input: AdjustmentInput): AdjustmentVerdict {
  const adjustments: string[] = [];
  let stake = input.rawStake;

  // Validate payout rate
  if (input.estimatedPayoutRate < MIN_PAYOUT_RATE) {
    return blocked(`Payout rate too low or invalid: ${input.estimatedPayoutRate}`);
  }

  // Validate raw stake
  if (!Number.isFinite(stake) || stake <= 0) {
    return blocked(`Invalid raw stake: ${stake}`);
  }

  adjustments.push(`Entrada bruta: ${stake.toFixed(2)}`);

  // ── Step 2: Cap for meta ─────────────────────────────────
  if (input.alvoLucro != null && input.alvoLucro > 0) {
    const lucroFaltante = input.alvoLucro - input.lucroAtual;

    if (lucroFaltante <= 0) {
      return blocked(`Meta já atingida: lucroAtual=${input.lucroAtual.toFixed(2)} >= alvoLucro=${input.alvoLucro.toFixed(2)}`);
    }

    // Max stake so that winning yields exactly lucroFaltante
    const maxStakeForMeta = lucroFaltante / input.estimatedPayoutRate;

    if (stake > maxStakeForMeta) {
      stake = Math.round(maxStakeForMeta * 100) / 100;
      adjustments.push(`Ajustada por meta: ${stake.toFixed(2)} (faltam ${lucroFaltante.toFixed(2)})`);
    }
  }

  // ── Step 3: Cap for stop ─────────────────────────────────
  if (input.limitePerda != null && input.limitePerda > 0) {
    // margin = how much more can be lost before stop triggers
    // Stop triggers when lucroAtual <= -limitePerda
    // So margin = limitePerda + lucroAtual (can be > limitePerda if lucroAtual > 0)
    const margin = input.limitePerda + input.lucroAtual;

    if (margin <= 0) {
      return blocked(`Stop já atingido: lucroAtual=${input.lucroAtual.toFixed(2)}, limitePerda=${input.limitePerda.toFixed(2)}`);
    }

    // Stake cannot exceed the margin (worst case = total loss of stake)
    if (stake > margin) {
      stake = Math.round(margin * 100) / 100;
      adjustments.push(`Ajustada por stop: ${stake.toFixed(2)} (margem restante ${margin.toFixed(2)})`);
    }
  }

  // ── Step 4: Cap for blindado ─────────────────────────────
  if (input.stopBlindado && input.alvoLucro != null) {
    const ativarPct = input.stopAtivarPct ?? 40;
    const protegerPct = input.stopProtegerPct ?? 50;

    const activationThreshold = input.alvoLucro * (ativarPct / 100);

    // Blindado is active only if lucroMaximo ever crossed the activation threshold
    if (input.lucroMaximo >= activationThreshold) {
      const protectedFloor = input.lucroMaximo * (protegerPct / 100);
      const marginBlindado = input.lucroAtual - protectedFloor;

      if (marginBlindado <= 0) {
        return blocked(`Blindado: lucroAtual=${input.lucroAtual.toFixed(2)} já no piso protegido ${protectedFloor.toFixed(2)}`);
      }

      // Stake cannot cause lucroAtual to drop below protectedFloor
      if (stake > marginBlindado) {
        stake = Math.round(marginBlindado * 100) / 100;
        adjustments.push(`Ajustada por blindado: ${stake.toFixed(2)} (piso ${protectedFloor.toFixed(2)})`);
      }
    }
  }

  // ── Step 5: Final balance check ──────────────────────────
  if (input.saldoDisponivel != null && Number.isFinite(input.saldoDisponivel)) {
    if (stake > input.saldoDisponivel) {
      return blocked(`Saldo insuficiente: entrada=${stake.toFixed(2)} > saldo=${input.saldoDisponivel.toFixed(2)}`);
    }
  }

  // ── Final validation ─────────────────────────────────────
  if (stake < MIN_STAKE) {
    return {
      approved: false,
      finalStake: 0,
      adjustments: [],
      blockReason: `Entrada final abaixo do mínimo: ${stake.toFixed(2)} < ${MIN_STAKE}`,
      belowMinimum: true,
    };
  }

  adjustments.push(`Entrada final aprovada: ${stake.toFixed(2)}`);

  return {
    approved: true,
    finalStake: stake,
    adjustments,
    blockReason: null,
  };
}

// ─── Helpers ───────────────────────────────────────────────

function blocked(reason: string): AdjustmentVerdict {
  return {
    approved: false,
    finalStake: 0,
    adjustments: [],
    blockReason: reason,
  };
}

/**
 * Estimate payout rate from last trade data.
 * Returns (payout / stake) - 1, e.g. 0.80 for 80%.
 * Falls back to a conservative 0.80 if data is unavailable.
 */
export function estimatePayoutRate(
  lastPayout: number | null,
  lastStake: number | null,
): number {
  if (lastPayout != null && lastStake != null && lastStake > 0) {
    const rate = (lastPayout / lastStake) - 1;
    if (rate >= MIN_PAYOUT_RATE) return rate;
  }
  return 0.80; // conservative default
}
