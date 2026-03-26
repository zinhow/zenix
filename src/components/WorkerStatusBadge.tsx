import { useWorkerStatus, WorkerStatus } from "@/hooks/useWorkerStatus";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

const statusConfig: Record<WorkerStatus, { dot: string; label: string; tooltip: string }> = {
  online: {
    dot: "bg-primary",
    label: "Engine Online",
    tooltip: "Motor de execução conectado e operacional",
  },
  offline: {
    dot: "bg-destructive",
    label: "Engine Offline",
    tooltip: "Motor de execução indisponível. Verifique a conexão.",
  },
  misconfigured: {
    dot: "bg-destructive",
    label: "Engine Incorreto",
    tooltip: "O motor respondeu, mas está conectado a outro backend. Ajuste a configuração do worker.",
  },
  checking: {
    dot: "bg-muted-foreground animate-pulse",
    label: "Verificando...",
    tooltip: "Verificando conexão com o motor de execução",
  },
};

export function WorkerStatusBadge() {
  const { status, uptime } = useWorkerStatus();
  const cfg = statusConfig[status];

  const formatUptime = (seconds: number): string => {
    if (seconds < 60) return `${seconds}s`;
    if (seconds < 3600) return `${Math.floor(seconds / 60)}m`;
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    return `${h}h${m}m`;
  };

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <div className="flex items-center gap-1.5 text-xs text-muted-foreground cursor-default select-none">
          <span className={`w-2 h-2 rounded-full ${cfg.dot}`} />
          <span>{cfg.label}</span>
          {status === "online" && uptime !== null && (
            <span className="text-muted-foreground/60">({formatUptime(uptime)})</span>
          )}
        </div>
      </TooltipTrigger>
      <TooltipContent side="bottom">
        <p className="text-xs">{cfg.tooltip}</p>
      </TooltipContent>
    </Tooltip>
  );
}
