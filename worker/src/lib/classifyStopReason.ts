/**
 * classifyStopReason.ts
 *
 * Extracted from StrategyEngine for testability and single-source-of-truth.
 *
 * PRIORITY ORDER (non-negotiable):
 * 1. manual
 * 2. take_profit
 * 3. stop_blindado
 * 4. balance_insufficient
 * 5. error
 * 6. stop_loss
 * 7. unknown
 *
 * The order matters: compound strings like "Manual stop by stop command"
 * must resolve to "manual", not "stop_loss".
 */
export function classifyStopReason(reason: string): string {
  const lower = reason.toLowerCase();

  // 1. Manual (highest priority)
  if (lower.includes("manual") || lower.includes("command")) return "manual";

  // 2. Take profit — match "stop gain" phrase or "alvolucro"/"meta" keywords
  //    IMPORTANT: "lucro" alone is NOT safe — it appears in stop_loss reasons
  //    like "lucroAtual (-100) <= -limitePerda". Use phrase-level matching.
  if (lower.includes("stop gain") || lower.includes("meta atingida") || lower.includes("alvolucro") || lower.includes("alvo_lucro") || lower.includes("gain triggered")) return "take_profit";

  // 3. Stop blindado
  if (lower.includes("blindado")) return "stop_blindado";

  // 4. Balance insufficient
  if (lower.includes("saldo") || lower.includes("balance") || lower.includes("insuficiente")) return "balance_insufficient";

  // 5. Error
  if (lower.includes("fatal") || lower.includes("error") || lower.includes("erro")) return "error";

  // 6. Stop loss — "stop loss", "perda", "loss", "limiteperda"
  if (lower.includes("stop loss") || lower.includes("perda") || lower.includes("loss")) return "stop_loss";

  return "unknown";
}
