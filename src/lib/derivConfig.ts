// Deriv trade type → direction options mapping based on Deriv API contract types

export interface DirectionOption {
  label: string;
  contractType: string; // Deriv API contract_type
}

// Contract family determines which extra fields are required
export type ContractFamily = "digits" | "directional" | "barrier" | "doubleBarrier" | "noExpiry";

// Duration units supported by contract
export type DurationUnit = "ticks" | "seconds" | "minutes";

export interface TradeTypeConfig {
  directions: DirectionOption[];
  needsDigitPrediction: boolean; // Show digit 0-9 selector
  digitLabel?: string; // Custom label for the digit/barrier field
  autoReturn: boolean; // Return is fetched from API
  contractFamily: ContractFamily;
  requiresBarrier: boolean;
  requiresDoubleBarrier: boolean;
  supportedDurationUnits: DurationUnit[];
}

// Maps each trade type (from TradeTypeSelector) to its Deriv API configuration
export const tradeTypeConfigs: Record<string, TradeTypeConfig> = {
  // ===== DIGITS =====
  "Over / Under": {
    directions: [
      { label: "Over", contractType: "DIGITOVER" },
      { label: "Under", contractType: "DIGITUNDER" },
      { label: "Ambos", contractType: "BOTH" },
    ],
    needsDigitPrediction: true,
    digitLabel: "Previsão do último dígito",
    autoReturn: true,
    contractFamily: "digits",
    requiresBarrier: false,
    requiresDoubleBarrier: false,
    supportedDurationUnits: ["ticks"],
  },
  "Matches / Differs": {
    directions: [
      { label: "Matches", contractType: "DIGITMATCH" },
      { label: "Differs", contractType: "DIGITDIFF" },
      { label: "Ambos", contractType: "BOTH" },
    ],
    needsDigitPrediction: true,
    digitLabel: "Previsão do último dígito",
    autoReturn: true,
    contractFamily: "digits",
    requiresBarrier: false,
    requiresDoubleBarrier: false,
    supportedDurationUnits: ["ticks"],
  },
  "Even / Odd": {
    directions: [
      { label: "Even", contractType: "DIGITEVEN" },
      { label: "Odd", contractType: "DIGITODD" },
      { label: "Ambos", contractType: "BOTH" },
    ],
    needsDigitPrediction: false,
    autoReturn: true,
    contractFamily: "digits",
    requiresBarrier: false,
    requiresDoubleBarrier: false,
    supportedDurationUnits: ["ticks"],
  },

  // ===== DIRECTIONAL =====
  "Rise/Fall Equal": {
    directions: [
      { label: "Rise", contractType: "CALLE" },
      { label: "Fall", contractType: "PUTE" },
      { label: "Ambos", contractType: "BOTH" },
    ],
    needsDigitPrediction: false,
    autoReturn: true,
    contractFamily: "directional",
    requiresBarrier: false,
    requiresDoubleBarrier: false,
    supportedDurationUnits: ["ticks", "seconds", "minutes"],
  },
  "Rise / Fall": {
    directions: [
      { label: "Rise", contractType: "CALL" },
      { label: "Fall", contractType: "PUT" },
      { label: "Ambos", contractType: "BOTH" },
    ],
    needsDigitPrediction: false,
    autoReturn: true,
    contractFamily: "directional",
    requiresBarrier: false,
    requiresDoubleBarrier: false,
    supportedDurationUnits: ["ticks", "seconds", "minutes"],
  },
  "Reset Call / Put": {
    directions: [
      { label: "Reset Call", contractType: "RESETCALL" },
      { label: "Reset Put", contractType: "RESETPUT" },
      { label: "Ambos", contractType: "BOTH" },
    ],
    needsDigitPrediction: false,
    autoReturn: true,
    contractFamily: "directional",
    requiresBarrier: false,
    requiresDoubleBarrier: false,
    supportedDurationUnits: ["ticks", "seconds", "minutes"],
  },
  "High / Low Ticks": {
    directions: [
      { label: "High Tick", contractType: "TICKHIGH" },
      { label: "Low Tick", contractType: "TICKLOW" },
      { label: "Ambos", contractType: "BOTH" },
    ],
    needsDigitPrediction: false,
    autoReturn: true,
    contractFamily: "directional",
    requiresBarrier: false,
    requiresDoubleBarrier: false,
    supportedDurationUnits: ["ticks"],
  },

  // ===== BARRIER (single) =====
  "High / Low": {
    directions: [
      { label: "Higher", contractType: "CALL" },
      { label: "Lower", contractType: "PUT" },
      { label: "Ambos", contractType: "BOTH" },
    ],
    needsDigitPrediction: false,
    digitLabel: "Barreira",
    autoReturn: true,
    contractFamily: "barrier",
    requiresBarrier: true,
    requiresDoubleBarrier: false,
    supportedDurationUnits: ["seconds", "minutes"],
  },
  "Touch / No Touch": {
    directions: [
      { label: "Touch", contractType: "ONETOUCH" },
      { label: "No Touch", contractType: "NOTOUCH" },
      { label: "Ambos", contractType: "BOTH" },
    ],
    needsDigitPrediction: false,
    digitLabel: "Barreira",
    autoReturn: true,
    contractFamily: "barrier",
    requiresBarrier: true,
    requiresDoubleBarrier: false,
    supportedDurationUnits: ["seconds", "minutes"],
  },

  // ===== DOUBLE BARRIER =====
  "Ends In / Ends Out": {
    directions: [
      { label: "Ends In", contractType: "EXPIRYRANGE" },
      { label: "Ends Out", contractType: "EXPIRYMISS" },
      { label: "Ambos", contractType: "BOTH" },
    ],
    needsDigitPrediction: false,
    autoReturn: true,
    contractFamily: "doubleBarrier",
    requiresBarrier: false,
    requiresDoubleBarrier: true,
    supportedDurationUnits: ["seconds", "minutes"],
  },
  "Ends In / Ends Out (Expiry)": {
    directions: [
      { label: "Ends In", contractType: "EXPIRYRANGEE" },
      { label: "Ends Out", contractType: "EXPIRYMISSE" },
      { label: "Ambos", contractType: "BOTH" },
    ],
    needsDigitPrediction: false,
    autoReturn: true,
    contractFamily: "doubleBarrier",
    requiresBarrier: false,
    requiresDoubleBarrier: true,
    supportedDurationUnits: ["seconds", "minutes"],
  },

  // ===== NO EXPIRY =====
  "Multipliers": {
    directions: [
      { label: "Up", contractType: "MULTUP" },
      { label: "Down", contractType: "MULTDOWN" },
      { label: "Ambos", contractType: "BOTH" },
    ],
    needsDigitPrediction: false,
    autoReturn: false,
    contractFamily: "noExpiry",
    requiresBarrier: false,
    requiresDoubleBarrier: false,
    supportedDurationUnits: [],
  },
  "Accumulators": {
    directions: [
      { label: "Accumulator", contractType: "ACCU" },
    ],
    needsDigitPrediction: false,
    autoReturn: false,
    contractFamily: "noExpiry",
    requiresBarrier: false,
    requiresDoubleBarrier: false,
    supportedDurationUnits: [],
  },
};

export const getConfigForTradeType = (tradeType: string): TradeTypeConfig | null => {
  return tradeTypeConfigs[tradeType] || null;
};

// ===== Market → Allowed Trade Types (based on Deriv API contracts_for) =====
// Synthetic indices (Volatility, Daily Reset, Jump) support digits + directional + barrier + double barrier
// Crash/Boom only support multipliers and directional (no digits)
// Crypto supports directional + barrier + multipliers (no digits)
// Forex supports directional + barrier + double barrier + multipliers (no digits)

const allDigits = ["Over / Under", "Matches / Differs", "Even / Odd"];
const allDirectional = ["Rise/Fall Equal", "Rise / Fall", "Reset Call / Put", "High / Low Ticks", "High / Low"];
const allBarrier = ["Touch / No Touch"];
const allDoubleBarrier = ["Ends In / Ends Out", "Ends In / Ends Out (Expiry)"];
const allNoExpiry = ["Multipliers", "Accumulators"];

type MarketCategory = "volatility_indices" | "daily_reset" | "jump_indices" | "crash_boom" | "crypto" | "forex";

const marketCategoryTradeTypes: Record<MarketCategory, string[]> = {
  volatility_indices: [...allDigits, ...allDirectional, ...allBarrier, ...allDoubleBarrier, ...allNoExpiry],
  daily_reset: ["Rise / Fall", "Rise/Fall Equal", "High / Low", "Touch / No Touch", "Ends In / Ends Out"],
  jump_indices: [...allDigits, ...allDirectional, ...allBarrier, ...allDoubleBarrier],
  crash_boom: ["Rise / Fall", "Rise/Fall Equal", "Multipliers"],
  crypto: ["Rise / Fall", "Rise/Fall Equal", "High / Low", "Touch / No Touch", "Multipliers"],
  forex: ["Rise / Fall", "Rise/Fall Equal", "High / Low", "Touch / No Touch", "Ends In / Ends Out", "Ends In / Ends Out (Expiry)", "Multipliers"],
};

export function getMarketCategory(market: string): MarketCategory | null {
  if (!market) return null;
  if (market.startsWith("Volatility")) return "volatility_indices";
  if (market.includes("Bear Market") || market.includes("Bull Market")) return "daily_reset";
  if (market.startsWith("Jump")) return "jump_indices";
  if (market.startsWith("Boom") || market.startsWith("Crash")) return "crash_boom";
  if (market.includes("/USD") && !market.includes("EUR") && !market.includes("GBP") && !market.includes("AUD") && !market.includes("NZD") && !market.includes("CAD") && !market.includes("CHF") && !market.includes("JPY")) {
    // Crypto pairs like BTC/USD, ETH/USD etc.
    return "crypto";
  }
  // Forex pairs
  if (market.includes("/")) return "forex";
  return null;
}

export function getAllowedTradeTypes(market: string): string[] | null {
  const cat = getMarketCategory(market);
  if (!cat) return null; // No market selected = all allowed
  return marketCategoryTradeTypes[cat];
}

// Helper: get contract family label in Portuguese
export const contractFamilyLabel: Record<ContractFamily, string> = {
  digits: "Dígitos",
  directional: "Direcional",
  barrier: "Barreira",
  doubleBarrier: "Duas Barreiras",
  noExpiry: "Sem Expiração",
};

// Helper: get duration unit label
export const durationUnitLabel: Record<DurationUnit, string> = {
  ticks: "Ticks",
  seconds: "Segundos",
  minutes: "Minutos",
};
