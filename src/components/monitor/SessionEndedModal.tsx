import { useNavigate } from "react-router-dom";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { ShieldCheck, Target, TrendingDown, AlertTriangle, RotateCcw, Hand, History } from "lucide-react";

export type TerminationReason =
  | "stop_gain"
  | "stop_loss"
  | "stop_blindado"
  | "manual"
  | "error"
  | "unknown";

export type TerminationGroup = "operational" | "manual" | "error" | "unknown";

export function getTerminationGroup(reason: TerminationReason): TerminationGroup {
  if (reason === "stop_gain" || reason === "stop_loss" || reason === "stop_blindado") return "operational";
  if (reason === "manual") return "manual";
  if (reason === "error") return "error";
  return "unknown";
}

interface SessionEndedModalProps {
  open: boolean;
  reason: TerminationReason;
  strategyId: string;
  onClose: () => void;
  onRestart: () => Promise<void>;
  /** Session financial data for display */
  lucroAtual?: number | null;
  saldoAtual?: number | null;
  lucroMaximo?: number | null;
}

function money(v: number | null | undefined): string {
  if (v == null) return "N/A";
  return `$${Math.abs(v).toFixed(2)}`;
}

function signedMoney(v: number | null | undefined): string {
  if (v == null) return "N/A";
  if (v >= 0) return `+$${v.toFixed(2)}`;
  return `-$${Math.abs(v).toFixed(2)}`;
}

const reasonConfig: Record<TerminationReason, { icon: typeof Target; title: string; description: string }> = {
  stop_gain: {
    icon: Target,
    title: "Meta de Lucro Atingida",
    description: "A sessão foi encerrada porque a meta de lucro configurada foi alcançada com sucesso.",
  },
  stop_loss: {
    icon: TrendingDown,
    title: "Stop Loss Atingido",
    description: "A sessão foi encerrada porque o limite de perda configurado foi atingido.",
  },
  stop_blindado: {
    icon: ShieldCheck,
    title: "Stop Blindado Atingido",
    description: "A sessão foi encerrada pelo Stop Blindado para proteger seus ganhos acumulados.",
  },
  manual: {
    icon: Hand,
    title: "Sessão encerrada manualmente",
    description: "A sessão foi encerrada por solicitação do usuário.",
  },
  error: {
    icon: AlertTriangle,
    title: "Sessão encerrada por erro",
    description: "A sessão foi encerrada devido a um erro no motor de execução.",
  },
  unknown: {
    icon: AlertTriangle,
    title: "Sessão encerrada",
    description: "A sessão foi encerrada. Você pode analisar os resultados no monitor.",
  },
};

export function SessionEndedModal({ open, reason, strategyId, onClose, onRestart, lucroAtual, saldoAtual, lucroMaximo }: SessionEndedModalProps) {
  const navigate = useNavigate();
  const config = reasonConfig[reason] || reasonConfig.unknown;
  const Icon = config.icon;
  const group = getTerminationGroup(reason);

  const handleRestart = async () => {
    // Simply delegate to parent — no error fallback needed since
    // onRestart now only navigates (no backend calls).
    await onRestart();
  };

  // ── Color scheme per reason ──
  const isGain = reason === "stop_gain";
  const isLoss = reason === "stop_loss" || reason === "error";
  const isBlindado = reason === "stop_blindado";

  const iconContainerClass = isGain
    ? "bg-emerald-500/10 border border-emerald-500/30"
    : isBlindado
    ? "bg-amber-500/10 border border-amber-500/30"
    : isLoss
    ? "bg-red-500/10 border border-red-500/30"
    : "bg-muted border border-border";

  const iconClass = isGain
    ? "text-emerald-500"
    : isBlindado
    ? "text-amber-500"
    : isLoss
    ? "text-red-500"
    : "text-muted-foreground";

  const valueHighlightClass = isGain
    ? "text-emerald-500"
    : isBlindado
    ? "text-amber-500"
    : isLoss
    ? "text-red-500"
    : "text-foreground";

  const groupLabel =
    group === "operational" ? "Encerramento por regra operacional" :
    group === "manual" ? "Encerramento manual" :
    group === "error" ? "Erro técnico" :
    "Sessão encerrada";

  // ── Financial summary ──
  const renderFinancialSummary = () => {
    if (reason === "stop_gain") {
      return (
        <div className="bg-emerald-500/5 border border-emerald-500/20 rounded-lg p-4 my-2 space-y-2">
          <div className="flex justify-between items-center">
            <span className="text-xs text-muted-foreground">Lucro Total</span>
            <span className={`text-sm font-bold ${valueHighlightClass}`}>
              {signedMoney(lucroAtual)}
            </span>
          </div>
          <div className="flex justify-between items-center">
            <span className="text-xs text-muted-foreground">Saldo Final</span>
            <span className="text-sm font-semibold text-foreground">
              {money(saldoAtual)}
            </span>
          </div>
        </div>
      );
    }

    if (reason === "stop_loss") {
      return (
        <div className="bg-red-500/5 border border-red-500/20 rounded-lg p-4 my-2 space-y-2">
          <div className="flex justify-between items-center">
            <span className="text-xs text-muted-foreground">Perda Total</span>
            <span className={`text-sm font-bold ${valueHighlightClass}`}>
              {signedMoney(lucroAtual)}
            </span>
          </div>
          <div className="flex justify-between items-center">
            <span className="text-xs text-muted-foreground">Saldo Final</span>
            <span className="text-sm font-semibold text-foreground">
              {money(saldoAtual)}
            </span>
          </div>
        </div>
      );
    }

    if (reason === "stop_blindado") {
      return (
        <div className="bg-amber-500/5 border border-amber-500/20 rounded-lg p-4 my-2 space-y-2">
          <div className="flex justify-between items-center">
            <span className="text-xs text-muted-foreground">Lucro Protegido</span>
            <span className={`text-sm font-bold ${valueHighlightClass}`}>
              {signedMoney(lucroAtual)}
            </span>
          </div>
          <div className="flex justify-between items-center">
            <span className="text-xs text-muted-foreground">Pico da Sessão</span>
            <span className="text-sm font-semibold text-foreground">
              {signedMoney(lucroMaximo)}
            </span>
          </div>
          <div className="flex justify-between items-center">
            <span className="text-xs text-muted-foreground">Saldo Final</span>
            <span className="text-sm font-semibold text-foreground">
              {money(saldoAtual)}
            </span>
          </div>
        </div>
      );
    }

    // manual, error, unknown — show basic summary if data available
    if (lucroAtual != null || saldoAtual != null) {
      return (
        <div className="bg-muted/30 border border-border rounded-lg p-4 my-2 space-y-2">
          {lucroAtual != null && (
            <div className="flex justify-between items-center">
              <span className="text-xs text-muted-foreground">Resultado</span>
              <span className={`text-sm font-bold ${(lucroAtual ?? 0) >= 0 ? "text-emerald-500" : "text-red-500"}`}>
                {signedMoney(lucroAtual)}
              </span>
            </div>
          )}
          {saldoAtual != null && (
            <div className="flex justify-between items-center">
              <span className="text-xs text-muted-foreground">Saldo Final</span>
              <span className="text-sm font-semibold text-foreground">
                {money(saldoAtual)}
              </span>
            </div>
          )}
        </div>
      );
    }

    return null;
  };

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v) onClose(); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader className="items-center text-center space-y-3">
          <div className={`w-14 h-14 rounded-full flex items-center justify-center ${iconContainerClass}`}>
            <Icon className={`w-6 h-6 ${iconClass}`} />
          </div>
          <p className="text-[10px] uppercase tracking-wider text-muted-foreground font-medium">
            {groupLabel}
          </p>
          <DialogTitle className="text-lg font-bold text-foreground">
            {config.title}
          </DialogTitle>
          <DialogDescription className="text-sm text-muted-foreground">
            {config.description}
          </DialogDescription>
        </DialogHeader>

        {renderFinancialSummary()}

        <DialogFooter className="flex flex-col gap-2 sm:flex-col">
          <Button
            onClick={handleRestart}
            className="w-full gap-2 bg-primary hover:bg-primary/90 text-primary-foreground font-bold"
          >
            <RotateCcw className="w-4 h-4" />
            Reiniciar IA
          </Button>
          <Button
            variant="outline"
            onClick={onClose}
            className="w-full text-muted-foreground gap-2"
          >
            <History className="w-4 h-4" />
            Ver Histórico
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
