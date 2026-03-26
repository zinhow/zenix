import { useEffect, useRef, useMemo } from "react";
import { createChart, IChartApi, ISeriesApi, Time } from "lightweight-charts";
import { BarChart3 } from "lucide-react";

interface TradeRow {
  id: string;
  created_at: string;
  preco_entrada: number | null;
  preco_saida: number | null;
  lucro: number | null;
  resultado: string | null;
  direcao: string | null;
  valor_investido: number | null;
}

interface MonitorChartProps {
  market: string;
  sessionId: string;
  trades: TradeRow[];
  logs: any[];
  currency: string;
}

/**
 * Extract tick prices from engine_logs (tick_received events).
 * These represent the real market price series.
 */
function buildTickSeriesFromLogs(logs: any[]): { time: Time; value: number }[] {
  const points: { time: number; value: number }[] = [];

  for (const log of logs) {
    if (log.event_type !== "tick_received") continue;

    const meta = log.metadata as Record<string, unknown> | null;
    const data = (meta?.data as Record<string, unknown>) ?? meta ?? {};

    // Try to extract tick price from various metadata shapes
    const price = (data.price ?? data.tick_price ?? data.quote) as number | undefined;
    if (price == null || typeof price !== "number") continue;

    const ts = log.created_at;
    if (!ts) continue;

    const timeSec = Math.floor(new Date(ts).getTime() / 1000);
    points.push({ time: timeSec, value: price });
  }

  // Sort ascending + deduplicate by time (keep last value)
  points.sort((a, b) => a.time - b.time);
  const deduped: { time: Time; value: number }[] = [];
  for (const p of points) {
    if (deduped.length > 0 && (deduped[deduped.length - 1].time as number) === p.time) {
      deduped[deduped.length - 1].value = p.value;
    } else {
      deduped.push({ time: p.time as Time, value: p.value });
    }
  }

  return deduped;
}

/**
 * Fallback: build price series from trade entry/exit prices when no tick data exists.
 */
function buildPriceSeriesFromTrades(trades: TradeRow[]): { time: Time; value: number }[] {
  const points: { time: number; value: number }[] = [];

  for (const t of trades) {
    if (!t.created_at) continue;
    const timeSec = Math.floor(new Date(t.created_at).getTime() / 1000);

    if (t.preco_entrada != null) {
      points.push({ time: timeSec, value: t.preco_entrada });
    }
    if (t.preco_saida != null) {
      points.push({ time: timeSec + 1, value: t.preco_saida });
    }
  }

  points.sort((a, b) => a.time - b.time);
  const deduped: { time: Time; value: number }[] = [];
  for (const p of points) {
    if (deduped.length > 0 && (deduped[deduped.length - 1].time as number) === p.time) {
      deduped[deduped.length - 1].value = p.value;
    } else {
      deduped.push({ time: p.time as Time, value: p.value });
    }
  }

  return deduped;
}

/**
 * Build trade markers to overlay on the chart.
 */
function buildTradeMarkers(trades: TradeRow[], currSymbol: string) {
  return trades
    .filter((t) => t.preco_entrada != null && t.created_at)
    .map((t) => {
      const isWin = t.resultado === "win";
      const dirLabel = t.direcao || "";
      const profitLabel = t.lucro != null
        ? `${isWin ? "+" : ""}${currSymbol}${t.lucro.toFixed(2)}`
        : dirLabel;

      return {
        time: Math.floor(new Date(t.created_at).getTime() / 1000) as Time,
        position: (isWin ? "belowBar" : "aboveBar") as "belowBar" | "aboveBar",
        color: isWin ? "#22C55E" : "#EF4444",
        shape: (isWin ? "arrowUp" : "arrowDown") as "arrowUp" | "arrowDown",
        text: profitLabel,
      };
    })
    .sort((a, b) => (a.time as number) - (b.time as number));
}

export function MonitorChart({ market, sessionId, trades, logs, currency }: MonitorChartProps) {
  const chartContainerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const seriesRef = useRef<ISeriesApi<"Line"> | null>(null);

  const currSymbol = currency === "USD" ? "$" : currency;

  // Primary: real tick data from logs. Fallback: trade-based prices.
  const tickSeries = useMemo(() => buildTickSeriesFromLogs(logs), [logs]);
  const tradeSeries = useMemo(() => buildPriceSeriesFromTrades(trades), [trades]);
  const pricePoints = tickSeries.length > 0 ? tickSeries : tradeSeries;
  const hasData = pricePoints.length > 0;
  const isRealTicks = tickSeries.length > 0;

  const lastPrice = pricePoints.length > 0 ? pricePoints[pricePoints.length - 1].value : null;
  const winCount = trades.filter((t) => t.resultado === "win").length;
  const lossCount = trades.filter((t) => t.resultado === "loss").length;

  // Create / destroy chart
  useEffect(() => {
    if (!chartContainerRef.current || !hasData) {
      if (chartRef.current) {
        chartRef.current.remove();
        chartRef.current = null;
        seriesRef.current = null;
      }
      return;
    }

    const chart = createChart(chartContainerRef.current, {
      layout: {
        background: { color: "transparent" },
        textColor: "#666",
        fontSize: 11,
      },
      grid: {
        vertLines: { color: "rgba(255,255,255,0.03)" },
        horzLines: { color: "rgba(255,255,255,0.03)" },
      },
      crosshair: {
        vertLine: { color: "rgba(34,197,94,0.3)", width: 1, style: 2 },
        horzLine: { color: "rgba(34,197,94,0.3)", width: 1, style: 2 },
      },
      timeScale: {
        timeVisible: true,
        secondsVisible: true,
        borderColor: "rgba(255,255,255,0.05)",
      },
      rightPriceScale: {
        borderColor: "rgba(255,255,255,0.05)",
      },
      width: chartContainerRef.current.clientWidth,
      height: chartContainerRef.current.clientHeight,
    });

    const series = chart.addLineSeries({
      color: "#22C55E",
      lineWidth: 2,
      priceLineVisible: true,
      priceLineColor: "#22C55E",
      lastValueVisible: true,
    });

    chartRef.current = chart;
    seriesRef.current = series;

    const handleResize = () => {
      if (chartContainerRef.current) {
        chart.applyOptions({
          width: chartContainerRef.current.clientWidth,
          height: chartContainerRef.current.clientHeight,
        });
      }
    };
    window.addEventListener("resize", handleResize);

    return () => {
      window.removeEventListener("resize", handleResize);
      chart.remove();
      chartRef.current = null;
      seriesRef.current = null;
    };
  }, [hasData, sessionId]);

  // Update data + markers
  useEffect(() => {
    if (!seriesRef.current || !hasData) return;

    seriesRef.current.setData(pricePoints);

    // Trade entry markers overlay
    const markers = buildTradeMarkers(trades, currSymbol);

    // Deduplicate by time
    const seen = new Set<number>();
    const uniqueMarkers = markers.filter((m) => {
      const t = m.time as number;
      if (seen.has(t)) return false;
      seen.add(t);
      return true;
    });

    seriesRef.current.setMarkers(uniqueMarkers);
  }, [pricePoints, trades, hasData, currSymbol]);

  return (
    <div className="h-full flex flex-col">
      <div className="flex items-center justify-between mb-3">
        <div>
          <h3 className="text-sm font-semibold text-foreground">Preço de Mercado</h3>
          <div className="flex items-center gap-2 mt-0.5">
            <span className="text-xs text-muted-foreground">{market || "--"}</span>
            {lastPrice != null && (
              <span className="text-xs text-primary font-mono">
                {lastPrice.toFixed(2)}
              </span>
            )}
          </div>
        </div>
        {hasData && (
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <span className="flex items-center gap-1">
              <span className="w-3 h-[2px] bg-primary inline-block rounded" />
              {isRealTicks ? "Preço real (ticks)" : "Preço (baseado em trades)"}
            </span>
            {trades.length > 0 && (
              <span className="flex items-center gap-1 ml-2">
                <span className="w-2 h-2 rounded-full bg-primary/60 inline-block" />
                Entradas
              </span>
            )}
          </div>
        )}
      </div>

      {hasData ? (
        <div ref={chartContainerRef} className="flex-1 min-h-0" />
      ) : (
        <div className="flex-1 min-h-0 flex flex-col items-center justify-center text-center space-y-3">
          <div className="w-12 h-12 rounded-full bg-muted/30 flex items-center justify-center">
            <BarChart3 className="w-5 h-5 text-muted-foreground" />
          </div>
          <div className="space-y-1">
            <p className="text-sm text-muted-foreground font-medium">
              Série de preço indisponível
            </p>
            <p className="text-xs text-muted-foreground/60">
              O gráfico será preenchido conforme os ticks forem recebidos.
            </p>
          </div>
        </div>
      )}

      <div className="flex items-center justify-between mt-2 text-xs text-muted-foreground">
        <span>
          {isRealTicks
            ? `Ticks: ${tickSeries.length} | Operações: ${trades.length}`
            : `Total de operações: ${trades.length}`}
        </span>
        <span>
          Wins: <span className="text-primary">{winCount}</span>
          {" | "}
          Losses: <span className="text-destructive">{lossCount}</span>
        </span>
      </div>
    </div>
  );
}
