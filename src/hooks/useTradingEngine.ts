import { useState, useEffect, useRef, useCallback } from "react";
import { TradingEngine, LogEntry, SessionState, TradeRecord } from "@/lib/tradingEngine";
import { supabase } from "@/lib/supabaseClient";
import { useAuth } from "@/hooks/useAuth";

export function useTradingEngine() {
  const { user, profile } = useAuth();
  const engineRef = useRef<TradingEngine | null>(null);
  const [session, setSession] = useState<SessionState | null>(null);
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [trades, setTrades] = useState<TradeRecord[]>([]);
  const [ticks, setTicks] = useState<Array<{ quote: number; epoch: number }>>([]);
  const [currentTick, setCurrentTick] = useState<{ quote: number; epoch: number } | null>(null);
  const [isRunning, setIsRunning] = useState(false);
  const [isConnecting, setIsConnecting] = useState(false);

  const getEngine = useCallback(() => {
    if (!user) return null;
    if (!engineRef.current) {
      engineRef.current = new TradingEngine(user.id);
    }
    return engineRef.current;
  }, [user]);

  const setupListeners = useCallback((engine: TradingEngine) => {
    engine.on("session_update", (_e, data) => setSession(data));
    engine.on("log", (_e, data) => setLogs((prev) => [...prev, data]));
    engine.on("tick", (_e, data) => {
      setCurrentTick(data);
      setTicks(engine.getTicks());
    });
    engine.on("trade", (_e, data) => setTrades((prev) => [...prev, data]));
    engine.on("stopped", () => setIsRunning(false));
    engine.on("disconnected", () => {
      // Could auto-reconnect here
    });
  }, []);

  // Session management is handled by the worker via engine_commands.
  // No client-side resume logic — starting always creates a fresh session.

  const startSession = useCallback(
    async (strategyId: string) => {
      if (!profile?.deriv_token) throw new Error("Token Deriv não configurado");

      const engine = getEngine();
      if (!engine) throw new Error("Usuário não autenticado");

      setIsConnecting(true);
      setLogs([]);
      setTrades([]);
      setTicks([]);

      try {
        setupListeners(engine);
        await engine.start(strategyId, profile.deriv_token);
        setIsRunning(true);
      } finally {
        setIsConnecting(false);
      }
    },
    [profile, getEngine, setupListeners]
  );

  const stopSession = useCallback(async () => {
    const engine = getEngine();
    if (engine) {
      await engine.stop("Parado pelo usuário");
      setIsRunning(false);
    }
  }, [getEngine]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      // Don't stop engine on unmount — allow reconnection
    };
  }, []);

  return {
    session,
    logs,
    trades,
    ticks,
    currentTick,
    isRunning,
    isConnecting,
    startSession,
    stopSession,
  };
}
