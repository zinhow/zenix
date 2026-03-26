/**
 * recoveryManager.ts
 *
 * Pure evaluation module: receives post-trade session state + strategy rules,
 * returns a RecoveryVerdict without any side-effects.
 *
 * Profile rules:
 *   FIXA        → no martingale recovery (stay_normal on loss)
 *   CONSERVADOR → parcelled recovery, break-even (0% extra)
 *   MODERADO    → 1-shot recovery until parcelamento trigger, then installment
 *   AGRESSIVO   → 1-shot recovery until parcelamento trigger, then installment
 *
 * Installment Recovery (Recuperação Parcelada):
 *   After `parcelamentoAposPerda` consecutive losses, instead of 1-shot
 *   recovery, the system splits the recovery into smaller installments:
 *     - Each installment covers 1/quantidadeParcelasRecuperacao of total
 *     - Total to recover = accumulated loss + extra profit target
 *     - New losses during installment recovery recalculate everything
 *     - Win that doesn't fully cover → continue with remaining
 *     - Win that fully covers → exit recovery, reset to normal
 *
 * Stake formula:
 *   valorRecuperar = rawLoss × (1 + percentualLucro)
 *   parcelasEfetivas = conservador ? parcelasTotais : (parcelada ? quantidadeParcelasRecuperacao : 1)
 *   nextStake = (valorRecuperar / parcelasEfetivas) / (payoutMultiplier - 1)
 *
 * MARTINGALE LIMIT POLICY:
 *   There is NO hardcoded martingale level limit. Recovery continues indefinitely
 *   until either:
 *     1. valorRecuperar is fully recovered (exit_recovery)
 *     2. Stop Loss is triggered (financial limit from strategy config)
 *     3. Stop Blindado is triggered (protection rule)
 *     4. Balance becomes insufficient (balance_insufficient)
 *   The only limits are FINANCIAL and STRATEGIC, not technical.
 */

// ─── Constants ─────────────────────────────────────────────

/** Conservative fallback when payout data is unavailable */
const DEFAULT_PAYOUT_MULTIPLIER = 1.80;

/** Minimum payout multiplier to prevent division by zero or negative stakes */
const MIN_PAYOUT_MULTIPLIER = 1.01;

/** Absolute maximum stake cap when no user-defined limit exists (safety net) */
const ABSOLUTE_MAX_STAKE = 50_000;

/** Minimum recovery residual — below this, consider recovery complete */
const RECOVERY_EPSILON = 0.01;

/** Minimum stake floor to avoid zero-stake infinite loops */
const MIN_STAKE = 0.35;

// ─── Types ─────────────────────────────────────────────────

export interface InstallmentConfig {
  /** Whether installment recovery is enabled for this profile */
  ativarRecuperacaoParcelada: boolean;
  /** Number of consecutive losses before activating installment mode */
  parcelamentoAposPerda: number;
  /** Direct number of installment parcels (e.g. 4 = divide recovery into 4 parts) */
  quantidadeParcelasRecuperacao: number;
  /** Maximum number of installments allowed (0 = unlimited) */
  quantidadeMaxParcelas: number;
  /** Extra profit percentage target during recovery (e.g. 10 = +10%) */
  lucroAdicionalRecuperacaoPct: number;
}

export interface RecoveryInput {
  // ─── Last trade result ───────────────────────────────────
  lastOutcome: "win" | "loss";
  lastProfit: number;
  lastStake: number;
  lastPayout: number | null;
  lastPhase: "entrada" | "recuperacao";

  // ─── Current recovery state ──────────────────────────────
  emRecuperacao: boolean;
  valorRecuperar: number;
  parcelaAtual: number;

  // ─── Installment recovery state ──────────────────────────
  emRecuperacaoParcelada: boolean;
  prejuizoAcumuladoCiclo: number;
  parcelasExecutadas: number;

  // ─── Consecutive losses in current recovery cycle ────────
  consecutiveLossesRecovery: number;

  // ─── Strategy configuration ──────────────────────────────
  recuperacaoAtiva: boolean;
  parcelasTotais: number;
  valorEntrada: number;

  // ─── Risk profile ────────────────────────────────────────
  /** "fixo" | "conservador" | "moderado" | "agressivo" */
  perfilRisco: string;

  /**
   * Dynamic profit percentage for recovery target.
   * Only used by MODERADO and AGRESSIVO.
   * 0 = break-even, 15 = +15%, 30 = +30%, etc.
   */
  percentualLucroRecuperacao: number;

  // ─── Installment config (from profile) ───────────────────
  installmentConfig: InstallmentConfig;

}

export type RecoveryAction =
  | "stay_normal"
  | "enter_recovery"
  | "continue_recovery"
  | "enter_installment_recovery"
  | "continue_installment_recovery"
  | "exit_recovery";

export interface RecoveryVerdict {
  action: RecoveryAction;
  emRecuperacao: boolean;
  valorRecuperar: number;
  parcelaAtual: number;
  nextStake: number;
  reason: string;

  // ─── Installment state output ────────────────────────────
  emRecuperacaoParcelada: boolean;
  prejuizoAcumuladoCiclo: number;
  parcelasExecutadas: number;
  consecutiveLossesRecovery: number;
}

// ─── Helpers ───────────────────────────────────────────────

/**
 * Returns the recovery factor (1 + percentage) based on profile.
 * FIXA / CONSERVADOR → 1.00 (break-even)
 * MODERADO / AGRESSIVO → 1 + (percentualLucroRecuperacao / 100)
 */
function getRecoveryFactor(perfilRisco: string, percentualLucro: number): number {
  switch (perfilRisco) {
    case "moderado":
    case "agressivo":
      return 1 + Math.max(0, percentualLucro) / 100;
    default:
      return 1.00; // fixo, conservador
  }
}

/**
 * Returns the effective number of parcels for the recovery stake calculation.
 * CONSERVADOR → uses parcelasTotais (parcelled martingale)
 * MODERADO / AGRESSIVO in installment mode → quantidadeParcelasRecuperacao (direct count)
 * MODERADO / AGRESSIVO normal → 1 (1-shot)
 * FIXA → N/A (doesn't enter recovery)
 */
function getEffectiveParcels(
  perfilRisco: string,
  parcelasTotais: number,
  inInstallment: boolean,
  installmentConfig: InstallmentConfig,
): number {
  if (perfilRisco === "conservador") {
    return Math.max(parcelasTotais, 1);
  }

  if (inInstallment && installmentConfig.ativarRecuperacaoParcelada) {
    const parcels = Math.max(installmentConfig.quantidadeParcelasRecuperacao, 1);
    if (installmentConfig.quantidadeMaxParcelas > 0) {
      return Math.min(parcels, installmentConfig.quantidadeMaxParcelas);
    }
    return parcels;
  }

  // moderado, agressivo → 1-shot
  return 1;
}

/**
 * Derive the payout multiplier from last trade data.
 * Falls back to DEFAULT_PAYOUT_MULTIPLIER if data is missing or invalid.
 */
function derivePayoutMultiplier(lastPayout: number | null, lastStake: number): number {
  if (lastPayout == null || lastStake <= 0) return DEFAULT_PAYOUT_MULTIPLIER;

  const multiplier = lastPayout / lastStake;

  // Guard against invalid multipliers (<=1 means no profit possible)
  if (multiplier <= MIN_PAYOUT_MULTIPLIER) return DEFAULT_PAYOUT_MULTIPLIER;

  return multiplier;
}

/**
 * Calculate the stake needed for the next recovery parcel.
 */
function calculateRecoveryStake(
  valorRecuperar: number,
  parcelasEfetivas: number,
  payoutMultiplier: number,
): number {
  if (valorRecuperar <= 0) return 0;
  if (parcelasEfetivas <= 0) return 0;

  const lucroPorParcela = valorRecuperar / parcelasEfetivas;
  const netRate = payoutMultiplier - 1;

  // Safety: netRate should always be > 0 due to MIN_PAYOUT_MULTIPLIER guard
  if (netRate <= 0) return valorRecuperar;

  return Math.round(lucroPorParcela / netRate * 100) / 100; // round to 2 decimals
}

/**
 * Calculate installment recovery stake.
 * Formula: stake = (parcela_valor) / (payoutMultiplier - 1)
 * Where parcela_valor = total_to_recover / quantidadeParcelas
 */
function calculateInstallmentStake(
  prejuizoAcumulado: number,
  lucroAdicionalPct: number,
  quantidadeParcelas: number,
  payoutMultiplier: number,
): number {
  const totalToRecover = prejuizoAcumulado * (1 + Math.max(0, lucroAdicionalPct) / 100);
  const parcels = Math.max(quantidadeParcelas, 1);
  const parcelaValor = totalToRecover / parcels;
  const netRate = payoutMultiplier - 1;

  if (netRate <= 0) return parcelaValor;

  return Math.round(parcelaValor / netRate * 100) / 100;
}

/**
 * Clamp stake to absolute safety cap.
 * Returns the clamped value, rounded to 2 decimals.
 */
function clampStake(stake: number): number {
  return Math.round(Math.min(stake, ABSOLUTE_MAX_STAKE) * 100) / 100;
}

const DEFAULT_INSTALLMENT: InstallmentConfig = {
  ativarRecuperacaoParcelada: false,
  parcelamentoAposPerda: 4,
  quantidadeParcelasRecuperacao: 4,
  quantidadeMaxParcelas: 0,
  lucroAdicionalRecuperacaoPct: 0,
};

function stayNormal(valorEntrada: number): RecoveryVerdict {
  return {
    action: "stay_normal",
    emRecuperacao: false,
    valorRecuperar: 0,
    parcelaAtual: 0,
    nextStake: valorEntrada,
    reason: "No recovery action needed",
    emRecuperacaoParcelada: false,
    prejuizoAcumuladoCiclo: 0,
    parcelasExecutadas: 0,
    consecutiveLossesRecovery: 0,
  };
}

// ─── Rule Evaluators ───────────────────────────────────────

/**
 * Entry phase + WIN → stay normal.
 */
function handleEntryWin(input: RecoveryInput): RecoveryVerdict {
  return stayNormal(input.valorEntrada);
}

/**
 * Entry phase + LOSS → enter recovery if enabled.
 * FIXA profile never enters martingale recovery.
 */
function handleEntryLoss(input: RecoveryInput): RecoveryVerdict {
  if (!input.recuperacaoAtiva) {
    return {
      ...stayNormal(input.valorEntrada),
      reason: "Recovery disabled — staying normal after entry loss",
    };
  }

  // FIXA: no martingale recovery
  if (input.perfilRisco === "fixo") {
    return {
      ...stayNormal(input.valorEntrada),
      reason: "Perfil FIXA — martingale recovery disabled, staying normal",
    };
  }

  const rawLoss = Math.abs(input.lastProfit);
  const ic = input.installmentConfig;
  const factor = getRecoveryFactor(input.perfilRisco, input.percentualLucroRecuperacao);
  const valorRecuperar = rawLoss * factor;
  const inInstallment = false; // first loss, never in installment yet
  const parcelasEfetivas = getEffectiveParcels(input.perfilRisco, input.parcelasTotais, inInstallment, ic);
  const payoutMultiplier = derivePayoutMultiplier(input.lastPayout, input.lastStake);
  const nextStake = calculateRecoveryStake(valorRecuperar, parcelasEfetivas, payoutMultiplier);

  return {
    action: "enter_recovery",
    emRecuperacao: true,
    valorRecuperar,
    parcelaAtual: 1,
    nextStake: clampStake(nextStake),
    reason: `Entry loss of ${input.lastProfit.toFixed(2)} — entering recovery (perfil=${input.perfilRisco}, factor=${factor.toFixed(2)}). valorRecuperar=${valorRecuperar.toFixed(2)}, parcelas=${parcelasEfetivas}, nextStake=${nextStake.toFixed(2)} [payoutMult=${payoutMultiplier.toFixed(4)}]`,
    emRecuperacaoParcelada: false,
    prejuizoAcumuladoCiclo: rawLoss,
    parcelasExecutadas: 0,
    consecutiveLossesRecovery: 1,
  };
}

/**
 * Check if the installment trigger should activate.
 */
function shouldActivateInstallment(
  consecutiveLossesRecovery: number,
  perfilRisco: string,
  ic: InstallmentConfig,
): boolean {
  if (!ic.ativarRecuperacaoParcelada) return false;
  if (perfilRisco !== "moderado" && perfilRisco !== "agressivo") return false;
  return consecutiveLossesRecovery >= ic.parcelamentoAposPerda;
}

/**
 * Recovery phase + WIN → abate profit, possibly exit.
 * CRITICAL: prejuizoAcumuladoCiclo is NEVER modified by wins.
 *           It only records real losses and resets on exit_recovery.
 */
function handleRecoveryWin(input: RecoveryInput): RecoveryVerdict {
  const profit = input.lastProfit;
  const newValorRecuperar = input.valorRecuperar - profit;

  // Sanity: negative valorRecuperar means over-recovered
  if (newValorRecuperar < 0) {
    return {
      action: "exit_recovery",
      emRecuperacao: false,
      valorRecuperar: 0,
      parcelaAtual: 0,
      nextStake: input.valorEntrada,
      reason: `Recovery complete — profit ${profit.toFixed(2)} over-cleared remaining ${input.valorRecuperar.toFixed(2)}`,
      emRecuperacaoParcelada: false,
      prejuizoAcumuladoCiclo: 0,
      parcelasExecutadas: 0,
      consecutiveLossesRecovery: 0,
    };
  }

  // EPSILON EXIT: residual too small to matter
  if (newValorRecuperar <= RECOVERY_EPSILON) {
    return {
      action: "exit_recovery",
      emRecuperacao: false,
      valorRecuperar: 0,
      parcelaAtual: 0,
      nextStake: input.valorEntrada,
      reason: `Recovery complete — residual ${newValorRecuperar.toFixed(4)} below epsilon (${RECOVERY_EPSILON})`,
      emRecuperacaoParcelada: false,
      prejuizoAcumuladoCiclo: 0,
      parcelasExecutadas: 0,
      consecutiveLossesRecovery: 0,
    };
  }

  const ic = input.installmentConfig;

  // RAW PAYOUT VALIDATION: check actual payout before fallback
  if (input.lastPayout != null && input.lastStake > 0) {
    const rawMultiplier = input.lastPayout / input.lastStake;
    if (rawMultiplier <= 1) {
      return {
        action: "exit_recovery",
        emRecuperacao: false,
        valorRecuperar: 0,
        parcelaAtual: 0,
        nextStake: input.valorEntrada,
        reason: `Invalid payout (<=1) — rawMultiplier=${rawMultiplier.toFixed(4)}, exiting recovery`,
        emRecuperacaoParcelada: false,
        prejuizoAcumuladoCiclo: 0,
        parcelasExecutadas: 0,
        consecutiveLossesRecovery: 0,
      };
    }
  }

  const payoutMultiplier = derivePayoutMultiplier(input.lastPayout, input.lastStake);

  // Still in installment mode — recalculate next installment stake
  if (input.emRecuperacaoParcelada) {
    const newParcelasExec = input.parcelasExecutadas + 1;

    // OVERFLOW PROTECTION: all parcels exhausted
    if (newParcelasExec >= Math.max(ic.quantidadeParcelasRecuperacao, 1)) {
      return {
        action: "exit_recovery",
        emRecuperacao: false,
        valorRecuperar: 0,
        parcelaAtual: 0,
        nextStake: input.valorEntrada,
        reason: `All installment parcels executed (${newParcelasExec}/${ic.quantidadeParcelasRecuperacao}) — exiting recovery with remaining=${newValorRecuperar.toFixed(2)}`,
        emRecuperacaoParcelada: false,
        prejuizoAcumuladoCiclo: 0,
        parcelasExecutadas: 0,
        consecutiveLossesRecovery: 0,
      };
    }

    // Check max parcels limit: if exhausted, exit recovery
    if (ic.quantidadeMaxParcelas > 0 && newParcelasExec >= ic.quantidadeMaxParcelas) {
      return {
        action: "exit_recovery",
        emRecuperacao: false,
        valorRecuperar: 0,
        parcelaAtual: 0,
        nextStake: input.valorEntrada,
        reason: `Max installment parcels reached (${ic.quantidadeMaxParcelas}) — exiting recovery with remaining=${newValorRecuperar.toFixed(2)}`,
        emRecuperacaoParcelada: false,
        prejuizoAcumuladoCiclo: 0,
        parcelasExecutadas: 0,
        consecutiveLossesRecovery: 0,
      };
    }

    // PAYOUT VALIDATION: netRate must be positive
    const netRate = payoutMultiplier - 1;
    if (netRate <= 0) {
      return {
        action: "exit_recovery",
        emRecuperacao: false,
        valorRecuperar: 0,
        parcelaAtual: 0,
        nextStake: input.valorEntrada,
        reason: `Invalid payout (<=1) — exiting recovery (payoutMult=${payoutMultiplier.toFixed(4)})`,
        emRecuperacaoParcelada: false,
        prejuizoAcumuladoCiclo: 0,
        parcelasExecutadas: 0,
        consecutiveLossesRecovery: 0,
      };
    }

    // Calculate next stake using REMAINING parcels
    const totalParcels = Math.max(ic.quantidadeParcelasRecuperacao, 1);
    const parcelasRestantes = Math.max(totalParcels - newParcelasExec, 1);
    const parcelaValor = newValorRecuperar / parcelasRestantes;
    let nextStake = Math.round(parcelaValor / netRate * 100) / 100;

    // STAKE ZERO PROTECTION
    if (nextStake <= 0) {
      return {
        action: "exit_recovery",
        emRecuperacao: false,
        valorRecuperar: 0,
        parcelaAtual: 0,
        nextStake: input.valorEntrada,
        reason: `Stake rounded to zero — exiting recovery to prevent infinite loop (remaining=${newValorRecuperar.toFixed(4)})`,
        emRecuperacaoParcelada: false,
        prejuizoAcumuladoCiclo: 0,
        parcelasExecutadas: 0,
        consecutiveLossesRecovery: 0,
      };
    }

    // MIN_STAKE PROTECTION: exit instead of clamping
    if (nextStake < MIN_STAKE) {
      return {
        action: "exit_recovery",
        emRecuperacao: false,
        valorRecuperar: 0,
        parcelaAtual: 0,
        nextStake: input.valorEntrada,
        reason: `Stake below minimum (${nextStake.toFixed(4)}) — exiting recovery`,
        emRecuperacaoParcelada: false,
        prejuizoAcumuladoCiclo: 0,
        parcelasExecutadas: 0,
        consecutiveLossesRecovery: 0,
      };
    }

    return {
      action: "continue_installment_recovery",
      emRecuperacao: true,
      valorRecuperar: newValorRecuperar,
      parcelaAtual: input.parcelaAtual + 1,
      nextStake: clampStake(nextStake),
      reason: `Installment win — abated ${profit.toFixed(2)}, remaining=${newValorRecuperar.toFixed(2)}, parcela=${input.parcelaAtual + 1}, parcelasExec=${newParcelasExec}, nextStake=${nextStake.toFixed(2)}`,
      emRecuperacaoParcelada: true,
      prejuizoAcumuladoCiclo: input.prejuizoAcumuladoCiclo, // IMMUTABLE on win
      parcelasExecutadas: newParcelasExec,
      consecutiveLossesRecovery: 0, // reset on win
    };
  }

  // Normal recovery win (not in installment)
  // PAYOUT VALIDATION for normal recovery
  const normalNetRate = payoutMultiplier - 1;
  if (normalNetRate <= 0) {
    return {
      action: "exit_recovery",
      emRecuperacao: false,
      valorRecuperar: 0,
      parcelaAtual: 0,
      nextStake: input.valorEntrada,
      reason: `Invalid payout (<=1) in normal recovery — exiting (payoutMult=${payoutMultiplier.toFixed(4)})`,
      emRecuperacaoParcelada: false,
      prejuizoAcumuladoCiclo: 0,
      parcelasExecutadas: 0,
      consecutiveLossesRecovery: 0,
    };
  }

  const newParcela = input.parcelaAtual + 1;
  const parcelasEfetivas = getEffectiveParcels(input.perfilRisco, input.parcelasTotais, false, ic);
  const parcelasRestantes = input.perfilRisco === "conservador"
    ? Math.max(parcelasEfetivas - input.parcelaAtual, 1)
    : 1;
  let nextStake = calculateRecoveryStake(newValorRecuperar, parcelasRestantes, payoutMultiplier);

  // STAKE ZERO PROTECTION for normal recovery
  if (nextStake <= 0) {
    return {
      action: "exit_recovery",
      emRecuperacao: false,
      valorRecuperar: 0,
      parcelaAtual: 0,
      nextStake: input.valorEntrada,
      reason: `Stake rounded to zero in normal recovery — exiting (remaining=${newValorRecuperar.toFixed(4)})`,
      emRecuperacaoParcelada: false,
      prejuizoAcumuladoCiclo: 0,
      parcelasExecutadas: 0,
      consecutiveLossesRecovery: 0,
    };
  }

  // MIN_STAKE PROTECTION for normal recovery
  if (nextStake < MIN_STAKE) {
    return {
      action: "exit_recovery",
      emRecuperacao: false,
      valorRecuperar: 0,
      parcelaAtual: 0,
      nextStake: input.valorEntrada,
      reason: `Stake below minimum (${nextStake.toFixed(4)}) in normal recovery — exiting`,
      emRecuperacaoParcelada: false,
      prejuizoAcumuladoCiclo: 0,
      parcelasExecutadas: 0,
      consecutiveLossesRecovery: 0,
    };
  }

  return {
    action: "continue_recovery",
    emRecuperacao: true,
    valorRecuperar: newValorRecuperar,
    parcelaAtual: newParcela,
    nextStake: clampStake(nextStake),
    reason: `Recovery win — abated ${profit.toFixed(2)}, remaining=${newValorRecuperar.toFixed(2)}, parcela=${newParcela}, nextStake=${nextStake.toFixed(2)} [payoutMult=${payoutMultiplier.toFixed(4)}]`,
    emRecuperacaoParcelada: false,
    prejuizoAcumuladoCiclo: input.prejuizoAcumuladoCiclo, // IMMUTABLE on win
    parcelasExecutadas: input.parcelasExecutadas,
    consecutiveLossesRecovery: 0,
  };
}

/**
 * Recovery phase + LOSS → add factored loss to pending, check installment trigger.
 *
 * NO MARTINGALE LEVEL LIMIT:
 * Recovery continues indefinitely. The only limits are financial:
 * - Stop Loss (strategy config)
 * - Stop Blindado (protection rule)
 * - Insufficient balance
 */
function handleRecoveryLoss(input: RecoveryInput): RecoveryVerdict {
  const rawLoss = Math.abs(input.lastProfit);
  const factor = getRecoveryFactor(input.perfilRisco, input.percentualLucroRecuperacao);
  const addedLoss = rawLoss * factor;
  const newValorRecuperar = input.valorRecuperar + addedLoss;
  const newPrejuizo = input.prejuizoAcumuladoCiclo + rawLoss;
  const newConsecutiveLosses = input.consecutiveLossesRecovery + 1;
  const ic = input.installmentConfig;
  const payoutMultiplier = derivePayoutMultiplier(input.lastPayout, input.lastStake);

  // Check if should transition to installment recovery
  const wasInInstallment = input.emRecuperacaoParcelada;
  const shouldInstallment = wasInInstallment || shouldActivateInstallment(newConsecutiveLosses, input.perfilRisco, ic);

  if (shouldInstallment) {
    const lucroAdicionalPct = ic.lucroAdicionalRecuperacaoPct;
    const nextStake = calculateInstallmentStake(
      newPrejuizo,
      lucroAdicionalPct,
      ic.quantidadeParcelasRecuperacao,
      payoutMultiplier,
    );

    // Recalculate valorRecuperar based on full prejuizo + lucro adicional
    const totalRecuperar = newPrejuizo * (1 + Math.max(0, lucroAdicionalPct) / 100);

    const actionType = wasInInstallment ? "continue_installment_recovery" : "enter_installment_recovery";

    return {
      action: actionType,
      emRecuperacao: true,
      valorRecuperar: totalRecuperar,
      parcelaAtual: wasInInstallment ? 1 : 1, // restart parcels on new loss
      nextStake: clampStake(nextStake),
      reason: `${wasInInstallment ? "Installment" : "Activating installment"} recovery — loss ${rawLoss.toFixed(2)}, prejuizo acumulado=${newPrejuizo.toFixed(2)}, totalRecuperar=${totalRecuperar.toFixed(2)}, parcelas=${ic.quantidadeParcelasRecuperacao}, nextStake=${nextStake.toFixed(2)} [payoutMult=${payoutMultiplier.toFixed(4)}, consecutiveLosses=${newConsecutiveLosses}]`,
      emRecuperacaoParcelada: true,
      prejuizoAcumuladoCiclo: newPrejuizo,
      parcelasExecutadas: wasInInstallment ? input.parcelasExecutadas : 0,
      consecutiveLossesRecovery: newConsecutiveLosses,
    };
  }

  // Normal recovery loss (not yet at installment trigger)
  const parcelasEfetivas = getEffectiveParcels(input.perfilRisco, input.parcelasTotais, false, ic);
  const nextStake = calculateRecoveryStake(newValorRecuperar, parcelasEfetivas, payoutMultiplier);

  return {
    action: "continue_recovery",
    emRecuperacao: true,
    valorRecuperar: newValorRecuperar,
    parcelaAtual: 1, // RESTART
    nextStake: clampStake(nextStake),
    reason: `Recovery loss — added ${addedLoss.toFixed(2)} (raw=${rawLoss.toFixed(2)}, factor=${factor.toFixed(2)}) to pending. valorRecuperar=${newValorRecuperar.toFixed(2)}, parcels restarted, nextStake=${nextStake.toFixed(2)} [payoutMult=${payoutMultiplier.toFixed(4)}, consecutiveLosses=${newConsecutiveLosses}]`,
    emRecuperacaoParcelada: false,
    prejuizoAcumuladoCiclo: newPrejuizo,
    parcelasExecutadas: input.parcelasExecutadas,
    consecutiveLossesRecovery: newConsecutiveLosses,
  };
}

// ─── Main Evaluation ──────────────────────────────────────

/**
 * Evaluate the recovery state after a completed trade.
 * Returns a RecoveryVerdict indicating the next recovery state and recommended stake.
 *
 * Pure function — no side-effects, no DB, no runtime mutation.
 */
export function evaluateRecovery(input: RecoveryInput): RecoveryVerdict {
  // Ensure installmentConfig has defaults
  const safeInput: RecoveryInput = {
    ...input,
    installmentConfig: {
      ...DEFAULT_INSTALLMENT,
      ...input.installmentConfig,
    },
  };

  // ── Not in recovery ──────────────────────────────────────
  if (!safeInput.emRecuperacao) {
    if (safeInput.lastPhase === "entrada" && safeInput.lastOutcome === "win") {
      return handleEntryWin(safeInput);
    }
    if (safeInput.lastPhase === "entrada" && safeInput.lastOutcome === "loss") {
      return handleEntryLoss(safeInput);
    }
    // Edge case: not in recovery but lastPhase is recuperacao — shouldn't happen,
    // treat as stay_normal to avoid stuck state
    return stayNormal(safeInput.valorEntrada);
  }

  // ── In recovery ──────────────────────────────────────────
  if (safeInput.lastOutcome === "win") {
    return handleRecoveryWin(safeInput);
  }

  return handleRecoveryLoss(safeInput);
}
