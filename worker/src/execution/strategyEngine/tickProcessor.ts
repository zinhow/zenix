import { Tick } from "../../infra/circularBuffer";

/**
 * Pipeline: tick → tickProcessor → filterEngine → decisionEngine → contractExecutor
 */
export interface TickPipelineContext {
  tick: Tick;
  ticks: Tick[];
  prices: number[];
  digits: number[];
  tradeType: string;
  direction: string;
  strategyConfig: Record<string, unknown>;
  /** Per-filter config RESOLVED for the current trading mode */
  filtersConfig: Record<string, Record<string, unknown>>;
  filtersPct: number;
  /** Active filter IDs for this phase */
  activeFilterIds: string[];
  /** Current trading mode: veloz | normal | preciso */
  tradingMode: string;
}

/**
 * Represents a filter's tick requirement (from registry).
 * Each filter declares how many ticks it needs to evaluate.
 */
export interface FilterTickRequirement {
  filterId: string;
  requiredTicks: number;
}

/**
 * Calculate the minimum ticks needed before evaluating filters.
 * Returns the maximum requiredTicks among all active filters.
 * If no filters or all require 0, returns 0 (immediate evaluation).
 */
export function calculateRequiredTicks(requirements: FilterTickRequirement[]): number {
  if (requirements.length === 0) return 0;
  return Math.max(...requirements.map((r) => r.requiredTicks));
}

/**
 * Check if the tick buffer has enough data to evaluate filters.
 */
export function hasEnoughTicks(bufferSize: number, requiredTicks: number): boolean {
  return bufferSize >= requiredTicks;
}

/**
 * Resolve per-filter configs for the current trading mode.
 * Each filter's config may contain modeConfigs: { veloz: {...}, normal: {...}, preciso: {...} }.
 * This function extracts the correct mode's values and merges with top-level props (bypassVeloz).
 */
function resolveFiltersConfigForMode(
  rawConfig: Record<string, unknown>,
  tradingMode: string,
  strategyConfig: Record<string, unknown>,
  phase: "entrada" | "recuperacao",
): Record<string, Record<string, unknown>> {
  const resolved: Record<string, Record<string, unknown>> = {};
  const strategyDigitPrediction = strategyConfig[
    phase === "entrada" ? "digit_prediction_entrada" : "digit_prediction_recuperacao"
  ];

  for (const [filterId, filterCfg] of Object.entries(rawConfig)) {
    if (!filterCfg || typeof filterCfg !== "object") {
      resolved[filterId] = {};
      continue;
    }

    const cfg = filterCfg as Record<string, unknown>;
    const modeConfigs = cfg.modeConfigs as Record<string, Record<string, unknown>> | undefined;

    const modeValues = modeConfigs?.[tradingMode] || {};

    resolved[filterId] = {
      ...modeValues,
      bypassVeloz: cfg.bypassVeloz,
      strategyDigitPrediction,
    };
  }

  return resolved;
}

/**
 * Build pipeline context from a tick and session state.
 */
export function buildPipelineContext(
  tick: Tick,
  recentTicks: Tick[],
  strategyConfig: Record<string, unknown>,
  phase: "entrada" | "recuperacao",
  configPhase?: "entrada" | "recuperacao",
  tradingModeOverride?: string,
): TickPipelineContext {
  const prices = recentTicks.map((t) => t.price);
  const digits = recentTicks.map((t) => t.digit);

  const effectivePhase = configPhase ?? phase;
  const suffix = effectivePhase === "entrada" ? "_entrada" : "_recuperacao";
  const tradingMode = tradingModeOverride || (strategyConfig.modo_negociacao as string) || "normal";
  const rawFiltersConfig = (strategyConfig[`filtros${suffix}_config`] as Record<string, unknown>) || {};
  const phaseKey = effectivePhase === "entrada" ? "entrada" : "recuperacao";

  return {
    tick,
    ticks: recentTicks,
    prices,
    digits,
    tradeType: (strategyConfig[`tipo${suffix}`] as string) || "",
    direction: (strategyConfig[`direcao${suffix}`] as string) || "",
    strategyConfig,
    filtersConfig: resolveFiltersConfigForMode(rawFiltersConfig, tradingMode, strategyConfig, phaseKey),
    filtersPct: (strategyConfig[`filtros${suffix}_pct`] as number) || 100,
    activeFilterIds: (strategyConfig[`filtros${suffix}`] as string[]) || [],
    tradingMode,
  };
}
