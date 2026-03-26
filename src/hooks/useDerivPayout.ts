import { useState, useEffect, useRef } from "react";
import { DerivWebSocket } from "@/lib/derivWebSocket";
import { getConfigForTradeType } from "@/lib/derivConfig";

// Market display name → Deriv API symbol
const MARKET_SYMBOL_MAP: Record<string, string> = {
  "Volatility 10 (1s) Index": "1HZ10V",
  "Volatility 10 Index": "R_10",
  "Volatility 100 (1s) Index": "1HZ100V",
  "Volatility 100 Index": "R_100",
  "Volatility 15 (1s) Index": "1HZ15V",
  "Volatility 25 (1s) Index": "1HZ25V",
  "Volatility 25 Index": "R_25",
  "Volatility 30 (1s) Index": "1HZ30V",
  "Volatility 50 (1s) Index": "1HZ50V",
  "Volatility 50 Index": "R_50",
  "Volatility 75 (1s) Index": "1HZ75V",
  "Volatility 75 Index": "R_75",
  "Volatility 90 (1s) Index": "1HZ90V",
  "Bear Market Index": "RDBEAR",
  "Bull Market Index": "RDBULL",
  "Jump 10 Index": "JD10",
  "Jump 25 Index": "JD25",
  "Jump 50 Index": "JD50",
  "Jump 75 Index": "JD75",
  "Jump 100 Index": "JD100",
  "Boom 1000 Index": "BOOM1000",
  "Boom 300 Index": "BOOM300N",
  "Boom 500 Index": "BOOM500",
  "Boom 600 Index": "BOOM600N",
  "Boom 900 Index": "BOOM900N",
  "Crash 1000 Index": "CRASH1000",
  "Crash 300 Index": "CRASH300N",
  "Crash 500 Index": "CRASH500",
  "Crash 600 Index": "CRASH600N",
  "Crash 900 Index": "CRASH900N",
  "BTC/USD": "cryBTCUSD",
  "ETH/USD": "cryETHUSD",
  "LTC/USD": "cryLTCUSD",
  "XRP/USD": "cryXRPUSD",
  "BCH/USD": "cryBCHUSD",
  "ADA/USD": "cryADAUSD",
  "SOL/USD": "crySOLUSD",
  "DOT/USD": "cryDOTUSD",
  "DOGE/USD": "cryDOGEUSD",
  "LINK/USD": "cryLINKUSD",
  "AUD/USD": "frxAUDUSD",
  "EUR/GBP": "frxEURGBP",
  "EUR/JPY": "frxEURJPY",
  "EUR/USD": "frxEURUSD",
  "GBP/JPY": "frxGBPJPY",
  "GBP/USD": "frxGBPUSD",
  "NZD/USD": "frxNZDUSD",
  "USD/CAD": "frxUSDCAD",
  "USD/CHF": "frxUSDCHF",
  "USD/JPY": "frxUSDJPY",
};

const DURATION_UNIT_MAP: Record<string, string> = {
  ticks: "t",
  segundos: "s",
  minutos: "m",
};

export interface PayoutResult {
  payoutPct: number | null;
  payoutAmount: number | null;
  loading: boolean;
  error: string | null;
}

export function useDerivPayout(
  token: string | null,
  market: string,
  tradeType: string,
  direction: string,
  duration: string,
  durationUnit: string,
  stake: string,
  currency: string,
  digitPrediction: string,
): PayoutResult {
  const [payoutPct, setPayoutPct] = useState<number | null>(null);
  const [payoutAmount, setPayoutAmount] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const wsRef = useRef<DerivWebSocket | null>(null);
  const abortRef = useRef(0);
  const lastTokenRef = useRef<string | null>(null);

  useEffect(() => {
    // If token changed, close old WS
    if (lastTokenRef.current && lastTokenRef.current !== token) {
      if (wsRef.current) {
        try { wsRef.current.disconnect(); } catch { /* ignore */ }
        wsRef.current = null;
      }
    }
    lastTokenRef.current = token;

    const config = getConfigForTradeType(tradeType);
    if (!config) {
      setError("Tipo de operação não reconhecido");
      return;
    }

    const needsPrediction = config.needsDigitPrediction;
    const missing = [
      !token && "token",
      !market && "market",
      !tradeType && "tradeType",
      !direction && "direction",
      needsPrediction && !digitPrediction && "digitPrediction",
    ].filter(Boolean);
    
    if (missing.length > 0) {
      setPayoutPct(null);
      setPayoutAmount(null);
      setError(null);
      setLoading(false);
      return;
    }

    const symbol = MARKET_SYMBOL_MAP[market];
    if (!symbol) {
      setError("Mercado não reconhecido");
      return;
    }

    // Resolve contract type from direction
    let contractType = direction;
    const dirOption = config.directions.find((d) => d.label === direction);
    if (dirOption) {
      contractType = dirOption.contractType;
    }
    if (contractType === "BOTH" && config.directions.length > 1) {
      contractType = config.directions[0].contractType;
    }

    const defaultDurationUnit = config.supportedDurationUnits.includes("ticks") ? "ticks" : config.supportedDurationUnits[0] || "ticks";
    const resolvedDurationUnit = durationUnit || defaultDurationUnit;
    const dUnit = DURATION_UNIT_MAP[resolvedDurationUnit] || "t";
    const rawAmount = parseFloat(stake);
    const amount = (!isNaN(rawAmount) && rawAmount > 0) ? rawAmount : 1;
    const defaultDuration = resolvedDurationUnit === "ticks" ? 1 : 5;
    const rawDuration = parseInt(duration);
    const dur = !isNaN(rawDuration) && rawDuration > 0 ? rawDuration : defaultDuration;

    const requestId = ++abortRef.current;
    setLoading(true);
    setError(null);

    const doFetch = async () => {
      try {
        // Connect WS if needed
        if (!wsRef.current) {
          console.log("[useDerivPayout] Connecting WebSocket...");
          wsRef.current = new DerivWebSocket(token);
          await wsRef.current.connect();
          console.log("[useDerivPayout] WebSocket connected");
        }

        if (requestId !== abortRef.current) return;

        const proposalParams: Record<string, unknown> = {
          contract_type: contractType,
          symbol,
          duration: dur,
          duration_unit: dUnit,
          amount,
          basis: "stake",
          currency: currency || "USD",
        };

        if (config.needsDigitPrediction && digitPrediction) {
          proposalParams.barrier = digitPrediction;
        }

        const response = await wsRef.current.getProposal(proposalParams as any);

        if (requestId !== abortRef.current) return;

        if (response?.proposal) {
          const payout = parseFloat(response.proposal.payout);
          const pct = ((payout / amount) - 1) * 100;
          setPayoutPct(Math.round(pct * 100) / 100);
          setPayoutAmount(payout);
          setError(null);
        } else if (response?.error) {
          console.warn("[useDerivPayout] API error:", response.error);
          setError(response.error.message || "Erro ao obter payout");
          setPayoutPct(null);
          setPayoutAmount(null);
        }
      } catch (err: unknown) {
        if (requestId !== abortRef.current) return;
        const msg = err instanceof Error ? err.message : "Erro de conexão";
        console.error("[useDerivPayout] Error:", msg);
        setError(msg);
        setPayoutPct(null);
        setPayoutAmount(null);
        // Reset WS on error so next attempt reconnects
        if (wsRef.current) {
          try { wsRef.current.disconnect(); } catch { /* ignore */ }
        }
        wsRef.current = null;
      } finally {
        if (requestId === abortRef.current) {
          setLoading(false);
        }
      }
    };

    const timer = setTimeout(doFetch, 500);
    return () => clearTimeout(timer);
  }, [token, market, tradeType, direction, duration, durationUnit, stake, currency, digitPrediction]);

  // Cleanup WS on unmount
  useEffect(() => {
    return () => {
      if (wsRef.current) {
        try { wsRef.current.disconnect(); } catch { /* ignore */ }
        wsRef.current = null;
      }
    };
  }, []);

  return { payoutPct, payoutAmount, loading, error };
}
