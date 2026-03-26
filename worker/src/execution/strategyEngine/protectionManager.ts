/**
 * protectionManager.ts
 *
 * Pure evaluation module: receives post-trade session state + strategy rules,
 * returns a ProtectionVerdict without any side-effects.
 *
 * Precedence (first match wins):
 *   1. stop_loss
 *   2. stop_blindado
 *   3. stop_gain
 *   4. pausa_tecnica
 */

// ─── Types ─────────────────────────────────────────────────

export interface ProtectionInput {
  // ─── Session state (already updated with current trade) ──
  lucroAtual: number;
  lucroMaximo: number;
  saldoInicial: number;
  totalTrades: number;
  totalWins: number;
  totalLosses: number;
  consecutiveLosses: number;

  // ─── Last trade result ───────────────────────────────────
  lastOutcome: "win" | "loss" | "error" | "timeout";
  lastProfit: number | null;

  // ─── Strategy rules ─────────────────────────────────────
  alvoLucro: number | null;
  limitePerda: number | null;
  stopBlindado: boolean;
  stopAtivarPct: number | null;
  stopProtegerPct: number | null;
  pausaTecnica: boolean;
  pausaLosses: number | null;
  pausaDuracao: number | null;
}

export type ProtectionAction = "continue" | "pause" | "stop";

export type ProtectionRule =
  | "none"
  | "stop_gain"
  | "stop_loss"
  | "stop_blindado"
  | "pausa_tecnica";

export interface ProtectionVerdict {
  action: ProtectionAction;
  rule: ProtectionRule;
  reason: string;
}

// ─── Helpers ───────────────────────────────────────────────

const CONTINUE: ProtectionVerdict = {
  action: "continue",
  rule: "none",
  reason: "No protection rule triggered",
};

function stop(rule: ProtectionRule, reason: string): ProtectionVerdict {
  return { action: "stop", rule, reason };
}

function pause(rule: ProtectionRule, reason: string): ProtectionVerdict {
  return { action: "pause", rule, reason };
}

// ─── Rule evaluators ───────────────────────────────────────

function checkStopLoss(input: ProtectionInput): ProtectionVerdict | null {
  if (input.limitePerda == null) return null;

  if (input.lucroAtual <= -input.limitePerda) {
    return stop(
      "stop_loss",
      `Stop loss triggered: lucroAtual (${input.lucroAtual}) <= -limitePerda (${-input.limitePerda})`
    );
  }
  return null;
}

function checkStopBlindado(input: ProtectionInput): ProtectionVerdict | null {
  if (!input.stopBlindado) return null;
  if (input.alvoLucro == null) return null;
  if (input.stopAtivarPct == null || input.stopProtegerPct == null) return null;

  const activationThreshold = input.alvoLucro * (input.stopAtivarPct / 100);
  if (input.lucroMaximo < activationThreshold) return null;

  const protectedFloor = input.lucroMaximo * (input.stopProtegerPct / 100);
  if (input.lucroAtual < protectedFloor) {
    return stop(
      "stop_blindado",
      `Stop blindado triggered: lucroAtual (${input.lucroAtual}) < floor (${protectedFloor.toFixed(2)}) [pico=${input.lucroMaximo}, ativarPct=${input.stopAtivarPct}%, protegerPct=${input.stopProtegerPct}%]`
    );
  }
  return null;
}

function checkStopGain(input: ProtectionInput): ProtectionVerdict | null {
  if (input.alvoLucro == null) return null;

  if (input.lucroAtual >= input.alvoLucro) {
    return stop(
      "stop_gain",
      `Stop gain triggered: lucroAtual (${input.lucroAtual}) >= alvoLucro (${input.alvoLucro})`
    );
  }
  return null;
}

function checkPausaTecnica(input: ProtectionInput): ProtectionVerdict | null {
  if (!input.pausaTecnica) return null;
  if (input.pausaLosses == null) return null;

  if (input.consecutiveLosses >= input.pausaLosses) {
    return pause(
      "pausa_tecnica",
      `Pausa técnica triggered: consecutiveLosses (${input.consecutiveLosses}) >= pausaLosses (${input.pausaLosses})`
    );
  }
  return null;
}

// ─── Main evaluation ──────────────────────────────────────

/**
 * Evaluate all protection rules in precedence order.
 * Returns the first matching verdict, or "continue" if none triggered.
 *
 * Pure function — no side-effects, no DB, no runtime mutation.
 */
export function evaluateProtection(input: ProtectionInput): ProtectionVerdict {
  return (
    checkStopLoss(input) ??
    checkStopBlindado(input) ??
    checkStopGain(input) ??
    checkPausaTecnica(input) ??
    CONTINUE
  );
}
