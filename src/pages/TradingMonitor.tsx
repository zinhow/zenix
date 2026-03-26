import { useState, useEffect, useCallback, useRef, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "@/hooks/useAuth";
import { useDerivAccountsShared } from "@/hooks/useDerivAccountsContext";
import { supabase } from "@/lib/supabaseClient";
import { sendStopCommand, sendStartCommand, getActiveSession } from "@/lib/sessionCommandService";
import { fetchTerminationReasonWithRetry, isTerminalStatus, LAST_ENDED_SESSION_KEY, resolveTerminationReasonFromLogs, TERMINAL_STATUSES } from "@/lib/monitorTermination";
import { useWorkerStatus } from "@/hooks/useWorkerStatus";
import { getMonitorStartErrorCopy, resolveStartFailureReason } from "@/lib/workerStartDiagnostics";
import { toast } from "sonner";
import { MonitorHeader } from "@/components/monitor/MonitorHeader";
import { MonitorTabs } from "@/components/monitor/MonitorTabs";
import { MonitorRightPanel } from "@/components/monitor/MonitorRightPanel";
import { SessionEndedModal, TerminationReason } from "@/components/monitor/SessionEndedModal";
import { Loader2, Square } from "lucide-react";

interface SessionData {
  id: string;
  strategy_id: string;
  status: string;
  saldo_inicial: number;
  saldo_atual: number;
  lucro_atual: number;
  lucro_maximo: number;
  total_trades: number;
  total_wins: number;
  total_losses: number;
  modo_atual: string;
  blindado_ativo: boolean;
  em_recuperacao: boolean;
  parcela_atual: number;
  started_at: string;
  ended_at: string | null;
  current_contract_id: string | null;
  last_tick_at: string | null;
}

interface StrategyData {
  id: string;
  nome: string;
  descricao: string;
  icon_index: number;
  modo_negociacao: string;
  perfil_risco: string;
  valor_entrada: number;
  alvo_lucro: number;
  limite_perda: number;
  stop_blindado: boolean;
  mercado_entrada: string;
  tipo_entrada: string;
  direcao_entrada: string;
}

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

type MonitorStatus = "idle" | "starting" | "running" | "stopping" | "ended" | "error";
type WorkerLiveness = "alive" | "degraded" | "dead" | "unknown";

const LIVENESS_ALIVE_THRESHOLD_MS = 30_000;
const LIVENESS_DEAD_THRESHOLD_MS = 90_000;

function getWorkerLiveness(session: SessionData | null): WorkerLiveness {
  if (!session || session.status !== "running") return "unknown";
  if (!session.last_tick_at) return "dead";
  const ageMs = Date.now() - new Date(session.last_tick_at).getTime();
  if (ageMs <= LIVENESS_ALIVE_THRESHOLD_MS) return "alive";
  if (ageMs <= LIVENESS_DEAD_THRESHOLD_MS) return "degraded";
  return "dead";
}
// ─── Component ────────────────────────────────────────────

export default function TradingMonitor() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { accounts } = useDerivAccountsShared();
  const { status: workerStatus } = useWorkerStatus();

  // Core state
  const [session, setSession] = useState<SessionData | null>(null);
  const [strategy, setStrategy] = useState<StrategyData | null>(null);
  const [strategyError, setStrategyError] = useState(false);
  const [trades, setTrades] = useState<TradeRow[]>([]);
  const [tradesLoading, setTradesLoading] = useState(false);
  const [tradesError, setTradesError] = useState(false);
  const [logs, setLogs] = useState<any[]>([]);
  const [logsLoading, setLogsLoading] = useState(false);
  const [logsError, setLogsError] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [loading, setLoading] = useState(true);
  const [monitorStatus, setMonitorStatus] = useState<MonitorStatus>("idle");
  const [realtimeStatus, setRealtimeStatus] = useState<"connected" | "reconnecting" | "disconnected">("disconnected");
  const [startFailureReason, setStartFailureReason] = useState<"timeout" | "offline" | "misconfigured">("timeout");

  // Session ended modal
  const [showEndedModal, setShowEndedModal] = useState(false);
  const [terminationReason, setTerminationReason] = useState<TerminationReason>("unknown");

  // Refs
  const pollingRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const startingAtRef = useRef<number | null>(null);
  const stopTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stopPollingRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const terminatingRef = useRef(false); // prevents double termination handling

  const activeAccount = accounts.find((a) => a.is_active);
  const accountId = activeAccount?.account_id || "";
  const currency = activeAccount?.currency || "USD";

  // ─── Utility: clearStopWait ─────────────────────────────
  const clearStopWait = useCallback(() => {
    if (stopPollingRef.current) {
      clearInterval(stopPollingRef.current);
      stopPollingRef.current = null;
    }
    if (stopTimeoutRef.current) {
      clearTimeout(stopTimeoutRef.current);
      stopTimeoutRef.current = null;
    }
  }, []);

  // ─── Load session data (strategy + trades + logs) ───────
  const loadSessionData = useCallback(async (sessionData: any): Promise<any[]> => {
    setStrategyError(false);
    const { data: strat, error: stratErr } = await supabase
      .from("strategies")
      .select("*")
      .eq("id", sessionData.strategy_id)
      .maybeSingle();
    if (stratErr || !strat) {
      console.error("Failed to load strategy:", stratErr?.message);
      setStrategyError(true);
    } else {
      setStrategy(strat as unknown as StrategyData);
    }

    setTradesLoading(true);
    setTradesError(false);
    const { data: tradeData, error: tradeErr } = await supabase
      .from("trade_history")
      .select("*")
      .eq("session_id", sessionData.id)
      .order("created_at", { ascending: false });
    if (tradeErr) {
      console.error("Failed to load trades:", tradeErr.message);
      setTradesError(true);
    } else {
      setTrades((tradeData || []) as TradeRow[]);
    }
    setTradesLoading(false);

    setLogsLoading(true);
    setLogsError(false);

    // Hybrid log strategy: fetch recent 500 + critical events that may be outside that window
    const CRITICAL_EVENT_TYPES = [
      "session_started", "session_end", "session_summary",
      "stop_loss_triggered", "stop_gain_triggered", "stop_blindado_triggered",
      "forced_shutdown", "critical_error", "critical_execution_error",
      "pausa_tecnica_triggered", "strategic_pause", "blindado_triggered",
    ];

    const [recentResult, criticalResult] = await Promise.all([
      supabase
        .from("engine_logs")
        .select("*")
        .eq("session_id", sessionData.id)
        .order("created_at", { ascending: false })
        .limit(500),
      supabase
        .from("engine_logs")
        .select("*")
        .eq("session_id", sessionData.id)
        .in("event_type", CRITICAL_EVENT_TYPES)
        .order("created_at", { ascending: true }),
    ]);

    if (recentResult.error && criticalResult.error) {
      console.error("Failed to load logs:", recentResult.error.message);
      setLogsError(true);
    } else {
      // Merge: recent logs + any critical events not already in the recent set
      const recentLogs = recentResult.data || [];
      const criticalLogs = criticalResult.data || [];
      const recentIds = new Set(recentLogs.map((l: any) => l.id));
      const merged = [
        ...recentLogs,
        ...criticalLogs.filter((l: any) => !recentIds.has(l.id)),
      ];
      setLogs(merged);
    }
    setLogsLoading(false);

    return recentResult.data || [];
  }, []);

  // ─── Handle session termination ─────────────────────────
  const fetchSessionLogs = useCallback(async (sessionId: string) => {
    const CRITICAL_EVENT_TYPES = [
      "session_started", "session_end", "session_summary",
      "stop_loss_triggered", "stop_gain_triggered", "stop_blindado_triggered",
      "forced_shutdown", "critical_error", "critical_execution_error",
      "pausa_tecnica_triggered", "strategic_pause", "blindado_triggered",
    ];
    const [recentResult, criticalResult] = await Promise.all([
      supabase
        .from("engine_logs")
        .select("*")
        .eq("session_id", sessionId)
        .order("created_at", { ascending: false })
        .limit(500),
      supabase
        .from("engine_logs")
        .select("*")
        .eq("session_id", sessionId)
        .in("event_type", CRITICAL_EVENT_TYPES)
        .order("created_at", { ascending: true }),
    ]);
    const recentLogs = recentResult.data || [];
    const criticalLogs = criticalResult.data || [];
    const recentIds = new Set(recentLogs.map((l: any) => l.id));
    return [
      ...recentLogs,
      ...criticalLogs.filter((l: any) => !recentIds.has(l.id)),
    ];
  }, []);




  const resetEndedState = useCallback(() => {
    terminatingRef.current = false;
    setShowEndedModal(false);
    setTerminationReason("unknown");
  }, []);

  const handleSessionTerminated = useCallback(async (sessionData: SessionData, currentLogs: any[]) => {
    if (terminatingRef.current) return;
    terminatingRef.current = true;

    clearStopWait();
    setSession(sessionData);
    setMonitorStatus("ended");

    try {
      sessionStorage.setItem(LAST_ENDED_SESSION_KEY, sessionData.id);
    } catch {
      // ignore storage failures
    }

    const { reason, freshLogs } = await fetchTerminationReasonWithRetry({
      sessionId: sessionData.id,
      existingLogs: currentLogs,
      fetchLogs: fetchSessionLogs,
    });

    setTerminationReason(reason as TerminationReason);

    if (freshLogs !== currentLogs && freshLogs.length > 0) {
      setLogs(freshLogs);
    }

    setShowEndedModal(true);
  }, [clearStopWait, fetchSessionLogs]);

  const refreshSessionSnapshot = useCallback(async (sessionId: string) => {
    const { data: sessionData, error: fetchError } = await supabase
      .from("trading_sessions")
      .select("*")
      .eq("id", sessionId)
      .maybeSingle();

    if (fetchError) {
      console.error("[Monitor] Failed to fetch session snapshot", {
        sessionId,
        error: fetchError.message,
        code: fetchError.code,
      });
      return null;
    }

    if (!sessionData) return null;

    const sd = sessionData as unknown as SessionData;

    // Diagnostic: log session data received from DB
    console.debug("[Monitor] Session snapshot received", {
      sessionId: sd.id,
      status: sd.status,
      total_trades: sd.total_trades,
      total_wins: sd.total_wins,
      total_losses: sd.total_losses,
      lucro_atual: sd.lucro_atual,
      saldo_atual: sd.saldo_atual,
      saldo_inicial: sd.saldo_inicial,
      last_tick_at: sd.last_tick_at,
    });

    setSession(sd);

    if (isTerminalStatus(sd.status) && !terminatingRef.current) {
      const freshLogs = await fetchSessionLogs(sessionId);
      setLogs(freshLogs);
      await handleSessionTerminated(sd, freshLogs);
    }

    return sd;
  }, [fetchSessionLogs, handleSessionTerminated]);

  const refetchSessionData = useCallback(async (sessionId: string) => {
    const sessionData = await refreshSessionSnapshot(sessionId);
    if (sessionData && isTerminalStatus(sessionData.status)) {
      return;
    }

    const { data: tradeData } = await supabase
      .from("trade_history")
      .select("*")
      .eq("session_id", sessionId)
      .order("created_at", { ascending: false });
    if (tradeData) setTrades(tradeData as TradeRow[]);

    const freshLogs = await fetchSessionLogs(sessionId);
    setLogs(freshLogs);
  }, [fetchSessionLogs, refreshSessionSnapshot]);

  useEffect(() => {
    if (monitorStatus === "starting") {
      startingAtRef.current = Date.now();
      const timeout = setTimeout(() => {
        setStartFailureReason(resolveStartFailureReason(workerStatus));
        setMonitorStatus("error");
      }, 15000);
      return () => clearTimeout(timeout);
    }
    startingAtRef.current = null;
  }, [monitorStatus, workerStatus]);

  const checkPendingCommand = useCallback(async () => {
    if (!user) return false;
    const { data } = await supabase
      .from("engine_commands")
      .select("id")
      .eq("user_id", user.id)
      .eq("command_type", "start")
      .in("status", ["pending", "processing"])
      .limit(1)
      .maybeSingle();
    return !!data;
  }, [user]);

  const startPolling = useCallback(() => {
    if (pollingRef.current) return;
    pollingRef.current = setInterval(async () => {
      if (!user) return;
      const activeData = await getActiveSession(user.id);
      if (activeData && activeData.status === "running") {
        resetEndedState();
        setSession(activeData as unknown as SessionData);
        setMonitorStatus("running");
        if (pollingRef.current) {
          clearInterval(pollingRef.current);
          pollingRef.current = null;
        }
        await loadSessionData(activeData);
      }
    }, 2000);
  }, [user, loadSessionData, resetEndedState]);

  const loadEndedSession = useCallback(async (sessionId: string): Promise<boolean> => {
    const { data: sessionData } = await supabase
      .from("trading_sessions")
      .select("*")
      .eq("id", sessionId)
      .maybeSingle();

    if (!sessionData || !isTerminalStatus(sessionData.status)) {
      return false;
    }

    const sd = sessionData as unknown as SessionData;
    setSession(sd);
    setMonitorStatus("ended");
    terminatingRef.current = true;

    const loadedLogs = await loadSessionData(sd);
    const reason = resolveTerminationReasonFromLogs(loadedLogs);
    setTerminationReason(reason as TerminationReason);

    try {
      sessionStorage.setItem(LAST_ENDED_SESSION_KEY, sd.id);
    } catch {
      // ignore storage failures
    }

    return true;
  }, [loadSessionData]);

  const fetchSession = useCallback(async () => {
    if (!user) return;

    const data = await getActiveSession(user.id);
    if (data) {
      resetEndedState();
      setSession(data as unknown as SessionData);
      if (data.status === "running" || data.status === "paused") {
        setMonitorStatus("running");
        if (pollingRef.current) {
          clearInterval(pollingRef.current);
          pollingRef.current = null;
        }
        await loadSessionData(data);
        setLoading(false);
        return;
      }
      setMonitorStatus("starting");
      startPolling();
      setLoading(false);
      return;
    }

    const hasPending = await checkPendingCommand();
    if (hasPending) {
      resetEndedState();
      setMonitorStatus("starting");
      startPolling();
      setLoading(false);
      return;
    }

    try {
      const lastEndedId = sessionStorage.getItem(LAST_ENDED_SESSION_KEY);
      if (lastEndedId) {
        const loaded = await loadEndedSession(lastEndedId);
        if (loaded) {
          setLoading(false);
          return;
        }
      }
    } catch {
      // ignore storage failures
    }

    const { data: recentEnded } = await supabase
      .from("trading_sessions")
      .select("id")
      .eq("user_id", user.id)
      .in("status", [...TERMINAL_STATUSES])
      .order("ended_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (recentEnded) {
      const loaded = await loadEndedSession(recentEnded.id);
      if (loaded) {
        setLoading(false);
        return;
      }
    }

    setMonitorStatus("idle");
    setLoading(false);
  }, [user, resetEndedState, loadSessionData, startPolling, checkPendingCommand, loadEndedSession]);

  useEffect(() => {
    fetchSession();
    return () => {
      if (pollingRef.current) {
        clearInterval(pollingRef.current);
        pollingRef.current = null;
      }
    };
  }, [fetchSession]);

  // ─── Unified realtime subscription ──────────────────────
  useEffect(() => {
    if (!session?.id) {
      setRealtimeStatus("disconnected");
      return;
    }

    const sessionId = session.id;
    let isCleanedUp = false;

    const handleStatus = (status: string) => {
      if (isCleanedUp) return;
      if (status === "SUBSCRIBED") {
        setRealtimeStatus("connected");
        void refreshSessionSnapshot(sessionId);
      }
      else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
        setRealtimeStatus("reconnecting");
        refetchSessionData(sessionId);
      } else if (status === "CLOSED") setRealtimeStatus("disconnected");
    };

    const channel = supabase
      .channel(`monitor-${sessionId}`, {
        config: { presence: { key: sessionId } },
      })
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "trading_sessions", filter: `id=eq.${sessionId}` },
        (payload) => {
          const updated = payload.new as any;
          setSession((prev) => {
            const merged = prev ? { ...prev, ...updated } : null;
            if (merged && isTerminalStatus(updated.status) && !terminatingRef.current) {
              // Use current logs via ref-safe approach
              setLogs((currentLogs) => {
                handleSessionTerminated(merged as SessionData, currentLogs);
                return currentLogs;
              });
            }
            return merged;
          });
        }
      )
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "trade_history", filter: `session_id=eq.${sessionId}` },
        (payload) => {
          const newTrade = payload.new as unknown as TradeRow;
          setTrades((prev) => prev.some((t) => t.id === newTrade.id) ? prev : [newTrade, ...prev]);
          void refreshSessionSnapshot(sessionId);
        }
      )
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "engine_logs", filter: `session_id=eq.${sessionId}` },
        (payload) => {
          const newLog = payload.new as any;
          setLogs((prev) => prev.some((l: any) => l.id === newLog.id) ? prev : [newLog, ...prev]);
        }
      )
      .subscribe((status) => handleStatus(status));

    return () => {
      isCleanedUp = true;
      supabase.removeChannel(channel);
    };
  }, [session?.id, handleSessionTerminated, refetchSessionData, refreshSessionSnapshot]);

  // ─── Polling fallback for session data ───────────────────
  useEffect(() => {
    if (!session?.id || monitorStatus === "ended" || monitorStatus === "stopping") return;
    if (session.status !== "running" && session.status !== "paused") return;

    const interval = setInterval(async () => {
      await refreshSessionSnapshot(session.id);
    }, 3000);

    return () => clearInterval(interval);
  }, [session?.id, session?.status, monitorStatus, refreshSessionSnapshot]);

  // ─── Elapsed time ───────────────────────────────────────
  useEffect(() => {
    if (!session?.started_at) return;

    if (monitorStatus === "ended") {
      const startTime = new Date(session.started_at).getTime();
      const endTime = session.ended_at ? new Date(session.ended_at).getTime() : Date.now();
      setElapsedSeconds(Math.floor((endTime - startTime) / 1000));
      return;
    }

    if (session.status !== "running" && session.status !== "paused") return;
    const startTime = new Date(session.started_at).getTime();
    const interval = setInterval(() => {
      setElapsedSeconds(Math.floor((Date.now() - startTime) / 1000));
    }, 1000);
    return () => clearInterval(interval);
  }, [session?.started_at, session?.status, session?.ended_at, monitorStatus]);

  const formatTime = (seconds: number) => {
    const h = Math.floor(seconds / 3600).toString().padStart(2, "0");
    const m = Math.floor((seconds % 3600) / 60).toString().padStart(2, "0");
    const s = (seconds % 60).toString().padStart(2, "0");
    return `${h}:${m}:${s}`;
  };

  // ─── Session controls ──────────────────────────────────
  const handleStop = async () => {
    if (!session || monitorStatus === "stopping") return;
    const res = await sendStopCommand(session.id);
    if (!res.success) {
      toast.error(res.error || "Erro ao parar");
      return;
    }

    setMonitorStatus("stopping");
    toast.info("Comando de parada enviado. Aguardando confirmação...");
    const sessionId = session.id;

    stopPollingRef.current = setInterval(async () => {
      const { data } = await supabase
        .from("trading_sessions")
        .select("*")
        .eq("id", sessionId)
        .maybeSingle();
      if (data && isTerminalStatus(data.status) && !terminatingRef.current) {
        const sd = data as unknown as SessionData;
        // Fetch fresh logs instead of using stale closure
        const freshLogs = await fetchSessionLogs(sessionId);
        await handleSessionTerminated(sd, freshLogs);
      }
    }, 2000);

    stopTimeoutRef.current = setTimeout(() => {
      clearStopWait();
      setMonitorStatus("error");
      toast.error("O worker não confirmou o encerramento a tempo.");
    }, 20000);
  };

  // Cleanup on unmount
  useEffect(() => {
    return () => clearStopWait();
  }, [clearStopWait]);

  // ─── Derived values ─────────────────────────────────────
  const tradeDerivedMetrics = useMemo(() => {
    const totalTrades = trades.length;
    const totalWins = trades.filter((trade) => trade.resultado === "win").length;
    const totalLosses = trades.filter((trade) => trade.resultado === "loss").length;
    const resultado = trades.reduce((sum, trade) => sum + Number(trade.lucro ?? 0), 0);
    const saldoInicialBase = session?.saldo_inicial ?? 0;

    return {
      totalTrades,
      totalWins,
      totalLosses,
      resultado,
      capital: saldoInicialBase + resultado,
    };
  }, [trades, session?.saldo_inicial]);

  const shouldUseTradeDerivedMetrics = useMemo(() => {
    if (!session || trades.length === 0) return false;

    return (
      session.total_trades !== tradeDerivedMetrics.totalTrades ||
      session.total_wins !== tradeDerivedMetrics.totalWins ||
      session.total_losses !== tradeDerivedMetrics.totalLosses ||
      Math.abs((session.lucro_atual ?? 0) - tradeDerivedMetrics.resultado) > 0.0001
    );
  }, [session, trades.length, tradeDerivedMetrics]);

  const capitalValue = shouldUseTradeDerivedMetrics
    ? tradeDerivedMetrics.capital
    : session?.saldo_atual ?? 0;
  const resultadoValue = shouldUseTradeDerivedMetrics
    ? tradeDerivedMetrics.resultado
    : session?.lucro_atual ?? 0;
  const totalTradesValue = shouldUseTradeDerivedMetrics
    ? tradeDerivedMetrics.totalTrades
    : session?.total_trades ?? 0;
  const totalWinsValue = shouldUseTradeDerivedMetrics
    ? tradeDerivedMetrics.totalWins
    : session?.total_wins ?? 0;
  const totalLossesValue = shouldUseTradeDerivedMetrics
    ? tradeDerivedMetrics.totalLosses
    : session?.total_losses ?? 0;
  const saldoInicial = session?.saldo_inicial ?? 0;
  const resultadoPct = saldoInicial > 0 ? ((resultadoValue / saldoInicial) * 100) : 0;
  const winRate = totalTradesValue > 0
    ? Math.round((totalWinsValue / totalTradesValue) * 100)
    : 0;

  // ─── Risk warnings / hard stops from logs ──────────────
  const activeWarnings = logs
    .filter((l: any) => l.event_type === "risk_warning" || l.event_type === "warn")
    .slice(0, 5)
    .map((l: any) => l.message || l.title || "Warning");
  const activeHardStops = logs
    .filter((l: any) => l.event_type === "risk_stop" || l.event_type === "risk_pause" || l.event_type === "risk_block")
    .slice(0, 3)
    .map((l: any) => l.message || l.title || "Hard stop");

  const workerLiveness = getWorkerLiveness(session);
  const isEnded = monitorStatus === "ended";

  const statusText = monitorStatus === "stopping"
    ? "Encerrando..."
    : isEnded
    ? "Sessão encerrada"
    : workerLiveness === "dead" && session?.status === "running"
    ? "⚠ Worker sem atividade"
    : workerLiveness === "degraded" && session?.status === "running"
    ? "⚠ Worker lento"
    : session?.status === "running"
    ? session?.current_contract_id ? "Operando" : "Analisando o mercado"
    : session?.status === "paused"
      ? "Pausado"
      : "Inativo";

  // ─── Render: loading ────────────────────────────────────
  if (loading) {
    return (
      <div className="flex items-center justify-center h-full">
        <p className="text-muted-foreground">Carregando...</p>
      </div>
    );
  }

  if (monitorStatus === "starting") {
    return (
      <div className="flex items-center justify-center h-full">
        <div className="text-center space-y-4">
          <Loader2 className="h-8 w-8 animate-spin text-primary mx-auto" />
          <div className="space-y-1">
            <p className="text-foreground font-medium text-sm">Inicializando IA...</p>
            <p className="text-muted-foreground text-xs">Aguardando o motor de execução criar a sessão</p>
          </div>
        </div>
      </div>
    );
  }

  if (monitorStatus === "error") {
    const errorCopy = getMonitorStartErrorCopy(startFailureReason);
    return (
      <div className="flex items-center justify-center h-full">
        <div className="text-center space-y-4">
          <div className="h-12 w-12 rounded-full bg-destructive/10 flex items-center justify-center mx-auto">
            <Square className="h-5 w-5 text-destructive" />
          </div>
          <div className="space-y-1">
            <p className="text-foreground font-medium text-sm">{errorCopy.title}</p>
            <p className="text-muted-foreground text-xs">{errorCopy.description}</p>
          </div>
          <div className="flex gap-2 justify-center">
            <button
              onClick={() => { setMonitorStatus("starting"); terminatingRef.current = false; fetchSession(); }}
              className="px-4 py-2 text-xs rounded-md bg-primary text-primary-foreground hover:bg-primary/90 transition-colors"
            >
              Tentar novamente
            </button>
            <button
              onClick={() => navigate("/")}
              className="px-4 py-2 text-xs rounded-md border border-border text-muted-foreground hover:bg-muted transition-colors"
            >
              Voltar
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!session) {
    return (
      <div className="flex items-center justify-center h-full">
        <div className="text-center space-y-2">
          <p className="text-muted-foreground text-sm">Nenhuma sessão ativa</p>
          <p className="text-muted-foreground/60 text-xs">Inicie uma sessão a partir do Criador de Estratégias</p>
        </div>
      </div>
    );
  }

  // ─── Render: main monitor ──────────────────────────────
  return (
    <div className="flex flex-col h-full overflow-hidden">
      {/* Session Ended Modal */}
      <SessionEndedModal
        open={showEndedModal}
        reason={terminationReason}
        strategyId={session.strategy_id}
        onClose={() => setShowEndedModal(false)}
        onRestart={async () => {
          // "Reiniciar IA" = navigate to strategy editor, NOT auto-start.
          // The user must review params and manually click "Iniciar" there.
          setShowEndedModal(false);
          try {
            sessionStorage.removeItem(LAST_ENDED_SESSION_KEY);
          } catch { /* ignore */ }
          navigate(`/?strategy=${session.strategy_id}`);
        }}
        lucroAtual={session.lucro_atual}
        saldoAtual={session.saldo_atual}
        lucroMaximo={session.lucro_maximo ?? session.lucro_atual}
      />

      {/* Ended banner */}
      {isEnded && (
        <div className="bg-muted/50 border-b border-border px-6 py-2 flex items-center justify-between">
          <p className="text-xs font-medium text-foreground">
            Sessão encerrada — modo de análise
          </p>
          <button
            onClick={() => setShowEndedModal(true)}
            className="text-xs text-primary underline hover:text-primary/80 transition-colors"
          >
            Ver motivo
          </button>
        </div>
      )}

      {/* HEADER */}
      <MonitorHeader
        strategyName={strategy?.nome || "Estratégia"}
        strategyIcon={strategy?.icon_index ?? 0}
        statusText={statusText}
        accountId={accountId}
        capital={capitalValue}
        resultado={resultadoValue}
        resultadoPct={resultadoPct}
        totalTrades={totalTradesValue}
        totalWins={totalWinsValue}
        totalLosses={totalLossesValue}
        winRate={winRate}
        elapsedTime={formatTime(elapsedSeconds)}
        currency={currency}
        isRunning={session.status === "running"}
        workerLiveness={isEnded ? "unknown" : workerLiveness}
      />

      {/* BODY */}
      <div className="flex flex-1 overflow-hidden">
        <div className="flex-1 flex flex-col overflow-hidden">
          <MonitorTabs
            trades={trades}
            tradesLoading={tradesLoading}
            tradesError={tradesError}
            logs={logs}
            logsLoading={logsLoading}
            logsError={logsError}
            sessionId={session.id}
            market={strategy?.mercado_entrada || ""}
            currency={currency}
            strategyName={strategy?.nome}
            sessionType="strategy"
          />

          {/* FOOTER */}
          <div className="px-4 py-2 border-t border-border flex items-center justify-between text-xs text-muted-foreground">
            <div className="flex items-center gap-4">
              <span className="flex items-center gap-1.5">
                <span className={`w-1.5 h-1.5 rounded-full ${
                  realtimeStatus === "connected" ? "bg-primary" :
                  realtimeStatus === "reconnecting" ? "bg-amber-400 animate-pulse" :
                  "bg-muted-foreground"
                }`} />
                {realtimeStatus === "connected" ? "Realtime ativo" :
                 realtimeStatus === "reconnecting" ? "Reconectando..." :
                 "Realtime desconectado"}
              </span>
              {session.status === "running" && !isEnded && (
                <span className="flex items-center gap-1.5">
                  <span className={`w-1.5 h-1.5 rounded-full ${
                    workerLiveness === "alive" ? "bg-primary" :
                    workerLiveness === "degraded" ? "bg-amber-400 animate-pulse" :
                    workerLiveness === "dead" ? "bg-destructive animate-pulse" :
                    "bg-muted-foreground"
                  }`} />
                  {workerLiveness === "alive" ? "Worker ativo" :
                   workerLiveness === "degraded" ? "Worker lento" :
                   workerLiveness === "dead" ? "Worker sem atividade" :
                   "Worker desconhecido"}
                </span>
              )}
            </div>
            <span>
              {isEnded ? "Sessão encerrada" : "Sessão iniciada"} às{" "}
              {session.started_at
                ? new Date(session.started_at).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", second: "2-digit" })
                : "--:--:--"}
            </span>
          </div>
        </div>

        {/* RIGHT PANEL */}
        <MonitorRightPanel
          strategy={strategy}
          strategyError={strategyError}
          stopping={monitorStatus === "stopping"}
          session={session}
          currency={currency}
          onStop={handleStop}
          isEnded={isEnded}
          onShowEndedModal={() => setShowEndedModal(true)}
          activeWarnings={activeWarnings}
          activeHardStops={activeHardStops}
        />
      </div>
    </div>
  );
}
