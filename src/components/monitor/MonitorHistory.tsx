/**
 * MonitorHistory.tsx
 *
 * Unified operational trade history — REAL + VIRTUAL trades.
 *
 * ═══════════════════════════════════════════════════════════════════
 * NORMATIVE RULES:
 * - Real trades come from trade_history table
 * - Virtual trades come from engine_logs (virtual_trade_result)
 * - Entry/Exit columns show MARKET PRICE (not monetary value)
 * - Virtual events show sequential counters that reset on sequence break
 * - Financial metrics (KPIs, chart) remain unaffected by virtual items
 * ═══════════════════════════════════════════════════════════════════
 */

import { useMemo } from "react";
import { Clock, Loader2, AlertTriangle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import {
  buildUnifiedHistory,
  UnifiedHistoryItem,
  type TradeHistoryRow,
  type EngineLogRow,
} from "@/lib/historyNormalizer";

interface MonitorHistoryProps {
  trades: TradeHistoryRow[];
  logs: EngineLogRow[];
  currency: string;
  loading?: boolean;
  error?: boolean;
}

/**
 * Build sequential virtual labels like "Loss Virtual 2/3".
 * Sequences reset when the outcome type changes.
 *
 * We process items in chronological order (oldest first) to build
 * the running sequence, then map back to display order.
 */
function attachVirtualSequenceLabels(
  items: UnifiedHistoryItem[],
): Map<string, string> {
  const labels = new Map<string, string>();

  // Process in chronological order (oldest → newest)
  const chronological = [...items].sort(
    (a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime(),
  );

  let currentOutcome: string | null = null; // "win_virtual" or "loss_virtual"
  let sequenceCount = 0;

  // First pass: count sequence lengths
  // We need two passes because labels like "1/3" need to know total sequence length
  const sequences: { startIdx: number; length: number; outcome: string }[] = [];
  let seqStart = -1;

  for (let i = 0; i < chronological.length; i++) {
    const item = chronological[i];
    if (item.type !== "virtual") {
      // Real trade breaks the virtual sequence
      if (currentOutcome !== null && seqStart >= 0) {
        sequences.push({ startIdx: seqStart, length: sequenceCount, outcome: currentOutcome });
      }
      currentOutcome = null;
      sequenceCount = 0;
      seqStart = -1;
      continue;
    }

    const outcome = item.result; // "win_virtual" or "loss_virtual"
    if (outcome !== currentOutcome) {
      // Sequence break — save previous sequence
      if (currentOutcome !== null && seqStart >= 0) {
        sequences.push({ startIdx: seqStart, length: sequenceCount, outcome: currentOutcome });
      }
      currentOutcome = outcome;
      sequenceCount = 1;
      seqStart = i;
    } else {
      sequenceCount++;
    }
  }
  // Save final sequence
  if (currentOutcome !== null && seqStart >= 0) {
    sequences.push({ startIdx: seqStart, length: sequenceCount, outcome: currentOutcome });
  }

  // Second pass: assign labels
  for (const seq of sequences) {
    let counter = 0;
    for (let i = seq.startIdx; i < seq.startIdx + seq.length; i++) {
      counter++;
      const item = chronological[i];
      const typeLabel = seq.outcome === "win_virtual" ? "Win Virtual" : "Loss Virtual";
      labels.set(item.id, `${typeLabel} ${counter}/${seq.length}`);
    }
  }

  return labels;
}

function formatMarketPrice(val: number | null | undefined): string {
  if (val == null) return "--";
  return `$${val.toFixed(2)}`;
}

/** Extract last digit from a price value */
function extractLastDigit(val: number | null | undefined): number | null {
  if (val == null) return null;
  const str = val.toFixed(2);
  return parseInt(str[str.length - 1], 10);
}

export function MonitorHistory({ trades, logs, currency, loading, error }: MonitorHistoryProps) {
  const currSymbol = currency === "USD" ? "$" : currency;

  const items = useMemo(() => buildUnifiedHistory(trades, logs as EngineLogRow[]), [trades, logs]);

  const virtualLabels = useMemo(() => attachVirtualSequenceLabels(items), [items]);

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center py-12 text-center space-y-2">
        <Loader2 className="w-5 h-5 animate-spin text-primary" />
        <p className="text-xs text-muted-foreground">Carregando histórico...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex flex-col items-center justify-center py-12 text-center space-y-2">
        <AlertTriangle className="w-5 h-5 text-destructive" />
        <p className="text-xs text-muted-foreground">Erro ao carregar histórico de operações.</p>
      </div>
    );
  }

  return (
    <div>
      <div className="flex items-center gap-2 mb-1">
        <Clock className="w-4 h-4 text-muted-foreground" />
        <h3 className="text-sm font-semibold text-foreground">Histórico de Operações</h3>
      </div>
      <p className="text-xs text-muted-foreground mb-4">Extrato das operações executadas e eventos virtuais da estratégia</p>

      <div className="overflow-auto">
        <table className="w-full text-xs">
          <thead>
            <tr className="border-b border-border text-muted-foreground">
              <th className="text-left py-2 px-3 font-medium">
                <div className="flex items-center gap-1">
                  <Clock className="w-3 h-3" />
                  HORÁRIO
                </div>
              </th>
              <th className="text-left py-2 px-3 font-medium">CONTRATO</th>
              <th className="text-left py-2 px-3 font-medium">TIPO</th>
              <th className="text-right py-2 px-3 font-medium">ENTRADA</th>
              <th className="text-right py-2 px-3 font-medium">SAÍDA</th>
              <th className="text-center py-2 px-3 font-medium">ÚLTIMO DÍGITO</th>
              <th className="text-right py-2 px-3 font-medium">INVESTIDO</th>
              <th className="text-right py-2 px-3 font-medium">RESULTADO</th>
            </tr>
          </thead>
          <tbody>
            {items.length === 0 ? (
              <tr>
                <td colSpan={8} className="text-center py-8 text-muted-foreground">
                  Nenhuma operação registrada
                </td>
              </tr>
            ) : (
              items.map((item) => (
                <HistoryRow
                  key={item.id}
                  item={item}
                  currSymbol={currSymbol}
                  virtualLabel={virtualLabels.get(item.id)}
                />
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function HistoryRow({
  item,
  currSymbol,
  virtualLabel,
}: {
  item: UnifiedHistoryItem;
  currSymbol: string;
  virtualLabel?: string;
}) {
  const isVirtual = item.type === "virtual";
  const isWin = item.result === "win" || item.result === "win_virtual";

  const time = item.timestamp
    ? new Date(item.timestamp).toLocaleTimeString("pt-BR", {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      })
    : "--:--:--";

  const dirLabel = item.direction || item.contractType || "--";

  let resultText: string;
  let resultColor: string;

  if (isVirtual) {
    resultText = virtualLabel || item.displayLabel;
    resultColor = isWin ? "text-primary/70" : "text-destructive/70";
  } else {
    resultText = item.profit != null
      ? `${currSymbol}${isWin ? "+" : "-"}${Math.abs(item.profit).toFixed(2)}`
      : item.displayLabel;
    resultColor = isWin ? "text-primary" : "text-destructive";
  }

  const modeLabel = isVirtual && item.mode ? item.mode.toUpperCase() : null;
  const phaseLabel = isVirtual && item.phase
    ? (item.phase === "recuperacao" ? "REC" : item.phase === "entrada" ? "ENTRADA" : item.phase.toUpperCase())
    : null;

  return (
    <tr
      className={`border-b border-border/50 hover:bg-muted/20 transition-colors ${
        isVirtual ? "opacity-60 bg-muted/5" : ""
      }`}
    >
      <td className="py-3 px-3 text-muted-foreground">{time}</td>
      <td className="py-3 px-3 text-muted-foreground">{item.market || "--"}</td>
      <td className="py-3 px-3">
        <div className="flex items-center gap-1.5 flex-wrap">
          <Badge
            variant="outline"
            className={`text-[10px] px-2 py-0.5 ${
              dirLabel.toLowerCase().includes("under") || dirLabel.toLowerCase().includes("put")
                ? "border-destructive/40 text-destructive bg-destructive/10"
                : "border-primary/40 text-primary bg-primary/10"
            }`}
          >
            ↘ {dirLabel}
          </Badge>
          {isVirtual && (
            <Badge
              variant="outline"
              className="text-[9px] px-1.5 py-0 border-yellow-500/40 text-yellow-500 bg-yellow-500/10"
            >
              VIRTUAL
            </Badge>
          )}
          {isVirtual && modeLabel && (
            <Badge
              variant="outline"
              className="text-[9px] px-1.5 py-0 border-muted-foreground/30 text-muted-foreground bg-muted/20"
            >
              {modeLabel}
            </Badge>
          )}
          {isVirtual && phaseLabel && (
            <Badge
              variant="outline"
              className="text-[9px] px-1.5 py-0 border-muted-foreground/30 text-muted-foreground bg-muted/20"
            >
              {phaseLabel}
            </Badge>
          )}
          {!isVirtual && item.stakeSource === "recovery" && (
            <Badge
              variant="outline"
              className="text-[9px] px-1.5 py-0 border-orange-500/40 text-orange-500 bg-orange-500/10"
            >
              REC
            </Badge>
          )}
          {!isVirtual && item.stakeSource === "soros" && (
            <Badge
              variant="outline"
              className="text-[9px] px-1.5 py-0 border-purple-500/40 text-purple-500 bg-purple-500/10"
            >
              SOROS
            </Badge>
          )}
        </div>
      </td>
      <td className="py-3 px-3 text-right text-muted-foreground font-mono">
        {formatMarketPrice(item.entryPrice)}
      </td>
      <td className="py-3 px-3 text-right text-muted-foreground font-mono">
        {formatMarketPrice(item.exitPrice)}
      </td>
      <td className="py-3 px-3 text-center">
        {(() => {
          const priceDigit = isVirtual
            ? extractLastDigit(item.entryPrice)
            : extractLastDigit(item.exitPrice);
          const digit = priceDigit ?? item.lastDigit;
          if (digit == null) return <span className="text-muted-foreground">--</span>;
          return (
            <Badge variant="outline" className="text-[10px] px-2 py-0.5 font-mono border-border text-foreground">
              {digit}
            </Badge>
          );
        })()}
      </td>
      <td className="py-3 px-3 text-right text-muted-foreground font-mono">
        {!isVirtual && item.stake != null ? `$ ${item.stake.toFixed(2)}` : "--"}
      </td>
      <td className="py-3 px-3 text-right font-mono font-semibold">
        <span className={resultColor}>{resultText}</span>
      </td>
    </tr>
  );
}