import { useState } from "react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { MonitorChart } from "./MonitorChart";
import { MonitorHistory } from "./MonitorHistory";
import { MonitorLogs } from "./MonitorLogs";

interface TradeRow {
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

interface MonitorTabsProps {
  trades: TradeRow[];
  tradesLoading?: boolean;
  tradesError?: boolean;
  logs: any[];
  logsLoading?: boolean;
  logsError?: boolean;
  sessionId: string;
  market: string;
  currency: string;
  strategyName?: string;
  sessionType?: string;
}

export function MonitorTabs({ trades, tradesLoading, tradesError, logs, logsLoading, logsError, sessionId, market, currency, strategyName, sessionType }: MonitorTabsProps) {
  const [activeTab, setActiveTab] = useState("grafico");

  return (
    <div className="flex-1 flex flex-col overflow-hidden px-4 py-3">
      <Tabs value={activeTab} onValueChange={setActiveTab} className="flex flex-col flex-1 overflow-hidden">
        <TabsList className="bg-transparent border-b border-border rounded-none h-auto p-0 gap-6 justify-start">
          <TabsTrigger
            value="grafico"
            className="rounded-none border-b-2 border-transparent data-[state=active]:border-primary data-[state=active]:text-primary bg-transparent px-0 pb-2 text-sm font-medium text-muted-foreground"
          >
            Gráfico
          </TabsTrigger>
          <TabsTrigger
            value="historico"
            className="rounded-none border-b-2 border-transparent data-[state=active]:border-primary data-[state=active]:text-primary bg-transparent px-0 pb-2 text-sm font-medium text-muted-foreground"
          >
            Histórico
          </TabsTrigger>
          <TabsTrigger
            value="registros"
            className="rounded-none border-b-2 border-transparent data-[state=active]:border-primary data-[state=active]:text-primary bg-transparent px-0 pb-2 text-sm font-medium text-muted-foreground"
          >
            Registros
          </TabsTrigger>
        </TabsList>

        <TabsContent value="grafico" className="flex-1 mt-4 overflow-hidden">
          <MonitorChart market={market} sessionId={sessionId} trades={trades} logs={logs} currency={currency} />
        </TabsContent>

        <TabsContent value="historico" className="flex-1 mt-4 overflow-auto">
          <MonitorHistory trades={trades} logs={logs} currency={currency} loading={tradesLoading} error={tradesError} />
        </TabsContent>

        <TabsContent value="registros" className="flex-1 mt-4 overflow-auto">
          <MonitorLogs logs={logs} sessionId={sessionId} loading={logsLoading} error={logsError} strategyName={strategyName} sessionType={sessionType} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
