/**
 * Market display name → Deriv API symbol mapping.
 *
 * The frontend saves the display name (e.g. "Volatility 10 (1s) Index")
 * to strategies.mercado_entrada. The Deriv API requires the symbol
 * (e.g. "1HZ10V") for tick subscriptions and contract proposals.
 *
 * This map is the single source of truth for this translation.
 */

const MARKET_SYMBOL_MAP: Record<string, string> = {
  // ── Índices Contínuos ──────────────────────────────────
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

  // ── Índices Daily Reset ────────────────────────────────
  "Bear Market Index": "RDBEAR",
  "Bull Market Index": "RDBULL",

  // ── Índices JUMP ───────────────────────────────────────
  "Jump 10 Index": "JD10",
  "Jump 25 Index": "JD25",
  "Jump 50 Index": "JD50",
  "Jump 75 Index": "JD75",
  "Jump 100 Index": "JD100",

  // ── Índices Crash/Boom ─────────────────────────────────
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

  // ── Criptomoedas ───────────────────────────────────────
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

  // ── Forex Majors ───────────────────────────────────────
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

/**
 * Convert a display name (from the DB) to the Deriv API symbol.
 * Returns null if the market is not recognized.
 */
export function resolveDerivSymbol(displayName: string): string | null {
  return MARKET_SYMBOL_MAP[displayName] ?? null;
}

/**
 * Reverse lookup: Deriv symbol → display name.
 */
export function resolveDisplayName(symbol: string): string | null {
  for (const [name, sym] of Object.entries(MARKET_SYMBOL_MAP)) {
    if (sym === symbol) return name;
  }
  return null;
}

/**
 * Check if a display name has a known Deriv symbol mapping.
 */
export function isValidMarket(displayName: string): boolean {
  return displayName in MARKET_SYMBOL_MAP;
}
