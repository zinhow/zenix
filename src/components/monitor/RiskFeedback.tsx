import { useMemo } from "react";
import { Shield, AlertTriangle, ShieldAlert, ShieldX, Activity } from "lucide-react";
import { evaluateRiskScore, type RiskScoreInput, type RiskLevel } from "@/lib/riskScore";

// ─── Visual config per level ──────────────────────────────

const LEVEL_CONFIG: Record<RiskLevel, {
  icon: typeof Shield;
  colorClass: string;
  barClass: string;
  bgClass: string;
  borderClass: string;
}> = {
  low: {
    icon: Shield,
    colorClass: "text-primary",
    barClass: "bg-primary",
    bgClass: "bg-primary/5",
    borderClass: "border-primary/20",
  },
  medium: {
    icon: AlertTriangle,
    colorClass: "text-amber-400",
    barClass: "bg-amber-400",
    bgClass: "bg-amber-400/5",
    borderClass: "border-amber-400/20",
  },
  high: {
    icon: ShieldAlert,
    colorClass: "text-orange-400",
    barClass: "bg-orange-400",
    bgClass: "bg-orange-400/5",
    borderClass: "border-orange-400/20",
  },
  critical: {
    icon: ShieldX,
    colorClass: "text-destructive",
    barClass: "bg-destructive",
    bgClass: "bg-destructive/5",
    borderClass: "border-destructive/20",
  },
};

interface RiskFeedbackProps {
  session: {
    saldo_atual: number;
    saldo_inicial: number;
    em_recuperacao: boolean;
    total_trades: number;
    total_losses: number;
  } | null;
  strategy: {
    perfil_risco: string;
  } | null;
  /** Warnings from engine logs (event_type = risk_warning) */
  activeWarnings?: string[];
  /** Hard stops from engine logs (event_type = risk_stop/risk_pause) */
  activeHardStops?: string[];
}

export function RiskFeedback({ session, strategy, activeWarnings = [], activeHardStops = [] }: RiskFeedbackProps) {
  const result = useMemo(() => {
    if (!session) return null;

    const input: RiskScoreInput = {
      saldoAtual: session.saldo_atual ?? 0,
      saldoInicial: session.saldo_inicial ?? 0,
      lossAcumulado: Math.max(0, (session.saldo_inicial ?? 0) - (session.saldo_atual ?? 0)),
      consecutiveLosses: 0, // We derive from trades if needed; for now approximation
      emRecuperacao: session.em_recuperacao ?? false,
      exposureAtual: 0,
      perfilRisco: strategy?.perfil_risco ?? "moderado",
      totalTrades: session.total_trades ?? 0,
      totalLosses: session.total_losses ?? 0,
    };

    return evaluateRiskScore(input);
  }, [session, strategy]);

  if (!result || !session) return null;

  const config = LEVEL_CONFIG[result.level];
  const Icon = config.icon;

  return (
    <div className={`border ${config.borderClass} ${config.bgClass} rounded-lg p-4 space-y-3`}>
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Icon className={`w-4 h-4 ${config.colorClass}`} />
          <span className="text-xs font-semibold text-foreground">Risk Score</span>
        </div>
        <span className={`text-lg font-bold font-mono ${config.colorClass}`}>
          {result.score}
        </span>
      </div>

      {/* Bar */}
      <div className="relative h-1.5 w-full rounded-full bg-secondary overflow-hidden">
        <div
          className={`absolute inset-y-0 left-0 rounded-full transition-all duration-500 ${config.barClass}`}
          style={{ width: `${result.score}%` }}
        />
      </div>

      {/* Level label */}
      <div className="flex items-center justify-between">
        <span className={`text-[10px] font-bold uppercase tracking-wider ${config.colorClass}`}>
          {result.label}
        </span>
        <span className="text-[10px] text-muted-foreground">
          {strategy?.perfil_risco?.toUpperCase() ?? "MODERADO"}
        </span>
      </div>

      {/* Factors */}
      {result.factors.length > 0 && (
        <div className="space-y-1.5 pt-1 border-t border-border">
          {result.factors.map((f) => (
            <div key={f.id} className="flex items-center justify-between">
              <span className="text-[10px] text-muted-foreground">{f.label}</span>
              <span className={`text-[10px] font-mono font-bold ${
                f.weight >= 15 ? "text-destructive" :
                f.weight >= 8 ? "text-amber-400" :
                "text-muted-foreground"
              }`}>
                +{f.weight}
              </span>
            </div>
          ))}
        </div>
      )}

      {/* Active warnings */}
      {activeWarnings.length > 0 && (
        <div className="space-y-1 pt-1 border-t border-border">
          <div className="flex items-center gap-1.5">
            <Activity className="w-3 h-3 text-amber-400" />
            <span className="text-[10px] font-semibold text-amber-400">Warnings ativos</span>
          </div>
          {activeWarnings.slice(0, 3).map((w, i) => (
            <p key={i} className="text-[10px] text-muted-foreground pl-4">{w}</p>
          ))}
        </div>
      )}

      {/* Hard stops */}
      {activeHardStops.length > 0 && (
        <div className="space-y-1 pt-1 border-t border-border">
          <div className="flex items-center gap-1.5">
            <ShieldX className="w-3 h-3 text-destructive" />
            <span className="text-[10px] font-semibold text-destructive">Hard stops</span>
          </div>
          {activeHardStops.slice(0, 3).map((h, i) => (
            <p key={i} className="text-[10px] text-muted-foreground pl-4">{h}</p>
          ))}
        </div>
      )}
    </div>
  );
}
