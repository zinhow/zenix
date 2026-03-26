import { useState, useEffect } from "react";
import { mockSession, mockStrategy, mockTrades, mockLogs } from "@/lib/mockTradingSession";
import { MonitorHeader } from "@/components/monitor/MonitorHeader";
import { MonitorTabs } from "@/components/monitor/MonitorTabs";
import { MonitorRightPanel } from "@/components/monitor/MonitorRightPanel";
import { toast } from "sonner";

export default function TradingMonitorPreview() {
  const [elapsedSeconds, setElapsedSeconds] = useState(0);

  // Elapsed time counter
  useEffect(() => {
    const startTime = new Date(mockSession.started_at).getTime();
    setElapsedSeconds(Math.floor((Date.now() - startTime) / 1000));

    const interval = setInterval(() => {
      setElapsedSeconds(Math.floor((Date.now() - startTime) / 1000));
    }, 1000);

    return () => clearInterval(interval);
  }, []);

  const formatTime = (seconds: number) => {
    const h = Math.floor(seconds / 3600).toString().padStart(2, "0");
    const m = Math.floor((seconds % 3600) / 60).toString().padStart(2, "0");
    const s = (seconds % 60).toString().padStart(2, "0");
    return `${h}:${m}:${s}`;
  };

  const capitalValue = mockSession.saldo_atual;
  const resultadoValue = mockSession.lucro_atual;
  const resultadoPct = ((resultadoValue / (capitalValue - resultadoValue)) * 100);
  const winRate = Math.round((mockSession.total_wins / mockSession.total_trades) * 100);

  const handlePause = () => toast.info("Preview: Pausar IA (sem efeito)");
  const handleStop = () => toast.info("Preview: Parar IA (sem efeito)");

  return (
    <div className="flex flex-col h-full overflow-hidden">
      <MonitorHeader
        strategyName={mockStrategy.nome}
        strategyIcon={mockStrategy.icon_index}
        statusText="Analisando o mercado"
        accountId="CR0000000 (preview)"
        capital={capitalValue}
        resultado={resultadoValue}
        resultadoPct={resultadoPct}
        totalTrades={mockSession.total_trades}
        totalWins={mockSession.total_wins}
        totalLosses={mockSession.total_losses}
        winRate={winRate}
        elapsedTime={formatTime(elapsedSeconds)}
        currency="USD"
        isRunning={true}
      />

      <div className="flex flex-1 overflow-hidden">
        <div className="flex-1 flex flex-col overflow-hidden">
          <MonitorTabs
            trades={mockTrades}
            logs={mockLogs}
            sessionId={mockSession.id}
            market={mockStrategy.mercado_entrada}
            currency="USD"
          />

          <div className="px-4 py-2 border-t border-border flex items-center justify-between text-xs text-muted-foreground">
            <span>Modo preview — dados simulados</span>
            <span>
              Sessão iniciada às{" "}
              {new Date(mockSession.started_at).toLocaleTimeString("pt-BR", {
                hour: "2-digit",
                minute: "2-digit",
                second: "2-digit",
              })}
            </span>
          </div>
        </div>

        <MonitorRightPanel
          strategy={mockStrategy}
          session={mockSession}
          currency="USD"
          
          onStop={handleStop}
        />
      </div>
    </div>
  );
}
