import {
  Smile, Zap, Target, TrendingUp, Shield, Brain, Star, Flame, Gem, Crown,
  Rocket, Heart, Eye, Lock, Cpu, Activity, BarChart3, Crosshair, Gauge,
  Lightbulb, Radar, Sparkles, Swords, Trophy, Waypoints, Workflow,
} from "lucide-react";

const icons = [
  Smile, Zap, Target, TrendingUp, Shield, Brain, Star, Flame, Gem, Crown,
  Rocket, Heart, Eye, Lock, Cpu, Activity, BarChart3, Crosshair, Gauge,
  Lightbulb, Radar, Sparkles, Swords, Trophy, Waypoints, Workflow,
];

interface MonitorHeaderProps {
  strategyName: string;
  strategyIcon: number;
  statusText: string;
  accountId: string;
  capital: number;
  resultado: number;
  resultadoPct: number;
  totalTrades: number;
  totalWins: number;
  totalLosses: number;
  winRate: number;
  elapsedTime: string;
  currency: string;
  isRunning: boolean;
  /** Worker liveness indicator based on last_tick_at */
  workerLiveness?: "alive" | "degraded" | "dead" | "unknown";
}

export function MonitorHeader({
  strategyName,
  strategyIcon,
  statusText,
  accountId,
  capital,
  resultado,
  resultadoPct,
  totalTrades,
  totalWins,
  totalLosses,
  winRate,
  elapsedTime,
  currency,
  isRunning,
  workerLiveness = "unknown",
}: MonitorHeaderProps) {
  const Icon = icons[strategyIcon] || Cpu;
  const isPositive = resultado >= 0;
  const currSymbol = currency === "USD" ? "$" : currency;

  // Liveness dot color
  const livenessDot =
    workerLiveness === "alive" ? "bg-primary animate-pulse" :
    workerLiveness === "degraded" ? "bg-amber-400 animate-pulse" :
    workerLiveness === "dead" ? "bg-destructive animate-pulse" :
    isRunning ? "bg-primary animate-pulse" : "bg-muted-foreground";

  return (
    <div className="bg-card border-b border-border px-6 py-4">
      <div className="flex items-center justify-between">
        {/* Left: Strategy info */}
        <div className="flex items-center gap-4">
          <div className="w-12 h-12 rounded-full bg-primary/10 border border-primary/30 flex items-center justify-center">
            <Icon className="w-5 h-5 text-primary" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className={`w-2 h-2 rounded-full ${livenessDot}`} />
              <h2 className="text-sm font-semibold text-primary uppercase tracking-wide">
                {strategyName}
              </h2>
            </div>
            <p className="text-xs text-muted-foreground mt-0.5">{statusText}</p>
            <p className="text-[10px] text-muted-foreground/60">{accountId}</p>
          </div>
        </div>

        {/* Center: Stats */}
        <div className="flex items-center gap-10">
          {/* Capital */}
          <div className="text-center">
            <p className="text-[10px] text-muted-foreground uppercase tracking-wider">Capital</p>
            <p className="text-xl font-bold text-foreground mt-0.5">
              {currSymbol}{capital.toLocaleString("pt-BR", { minimumFractionDigits: 2 })}
            </p>
          </div>

          {/* Resultado */}
          <div className="text-center">
            <p className="text-[10px] text-muted-foreground uppercase tracking-wider">Resultado</p>
            <div className="flex items-baseline gap-2 mt-0.5">
              <p className={`text-xl font-bold ${isPositive ? "text-primary" : "text-destructive"}`}>
                {isPositive ? "+" : "-"}{currSymbol}{Math.abs(resultado).toLocaleString("pt-BR", { minimumFractionDigits: 2 })}
              </p>
              <span className={`text-xs ${isPositive ? "text-primary" : "text-destructive"}`}>
                {isPositive ? "+" : ""}{resultadoPct.toFixed(2)}%
              </span>
            </div>
          </div>

          {/* Operações */}
          <div className="text-center">
            <p className="text-[10px] text-muted-foreground uppercase tracking-wider">Operações</p>
            <div className="flex items-center gap-3 mt-0.5">
              <div className="text-center">
                <p className="text-lg font-bold text-foreground">{totalTrades}</p>
                <p className="text-[9px] text-muted-foreground">Total</p>
              </div>
              <span className="text-border">:</span>
              <div className="text-center">
                <p className="text-lg font-bold text-primary">{totalWins}</p>
                <p className="text-[9px] text-muted-foreground">Win</p>
              </div>
              <span className="text-border">:</span>
              <div className="text-center">
                <p className="text-lg font-bold text-destructive">{totalLosses}</p>
                <p className="text-[9px] text-muted-foreground">Loss</p>
              </div>
              <span className="text-border">:</span>
              <div className="text-center">
                <p className="text-lg font-bold text-foreground">{winRate}%</p>
                <p className="text-[9px] text-muted-foreground">WR</p>
              </div>
            </div>
          </div>
        </div>

        {/* Right: Elapsed time */}
        <div className="text-center">
          <p className="text-[10px] text-muted-foreground uppercase tracking-wider">Tempo de Execução</p>
          <p className="text-2xl font-mono font-bold text-foreground mt-1 tracking-widest">
            {elapsedTime}
          </p>
        </div>
      </div>
    </div>
  );
}
