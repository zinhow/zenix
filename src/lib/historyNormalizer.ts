/**
 * historyNormalizer.ts
 *
 * Unified history model for the ZENIX monitor.
 * Merges real trades (from trade_history) and virtual trades (from engine_logs)
 * into a single sorted list for display purposes ONLY.
 *
 * ═══════════════════════════════════════════════════════════════════════
 * NORMATIVE RULES — READ BEFORE MODIFYING
 * ═══════════════════════════════════════════════════════════════════════
 *
 * 1. FINANCIAL ISOLATION:
 *    Virtual items NEVER affect financial metrics.
 *
 * 2. SOURCE SEGREGATION:
 *    - Real items: sourced EXCLUSIVELY from `trade_history` table
 *    - Virtual items: sourced EXCLUSIVELY from `engine_logs` with
 *      event_type = "virtual_trade_result"
 *    - NO other event types are used for virtual items
 *    - filters_blocked / filters_passed are NEVER used in history
 *
 * 3. TYPE FIELD:
 *    The `type` field ("real" | "virtual") MUST be checked before any
 *    aggregation, chart rendering, or KPI calculation.
 *
 * 4. DEDUPLICATION:
 *    Primary dedup by `id` (UUID).
 *
 * 5. GUARD CONDITIONS (normalizeVirtualLog):
 *    - event_type MUST be "virtual_trade_result"
 *    - metadata.data.virtual MUST be true
 *    - metadata.data.outcome MUST be "win_virtual" or "loss_virtual"
 *    - If ANY guard fails, the log is silently skipped
 *
 * 6. CAUSAL GROUPING:
 *    Virtual events appear immediately before the real trade they enabled.
 * ═══════════════════════════════════════════════════════════════════════
 */

// ─── Unified History Item ─────────────────────────────────

export interface UnifiedHistoryItem {
  id: string;
  type: "real" | "virtual";
  timestamp: string;
  market: string | null;
  contractType: string | null;
  direction: string | null;
  result: string | null;
  phase: string | null;
  mode: string | null;
  stake: number | null;
  profit: number | null;
  isRecovery: boolean;
  virtual: boolean;
  displayLabel: string;
  entryPrice: number | null;
  exitPrice: number | null;
  lastDigit: number | null;
  contractId: string | null;
  triggerReason: string | null;
  confidence: number | null;
  virtualKey: string | null;
  stakeSource: string | null;
}

// ─── Source Types ──────────────────────────────────────────

export interface TradeHistoryRow {
  id: string;
  created_at: string;
  mercado: string | null;
  tipo: string | null;
  direcao: string | null;
  preco_entrada: number | null;
  preco_saida: number | null;
  ultimo_digito: number | null;
  valor_investido: number | null;
  lucro: number | null;
  resultado: string | null;
  contract_id: string | null;
  is_recuperacao: boolean | null;
  stake_source?: string | null;
}

export interface EngineLogRow {
  id: string;
  created_at: string;
  event_type: string;
  severity: string;
  title: string;
  message: string;
  phase: string | null;
  symbol: string | null;
  contract_id: string | null;
  metadata: Record<string, unknown> | null;
}

// ─── Normalizers ──────────────────────────────────────────

export function normalizeRealTrade(trade: TradeHistoryRow): UnifiedHistoryItem {
  const isWin = trade.resultado === "win";
  return {
    id: trade.id,
    type: "real",
    timestamp: trade.created_at,
    market: trade.mercado,
    contractType: trade.tipo,
    direction: trade.direcao,
    result: trade.resultado,
    phase: null,
    mode: null,
    stake: trade.valor_investido,
    profit: trade.lucro,
    isRecovery: !!trade.is_recuperacao,
    virtual: false,
    displayLabel: isWin ? "WIN" : "LOSS",
    entryPrice: trade.preco_entrada,
    exitPrice: trade.preco_saida,
    lastDigit: trade.ultimo_digito,
    contractId: trade.contract_id,
    triggerReason: null,
    confidence: null,
    virtualKey: null,
    stakeSource: trade.stake_source || (trade.is_recuperacao ? "recovery" : "base"),
  };
}

/**
 * Normalize a virtual_trade_result engine log into a UnifiedHistoryItem.
 *
 * STRICT GUARDS — all three must pass or the log is silently skipped:
 *   1. event_type === "virtual_trade_result"
 *   2. metadata.data.virtual === true
 *   3. metadata.data.outcome ∈ {"win_virtual", "loss_virtual"}
 */
export function normalizeVirtualLog(log: EngineLogRow): UnifiedHistoryItem | null {
  if (log.event_type !== "virtual_trade_result") return null;

  const meta = log.metadata as Record<string, unknown> | null;
  const data = (meta?.data as Record<string, unknown>) ?? {};

  if (data.virtual !== true) return null;

  const outcome = (data.outcome as string) ?? "";
  if (outcome !== "win_virtual" && outcome !== "loss_virtual") return null;

  const isWinVirtual = outcome === "win_virtual";

  return {
    id: log.id,
    type: "virtual",
    timestamp: log.created_at,
    market: (data.symbol as string) ?? log.symbol ?? null,
    contractType: (data.contract_type as string) ?? null,
    direction: (data.direction as string) ?? null,
    result: outcome,
    phase: (data.phase as string) ?? log.phase ?? null,
    mode: (data.trade_mode as string) ?? null,
    stake: (data.stake_reference as number) ?? null,
    profit: null,
    isRecovery: (data.phase as string) === "recuperacao",
    virtual: true,
    displayLabel: isWinVirtual ? "WIN VIRTUAL" : "LOSS VIRTUAL",
    entryPrice: (data.reference_tick_price as number) ?? null,
    exitPrice: null,
    lastDigit: (data.reference_tick_digit as number) ?? null,
    contractId: null,
    triggerReason: (data.trigger_reason as string) ?? null,
    confidence: (data.confidence as number) ?? null,
    virtualKey: (data.virtual_key as string) ?? null,
    stakeSource: null,
  };
}

// ─── Merge, Causal Group & Sort (with dedup) ─────────────

/**
 * Build a unified, deduplicated, causally-grouped list of real + virtual items.
 *
 * ONLY TWO SOURCES:
 *   1. Real trades (trade_history)
 *   2. Virtual technical (engine_logs: virtual_trade_result ONLY)
 *
 * NO gate events, NO filters_blocked, NO filters_passed.
 *
 * CAUSAL GROUPING:
 *   Virtual events appear immediately before the real trade they enabled.
 *   Groups are displayed newest-first, internal order preserves causality.
 */
export function buildUnifiedHistory(
  trades: TradeHistoryRow[],
  logs: EngineLogRow[],
): UnifiedHistoryItem[] {
  const seen = new Set<string>();
  const items: UnifiedHistoryItem[] = [];

  for (const trade of trades) {
    if (seen.has(trade.id)) continue;
    seen.add(trade.id);
    items.push(normalizeRealTrade(trade));
  }

  for (const log of logs) {
    if (log.event_type !== "virtual_trade_result") continue;
    if (seen.has(log.id)) continue;
    seen.add(log.id);
    const item = normalizeVirtualLog(log);
    if (item) items.push(item);
  }

  // Sort chronologically (oldest first) for causal grouping
  items.sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());

  // Build causal groups: virtual events grouped with the next real trade
  const groups: UnifiedHistoryItem[][] = [];
  let pendingVirtuals: UnifiedHistoryItem[] = [];

  for (const item of items) {
    if (item.type === "virtual") {
      pendingVirtuals.push(item);
    } else {
      const realPhase = item.isRecovery ? "recuperacao" : "entrada";
      const matching: UnifiedHistoryItem[] = [];
      const remaining: UnifiedHistoryItem[] = [];

      for (const v of pendingVirtuals) {
        const vPhase = v.phase || realPhase;
        if (vPhase === realPhase || (vPhase === "entrada" && !item.isRecovery)) {
          matching.push(v);
        } else {
          remaining.push(v);
        }
      }

      if (remaining.length > 0) groups.push(remaining);
      groups.push([...matching, item]);
      pendingVirtuals = [];
    }
  }

  if (pendingVirtuals.length > 0) groups.push(pendingVirtuals);

  groups.reverse();
  return groups.flat();
}
