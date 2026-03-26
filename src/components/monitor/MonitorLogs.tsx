import { useState } from "react";
import { ArrowDownUp, Download, ChevronDown, ChevronRight, AlertTriangle, Info, AlertCircle, Zap } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";

// ── Severity types ───────────────────────────────────────────────────
type LogSeverity = "info" | "warning" | "error";

// ── UI color categories ──────────────────────────────────────────────
// NOTE: LogColorCategory is now imported from eventTypeMap.ts

interface LogFieldEntry {
  key: string;
  value: string;
}

/** Legacy type alias for backward compatibility */
export interface ExecutionLogEntry {
  id: string;
  code: string;
  timestamp: string;
  type: string;
  title: string;
  opNumber?: number;
  section?: string;
  fields: LogFieldEntry[];
}

/** Normalized log entry for display */
export interface NormalizedLogEntry {
  id: string;
  code: string;
  timestamp: string;
  colorCategory: LogColorCategory;
  severity: LogSeverity;
  title: string;
  message: string;
  action: string | null;
  fields: LogFieldEntry[];
}

interface MonitorLogsProps {
  logs: any[];
  sessionId: string;
  loading?: boolean;
  error?: boolean;
  strategyName?: string;
  sessionType?: string;
}

// ── Color system ─────────────────────────────────────────────────────
const categoryColors: Record<LogColorCategory, { bg: string; border: string; badge: string; dot: string; text: string }> = {
  green:  { bg: "bg-emerald-950/40", border: "border-emerald-800/40", badge: "bg-emerald-900/60 text-emerald-300", dot: "bg-emerald-400", text: "text-emerald-300" },
  red:    { bg: "bg-red-950/40",     border: "border-red-800/40",     badge: "bg-red-900/60 text-red-300",     dot: "bg-red-400",     text: "text-red-300" },
  blue:   { bg: "bg-blue-950/40",    border: "border-blue-800/40",    badge: "bg-blue-900/60 text-blue-300",    dot: "bg-blue-400",    text: "text-blue-300" },
  amber:  { bg: "bg-amber-950/40",   border: "border-amber-800/40",   badge: "bg-amber-900/60 text-amber-300",  dot: "bg-amber-400",   text: "text-amber-300" },
  purple: { bg: "bg-purple-950/40",  border: "border-purple-800/40",  badge: "bg-purple-900/60 text-purple-300", dot: "bg-purple-400",  text: "text-purple-300" },
  teal:   { bg: "bg-teal-950/40",    border: "border-teal-800/40",    badge: "bg-teal-900/60 text-teal-300",    dot: "bg-teal-400",    text: "text-teal-300" },
  slate:  { bg: "bg-slate-800/30",   border: "border-slate-700/40",   badge: "bg-slate-700/60 text-slate-300",  dot: "bg-slate-400",   text: "text-slate-300" },
};

const severityIcons: Record<LogSeverity, typeof Info> = {
  info: Info,
  warning: AlertTriangle,
  error: AlertCircle,
};

const legendItems: { color: LogColorCategory; label: string }[] = [
  { color: "green",  label: "Win / Meta" },
  { color: "red",    label: "Loss / Stop / Erro" },
  { color: "blue",   label: "Operacional" },
  { color: "amber",  label: "Bloqueio / Proteção" },
  { color: "purple", label: "Recuperação" },
  { color: "teal",   label: "Modo / Sessão" },
  { color: "slate",  label: "Sistema" },
];

// ── Event type → category + code mapping ─────────────────────────────
// Imported from shared single-source-of-truth
import { eventTypeMap, defaultEventMeta } from "@/lib/eventTypeMap";
import type { EventMeta, LogColorCategory } from "@/lib/eventTypeMap";
export type { EventMeta };

// ── Severity override by event type ──────────────────────────────────
function resolveSeverity(dbSeverity: string | undefined, eventType: string): LogSeverity {
  // Normalize DB severity
  if (dbSeverity === "error") return "error";
  if (dbSeverity === "warning" || dbSeverity === "warn") return "warning";
  // Override by event type for known critical events
  const errorTypes = ["execution_error", "forced_shutdown", "critical_error", "critical_execution_error", "stake_blocked", "stop_loss_triggered", "orphan_reconciliation_failed"];
  if (errorTypes.includes(eventType)) return "error";
  const warnTypes = ["filters_blocked", "balance_insufficient", "trade_lock_on", "martingale_limit", "martingale_limit_hit", "blindado_triggered", "stop_blindado_triggered", "api_error", "delay_active", "strategic_pause", "pausa_tecnica_triggered"];
  if (warnTypes.includes(eventType)) return "warning";
  return "info";
}

// ── Monetary formatting ──────────────────────────────────────────────
function formatMoney(val: unknown): string {
  if (val == null) return "—";
  const n = Number(val);
  if (isNaN(n)) return String(val);
  const prefix = n > 0 ? "+" : n < 0 ? "−" : "";
  return `${prefix}$${Math.abs(n).toFixed(2)}`;
}

function formatFieldValue(key: string, val: unknown): string {
  if (val == null) return "—";
  // Money fields
  const moneyKeys = ["stake", "profit", "balance", "payout", "loss_amount", "profit_amount",
    "balance_current", "balance_start", "balance_end", "balance_available",
    "stake_executed", "stake_pre", "stake_final", "stake_needed_for_target",
    "stake_required", "stake_soros", "stake_base", "stake_next",
    "profit_target", "profit_current", "profit_final", "profit_missing",
    "profit_peak", "profit_floor", "profit_last_win",
    "stop_loss", "stop_remaining", "loss_total", "loss_total_sequence",
    "losses_accumulated", "losses_recovered", "impact_amount",
    "recovery_target_total", "recovered_so_far", "recovery_total", "extra_profit_profile",
    "blindado_trigger_value", "blindado_protect_value", "max_drawdown",
    "saldo_inicial", "saldo_atual", "lucro_atual", "lucro_maximo",
    "valor_recuperar", "blindado_valor"];
  if (moneyKeys.includes(key)) return formatMoney(val);
  // Percentage fields
  const pctKeys = ["payout_primary_pct", "payout_recovery_pct", "blindado_trigger_pct", "blindado_protect_pct", "signal_confidence_pct", "winrate_pct", "stop_ativar_pct", "stop_proteger_pct"];
  if (pctKeys.includes(key)) return `${val}%`;
  // Boolean fields
  if (typeof val === "boolean") return val ? "Sim" : "Não";
  // Number fields
  if (typeof val === "number") return val % 1 === 0 ? String(val) : val.toFixed(2);
  return String(val);
}

// Field display name mapping
const fieldLabels: Record<string, string> = {
  stake: "Stake", profit: "Lucro", balance: "Saldo", payout: "Payout",
  stake_executed: "Stake", stake_final: "Stake Final", stake_pre: "Stake Pré",
  stake_needed_for_target: "Stake p/ Meta", stake_required: "Stake Necessária",
  stake_base: "Stake Base", stake_soros: "Stake Soros", stake_next: "Próx Stake",
  profit_current: "Lucro Atual", profit_target: "Meta", profit_final: "Lucro Final",
  profit_missing: "Falta p/ Meta", profit_peak: "Pico", profit_floor: "Piso",
  balance_current: "Saldo Atual", balance_start: "Saldo Inicial",
  balance_end: "Saldo Final", balance_available: "Saldo Disponível",
  stop_loss: "Stop Loss", stop_remaining: "Stop Restante",
  loss_total: "Perda Total", losses_accumulated: "Perdas Acum.",
  mg_level: "Nível MG", direction: "Direção", contract_id: "Contrato",
  contract_selected: "Contrato", contract_current: "Contrato Atual",
  filter_name: "Filtro", filter_value: "Valor", filter_threshold: "Threshold",
  payout_decimal: "Payout", signal_confidence_pct: "Confiança",
  trade_mode: "Modo", analysis_active: "Análise", risk_profile: "Perfil Risco",
  session_duration: "Duração", ops_total: "Operações", wins_total: "Wins",
  losses_total: "Losses", winrate_pct: "Win Rate", max_drawdown: "Max Drawdown",
  max_loss_streak: "Max Loss Streak", recovery_activations: "Ativ. Recuperação",
  pause_count: "Pausas", soros_armed: "Soros Armado", soros_reset_reason: "Motivo Reset",
  mode_prev: "Modo Anterior", mode_new: "Novo Modo", mode_change_reason: "Motivo",
  contract_prev: "Contrato Anterior", contract_new: "Novo Contrato",
  recovery_status: "Status", recovery_target_total: "Alvo Recuperação",
  recovered_so_far: "Recuperado", recovery_total: "Total Recuperado",
  extra_profit_profile: "Lucro Extra", losses_recovered: "Perdas Recuperadas",
  blindado_status: "Status Blindado", blindado_trigger_value: "Ativação",
  blindado_protect_value: "Proteção",
  cooldown_status: "Cooldown", pause_status: "Pausa", profit_target_status: "Meta",
  stoploss_status: "Stop Loss", blindado_floor_status: "Piso Blindado",
  error_type: "Tipo Erro", attempt: "Tentativa", max_attempts: "Max Tentativas",
  critical_error_reason: "Motivo", impact_amount: "Impacto",
  reason: "Motivo", block_reason: "Motivo Bloqueio", raw_stake: "Stake Bruta",
  latency_ms: "Latência", error_code: "Código Erro",
  loss_streak_total: "Loss Streak", loss_streak_primary: "Loss Principal",
  ticks_collected: "Ticks Coletados", min_ticks_required: "Ticks Necessários",
  consecutive_wins: "Wins Consec.", pause_seconds: "Duração Pausa",
  symbol: "Mercado", phase: "Fase", mode: "Modo", contract: "Contrato",
};

// Keys to skip in field rendering (already shown in context, redundant, or audit-only)
const skipKeys = new Set(["session_id", "timestamp", "user_id"]);
// Audit-only keys: never shown in public monitor view
const auditOnlyKeys = new Set([
  "reason_internal", "operator", "expected_value", "observed_value",
  "window_size", "frequency", "decision", "digit_prediction",
  "effectiveConfig", "filterOrder", "suggestedDirection", "suggestedDigit",
]);

// ── Normalizer ───────────────────────────────────────────────────────
function normalizeLog(raw: any): NormalizedLogEntry {
  // Already normalized
  if (raw._normalized) return raw as NormalizedLogEntry;

  // Legacy/mock format: has `type` and `fields` but no `event_type`
  if (!raw.event_type && raw.type && Array.isArray(raw.fields)) {
    const legacyTypeMap: Record<string, EventMeta> = {
      session_start: { color: "teal", code: "01" },
      session_end: { color: "teal", code: "SES" },
      filter_block: { color: "amber", code: "04" },
      filter_pass: { color: "blue", code: "FLT" },
      win: { color: "green", code: "06W" },
      loss: { color: "red", code: "06L" },
      stop_gain: { color: "green", code: "19" },
      stop_loss: { color: "red", code: "18" },
      stop_blindado: { color: "amber", code: "17" },
      recovery_start: { color: "purple", code: "11" },
      recovery_progress: { color: "purple", code: "11" },
      recovery_done: { color: "purple", code: "13" },
      mode_change: { color: "teal", code: "09" },
      delay_active: { color: "amber", code: "DLY" },
      pause_tecnica: { color: "teal", code: "PSE" },
      contract_confirmed: { color: "blue", code: "BUY" },
      entry_calculated: { color: "blue", code: "05" },
      stake_resolved: { color: "blue", code: "STK" },
      info: { color: "slate", code: "LOG" },
    };
    const lm = legacyTypeMap[raw.type] || defaultEventMeta;
    return {
      id: raw.id,
      code: raw.code || lm.code,
      timestamp: raw.timestamp || "",
      colorCategory: lm.color,
      severity: "info",
      title: raw.title || "",
      message: "",
      action: null,
      fields: raw.fields,
    };
  }

  const eventType = raw.event_type || "info";
  let meta = eventTypeMap[eventType] || defaultEventMeta;
  const severity = resolveSeverity(raw.severity, eventType);

  // Dynamic color for trade_result based on outcome in metadata
  if (eventType === "trade_result") {
    const md = (raw.metadata && typeof raw.metadata === "object") ? raw.metadata : {} as Record<string, unknown>;
    const d = (md.data && typeof md.data === "object") ? md.data as Record<string, unknown> : {};
    const outcome = d.outcome || raw.severity;
    meta = outcome === "win" || raw.severity === "info"
      ? { color: "green", code: "06" }
      : { color: "red", code: "06" };
  }

  // Extract structured metadata
  const metadata = (raw.metadata && typeof raw.metadata === "object") ? raw.metadata : {};
  const context = (metadata.context && typeof metadata.context === "object") ? metadata.context : {};
  const data = (metadata.data && typeof metadata.data === "object") ? metadata.data : {};
  const actionFromMeta = typeof metadata.action === "string" ? metadata.action : null;

  // Build fields from structured data first, then top-level columns as fallback
  const fields: LogFieldEntry[] = [];
  const addedKeys = new Set<string>();

  // Phase/mode/contract from context (show as context line)
  if (context.phase && !addedKeys.has("phase")) {
    fields.push({ key: fieldLabels["phase"] || "phase", value: String(context.phase) });
    addedKeys.add("phase");
  }
  if (context.mode && !addedKeys.has("mode")) {
    fields.push({ key: fieldLabels["mode"] || "mode", value: String(context.mode) });
    addedKeys.add("mode");
  }
  if (context.contract && !addedKeys.has("contract")) {
    fields.push({ key: fieldLabels["contract"] || "contract", value: String(context.contract) });
    addedKeys.add("contract");
  }

  // Structured data fields (skip audit-only keys for public view)
  for (const [k, v] of Object.entries(data)) {
    if (skipKeys.has(k) || addedKeys.has(k) || auditOnlyKeys.has(k)) continue;
    if (v == null) continue;
    // Skip nested objects
    if (typeof v === "object") continue;
    const label = fieldLabels[k] || k;
    fields.push({ key: label, value: formatFieldValue(k, v) });
    addedKeys.add(k);
  }

  // Fallback: top-level columns from engine_logs table
  if (raw.stake != null && !addedKeys.has("stake")) {
    fields.push({ key: "Stake", value: formatMoney(raw.stake) });
    addedKeys.add("stake");
  }
  if (raw.payout != null && !addedKeys.has("payout")) {
    fields.push({ key: "Payout", value: formatMoney(raw.payout) });
    addedKeys.add("payout");
  }
  if (raw.profit != null && !addedKeys.has("profit")) {
    fields.push({ key: "Lucro", value: formatMoney(raw.profit) });
    addedKeys.add("profit");
  }
  if (raw.phase && !addedKeys.has("phase")) {
    fields.push({ key: "Fase", value: raw.phase });
    addedKeys.add("phase");
  }
  if (raw.symbol && !addedKeys.has("symbol")) {
    fields.push({ key: "Mercado", value: raw.symbol });
    addedKeys.add("symbol");
  }
  if (raw.contract_id && !addedKeys.has("contract_id")) {
    fields.push({ key: "Contrato", value: raw.contract_id });
    addedKeys.add("contract_id");
  }

  // Fallback: flat metadata keys that aren't nested objects (legacy logs)
  for (const [k, v] of Object.entries(metadata)) {
    if (["context", "data", "action"].includes(k)) continue;
    if (skipKeys.has(k) || addedKeys.has(k)) continue;
    if (v == null || typeof v === "object") continue;
    const label = fieldLabels[k] || k;
    fields.push({ key: label, value: formatFieldValue(k, v) });
    addedKeys.add(k);
  }

  const ts = raw.created_at
    ? new Date(raw.created_at).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", second: "2-digit" })
    : "";

  // Severity can also override color for errors
  let colorCategory = meta.color;
  if (severity === "error" && colorCategory !== "red") colorCategory = "red";

  return {
    id: raw.id || String(Math.random()),
    code: meta.code,
    timestamp: ts,
    colorCategory,
    severity,
    title: raw.title || eventType,
    message: raw.message || "",
    action: actionFromMeta,
    fields,
  };
}

// ── Component ────────────────────────────────────────────────────────
export function MonitorLogs({ logs, sessionId, loading, error, strategyName, sessionType }: MonitorLogsProps) {
  const [sortOrder, setSortOrder] = useState<"recent" | "oldest">("recent");
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());

  if (loading) {
    return (
      <div className="h-full flex items-center justify-center">
        <div className="text-center space-y-1">
          <p className="text-[11px] text-muted-foreground font-mono tracking-wider">CARREGANDO REGISTROS...</p>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="h-full flex items-center justify-center">
        <div className="text-center space-y-1">
          <p className="text-[11px] text-destructive font-mono tracking-wider">ERRO AO CARREGAR REGISTROS</p>
          <p className="text-[10px] text-muted-foreground/50 font-mono">Não foi possível carregar os logs da sessão.</p>
        </div>
      </div>
    );
  }

  const normalizedLogs: NormalizedLogEntry[] = (logs && logs.length > 0 ? logs : []).map((log: any) => {
    try {
      return normalizeLog(log);
    } catch {
      return {
        id: log.id || String(Math.random()),
        code: "ERR",
        timestamp: "",
        colorCategory: "slate" as LogColorCategory,
        severity: "info" as LogSeverity,
        title: "Log não interpretado",
        message: JSON.stringify(log).slice(0, 200),
        action: null,
        fields: [],
      };
    }
  });

  // Sort by event_index (dedicated column) for deterministic ordering, fallback to created_at
  const sortedLogs = [...normalizedLogs].sort((a, b) => {
    const rawA = logs.find((l: any) => (l.id || "") === a.id);
    const rawB = logs.find((l: any) => (l.id || "") === b.id);
    const idxA = rawA?.event_index ?? null;
    const idxB = rawB?.event_index ?? null;

    let cmp = 0;
    if (idxA != null && idxB != null) {
      cmp = idxA - idxB;
    } else {
      // Fallback to created_at
      const tA = rawA?.created_at ?? a.timestamp ?? "";
      const tB = rawB?.created_at ?? b.timestamp ?? "";
      cmp = tA < tB ? -1 : tA > tB ? 1 : 0;
    }
    return sortOrder === "recent" ? -cmp : cmp;
  });

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  /** Strip audit-only fields from filter metadata for public export */
  const stripAuditFields = (metadata: any): any => {
    if (!metadata?.data?.filters) return metadata;
    const cleaned = { ...metadata, data: { ...metadata.data } };
    cleaned.data.filters = (metadata.data.filters as any[]).map((f: any) => {
      const pub: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(f)) {
        if (!auditOnlyKeys.has(k)) pub[k] = v;
      }
      return pub;
    });
    return cleaned;
  };

  const handleExport = (mode: "public" | "admin" = "public") => {
    const exportData = logs.map((log: any) => ({
      id: log.id,
      event_type: log.event_type,
      severity: log.severity,
      title: log.title,
      message: log.message,
      metadata: mode === "admin" ? log.metadata : stripAuditFields(log.metadata),
      created_at: log.created_at,
    }));
    const text = JSON.stringify(exportData, null, 2);
    const blob = new Blob([text], { type: "application/json" });
    const url = URL.createObjectURL(blob);

    // Official Zenix export format
    const categoryMap: Record<string, string> = {
      strategy: "IA",
      agent: "AGENTE",
      copy: "COPY",
      signal: "SINAIS",
    };
    const categoria = categoryMap[sessionType || "strategy"] || "IA";
    const nome = (strategyName || "Estrategia").replace(/[^a-zA-Z0-9À-ÿ _-]/g, "");
    const now = new Date();
    const dataHora = now.toLocaleString("pt-BR", {
      day: "2-digit", month: "2-digit", year: "numeric",
      hour: "2-digit", minute: "2-digit", second: "2-digit",
    }).replace(/[/:]/g, "-").replace(", ", "_");
    const suffix = mode === "admin" ? "_AUDIT" : "";
    const filename = `[Zenix][${categoria}][${nome}][${dataHora}]${suffix}.json`;

    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="h-full flex flex-col" style={{ fontFamily: "'JetBrains Mono', monospace" }}>
      {/* ── HEADER ─────────────────────────────────────────────── */}
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-3">
          <div className="px-2 py-0.5 bg-emerald-900/40 border border-emerald-700/30 rounded text-[10px] font-semibold text-emerald-400 tracking-widest uppercase">
            EXECUTION LOG
          </div>
          <div>
            <span className="text-xs font-semibold text-foreground">Zenix — Registro de Execução</span>
            <span className="text-[10px] text-muted-foreground ml-2">
              Sessão {sessionId.slice(0, 8)}
            </span>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          <Button
            variant="ghost"
            size="sm"
            className="h-6 px-2 text-[10px] text-muted-foreground hover:text-foreground font-mono"
            onClick={() => setSortOrder(sortOrder === "recent" ? "oldest" : "recent")}
          >
            <ArrowDownUp className="w-3 h-3 mr-1" />
            {sortOrder === "recent" ? "Recente" : "Antigo"}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="h-6 px-2 text-[10px] text-muted-foreground hover:text-foreground font-mono"
            onClick={() => handleExport("public")}
          >
            <Download className="w-3 h-3 mr-1" />
            Export
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="h-6 px-2 text-[10px] text-muted-foreground/50 hover:text-foreground font-mono"
            onClick={() => handleExport("admin")}
            title="Exportação administrativa com dados técnicos completos"
          >
            <Download className="w-3 h-3 mr-1" />
            Audit
          </Button>
        </div>
      </div>

      {/* Legend removed — clean log view */}

      {/* ── LOGS LIST ──────────────────────────────────────────── */}
      <ScrollArea className="flex-1">
        {sortedLogs.length === 0 ? (
          <div className="flex items-center justify-center py-16">
            <div className="text-center space-y-1">
              <p className="text-[11px] text-muted-foreground font-mono tracking-wider">
                NENHUM REGISTRO DE EXECUÇÃO
              </p>
              <p className="text-[10px] text-muted-foreground/50 font-mono">
                Aguardando atividade da engine...
              </p>
            </div>
          </div>
        ) : (
          <div className="space-y-0.5">
            {sortedLogs.map((log) => (
              <LogRow
                key={log.id}
                log={log}
                expanded={expandedIds.has(log.id)}
                onToggle={() => toggleExpand(log.id)}
              />
            ))}
          </div>
        )}
      </ScrollArea>
    </div>
  );
}

// ── Log row component ────────────────────────────────────────────────
function LogRow({ log, expanded, onToggle }: { log: NormalizedLogEntry; expanded: boolean; onToggle: () => void }) {
  const c = categoryColors[log.colorCategory];
  const SeverityIcon = severityIcons[log.severity];
  const hasDetails = log.fields.length > 0 || log.message || log.action;

  return (
    <div
      className={`${c.bg} border ${c.border} rounded px-3 py-2 transition-colors hover:brightness-110 cursor-pointer`}
      onClick={onToggle}
    >
      {/* Row header */}
      <div className="flex items-center gap-2">
        {/* Severity icon */}
        <SeverityIcon className={`w-3 h-3 flex-shrink-0 ${
          log.severity === "error" ? "text-red-400" :
          log.severity === "warning" ? "text-amber-400" :
          "text-muted-foreground/50"
        }`} />
        {/* Code badge */}
        <span className={`px-1.5 py-px rounded text-[9px] font-bold tracking-wider ${c.badge}`}>
          {log.code}
        </span>
        {/* Timestamp */}
        <span className="text-[10px] text-muted-foreground/70 tabular-nums">{log.timestamp}</span>
        {/* Title */}
        <span className={`text-[11px] font-semibold ${c.text} flex-1 truncate`}>{log.title}</span>
        {/* Expand indicator */}
        {hasDetails && (
          expanded
            ? <ChevronDown className="w-3 h-3 text-muted-foreground/40 flex-shrink-0" />
            : <ChevronRight className="w-3 h-3 text-muted-foreground/40 flex-shrink-0" />
        )}
      </div>

      {/* Inline key fields (always visible, max 4) */}
      {log.fields.length > 0 && !expanded && (
        <div className="flex flex-wrap gap-x-3 gap-y-0.5 mt-1.5 ml-5">
          {log.fields.slice(0, 4).map((f, i) => (
            <span key={i} className="text-[10px]">
              <span className="text-muted-foreground/50">{f.key}:</span>{" "}
              <span className="text-foreground/80 font-medium">{f.value}</span>
            </span>
          ))}
          {log.fields.length > 4 && (
            <span className="text-[9px] text-muted-foreground/40">+{log.fields.length - 4}</span>
          )}
        </div>
      )}

      {/* Expanded details */}
      {expanded && hasDetails && (
        <div className="mt-2 ml-5 space-y-1.5 border-t border-white/[0.04] pt-2">
          {/* Message */}
          {log.message && (
            <p className="text-[10px] text-foreground/70 whitespace-pre-wrap leading-relaxed">{log.message}</p>
          )}

          {/* All fields */}
          {log.fields.length > 0 && (
            <div className="grid grid-cols-2 gap-x-4 gap-y-0.5">
              {log.fields.map((f, i) => (
                <div key={i} className="text-[10px] flex gap-1">
                  <span className="text-muted-foreground/60 min-w-[80px]">{f.key}:</span>
                  <span className="text-foreground/80 font-medium">{f.value}</span>
                </div>
              ))}
            </div>
          )}

          {/* Action */}
          {log.action && (
            <div className="flex items-center gap-1.5 mt-1">
              <Zap className="w-3 h-3 text-amber-400/60 flex-shrink-0" />
              <span className="text-[10px] text-amber-300/80 italic">{log.action}</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
