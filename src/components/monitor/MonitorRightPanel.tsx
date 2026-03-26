import {
  Smile, Zap, Target, TrendingUp, Shield, Brain, Star, Flame, Gem, Crown,
  Rocket, Heart, Eye, Lock, Cpu, Activity, BarChart3, Crosshair, Gauge,
  Lightbulb, Radar, Sparkles, Swords, Trophy, Waypoints, Workflow,
  Square, ShieldCheck, AlertTriangle, Loader2, RotateCcw,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { RiskFeedback } from "./RiskFeedback";
import { Skeleton } from "@/components/ui/skeleton";

const icons = [
  Smile, Zap, Target, TrendingUp, Shield, Brain, Star, Flame, Gem, Crown,
  Rocket, Heart, Eye, Lock, Cpu, Activity, BarChart3, Crosshair, Gauge,
  Lightbulb, Radar, Sparkles, Swords, Trophy, Waypoints, Workflow,
];

const riskLabels: Record<string, string> = {
  fixo: "FIXO",
  conservador: "CONSERVADOR",
  moderado: "MODERADO",
  agressivo: "AGRESSIVO",
};

const modeLabels: Record<string, string> = {
  veloz: "VELOZ",
  normal: "NORMAL",
  preciso: "PRECISO",
};

interface MonitorRightPanelProps {
  strategy: {
    nome: string;
    descricao?: string;
    icon_index: number;
    modo_negociacao: string;
    perfil_risco: string;
    valor_entrada: number;
    alvo_lucro: number;
    limite_perda: number;
    stop_blindado: boolean;
  } | null;
  strategyError?: boolean;
  stopping?: boolean;
  session: {
    status: string;
    blindado_ativo: boolean;
    saldo_atual: number;
    saldo_inicial: number;
    em_recuperacao: boolean;
    total_trades: number;
    total_losses: number;
  } | null;
  currency: string;
  onStop: () => void;
  isEnded?: boolean;
  onShowEndedModal?: () => void;
  activeWarnings?: string[];
  activeHardStops?: string[];
}

function LoadingField({ label }: { label: string }) {
  return (
    <div className="flex items-center justify-between">
      <span className="text-xs text-muted-foreground">{label}</span>
      <Skeleton className="h-4 w-16" />
    </div>
  );
}

export function MonitorRightPanel({ strategy, strategyError, stopping, session, currency, onStop, isEnded, onShowEndedModal, activeWarnings, activeHardStops }: MonitorRightPanelProps) {
  const isLoading = !strategy && !strategyError;
  const isRunning = session?.status === "running";
  const isPaused = session?.status === "paused";
  const blindadoAtivo = session?.blindado_ativo || false;
  const currSymbol = currency === "USD" ? "$" : currency;

  return (
    <div className="w-80 border-l border-border flex flex-col bg-card">
      {/* Strategy info */}
      <div className="p-5 border-b border-border">
        {isLoading ? (
          <div className="flex items-center gap-3">
            <Skeleton className="w-10 h-10 rounded-full" />
            <div className="space-y-1.5">
              <Skeleton className="h-4 w-28" />
              <Skeleton className="h-3 w-20" />
            </div>
          </div>
        ) : strategyError ? (
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-destructive/10 border border-destructive/30 flex items-center justify-center">
              <AlertTriangle className="w-4 h-4 text-destructive" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-foreground">Erro</h3>
              <p className="text-[10px] text-muted-foreground mt-0.5">Estratégia indisponível</p>
            </div>
          </div>
        ) : (
          (() => {
            const Icon = icons[strategy!.icon_index] || Cpu;
            return (
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-full bg-primary/10 border border-primary/30 flex items-center justify-center">
                  <Icon className="w-4 h-4 text-primary" />
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-foreground">{strategy!.nome}</h3>
                  {strategy!.descricao && (
                    <p className="text-[10px] text-muted-foreground mt-0.5">{strategy!.descricao}</p>
                  )}
                </div>
              </div>
            );
          })()
        )}
      </div>

      {/* Params */}
      <div className="flex-1 overflow-auto p-5 space-y-4">
        {strategyError ? (
          <div className="flex flex-col items-center justify-center py-8 text-center space-y-2">
            <AlertTriangle className="w-6 h-6 text-destructive" />
            <p className="text-xs text-muted-foreground">
              Não foi possível carregar os parâmetros da estratégia.
            </p>
          </div>
        ) : isLoading ? (
          <>
            <LoadingField label="MODO" />
            <LoadingField label="GESTÃO" />
            <div className="border-t border-border pt-4 space-y-3">
              <LoadingField label="ENTRADA" />
              <LoadingField label="ALVO" />
              <LoadingField label="LIMITE" />
            </div>
            <div className="mt-4 border border-border rounded-lg px-4 py-3">
              <LoadingField label="Stoploss Blindado" />
            </div>
          </>
        ) : (
          <>
            {/* Modo */}
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <Zap className="w-3.5 h-3.5" />
                MODO
              </div>
              <span className="text-xs font-bold text-foreground">
                {modeLabels[strategy!.modo_negociacao] || strategy!.modo_negociacao?.toUpperCase() || "NORMAL"}
              </span>
            </div>

            {/* Gestão */}
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <TrendingUp className="w-3.5 h-3.5" />
                GESTÃO
              </div>
              <span className="text-xs font-bold text-foreground">
                {riskLabels[strategy!.perfil_risco] || strategy!.perfil_risco?.toUpperCase() || "FIXO"}
              </span>
            </div>

            <div className="border-t border-border pt-4 space-y-3">
              {/* Entrada */}
              <div className="flex items-center justify-between">
                <span className="text-xs text-muted-foreground">ENTRADA</span>
                <span className="text-xs font-bold text-foreground">
                  {currSymbol}{(strategy!.valor_entrada || 0).toFixed(2)}
                </span>
              </div>

              {/* Alvo */}
              <div className="flex items-center justify-between">
                <span className="text-xs text-muted-foreground">ALVO</span>
                <span className="text-xs font-bold text-primary">
                  {currSymbol}{(strategy!.alvo_lucro || 0).toFixed(2)}
                </span>
              </div>

              {/* Limite */}
              <div className="flex items-center justify-between">
                <span className="text-xs text-muted-foreground">LIMITE</span>
                <span className="text-xs font-bold text-destructive">
                  {currSymbol}{(strategy!.limite_perda || 0).toFixed(2)}
                </span>
              </div>
            </div>

            {/* Stoploss Blindado */}
            {strategy!.stop_blindado && (
              <div className="mt-4 border border-primary/30 bg-primary/5 rounded-lg px-4 py-3 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-primary" />
                  <span className="text-xs font-semibold text-foreground">Stoploss Blindado</span>
                </div>
                <span className={`text-xs font-bold ${blindadoAtivo ? "text-primary" : "text-muted-foreground"}`}>
                  {blindadoAtivo ? "ATIVO" : "INATIVO"}
                </span>
              </div>
            )}
          </>
        )}
      </div>

      {/* Risk Feedback */}
      <div className="px-5 pb-3">
        <RiskFeedback
          session={session}
          strategy={strategy}
          activeWarnings={activeWarnings}
          activeHardStops={activeHardStops}
        />
      </div>

      {/* Action buttons */}
      <div className="p-4 border-t border-border space-y-2">
        {isEnded ? (
          <>
            <Button
              onClick={onShowEndedModal}
              className="w-full h-10 bg-primary hover:bg-primary/90 text-primary-foreground font-bold text-sm gap-2"
            >
              <RotateCcw className="w-4 h-4" />
              Reiniciar IA
            </Button>
            <p className="text-[10px] text-center text-muted-foreground">
              Sessão encerrada — modo de análise
            </p>
          </>
        ) : (
          <>
            {/* Stop button */}
            <Button
              onClick={stopping ? undefined : onStop}
              disabled={stopping}
              variant="outline"
              className="w-full h-10 border-destructive/50 text-destructive hover:bg-destructive/10 font-bold text-sm gap-2 disabled:opacity-60"
            >
              {stopping ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Encerrando...
                </>
              ) : (
                <>
                  <Square className="w-4 h-4" />
                  Parar IA
                </>
              )}
            </Button>
          </>
        )}
      </div>
    </div>
  );
}
