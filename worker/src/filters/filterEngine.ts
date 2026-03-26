import { TickPipelineContext } from "../execution/strategyEngine/tickProcessor";
import { FilterResult, FilterFn } from "./types";
import { stripForbiddenFields } from "./configValidator";
import { logger } from "../infra/logger";

const CTX = "FilterEngine";

/**
 * Map of filter ID → evaluation function.
 * Filters register themselves here via registerFilter().
 * Unregistered filters are treated as NOT IMPLEMENTED and auto-pass.
 */
const filterFunctions = new Map<string, FilterFn>();

/**
 * Register a filter implementation.
 * Called once per filter at module load time.
 */
export function registerFilter(filterId: string, fn: FilterFn): void {
  filterFunctions.set(filterId, fn);
}

/**
 * Evaluate all active filters for the current pipeline context.
 *
 * Flow:
 * 1. Iterate activeFilterIds from the context
 * 2. For each filter:
 *    a. If VELOZ mode + bypassVeloz → PASS immediately (bypassed=true)
 *    b. If filter function not registered → PASS with warning (not implemented yet)
 *    c. Otherwise → call filter function with resolved config
 * 3. Return array of FilterResult
 *
 * Bypassed filters count as PASS in the percentage calculation.
 */
export function evaluateFilters(ctx: TickPipelineContext): FilterResult[] {
  const results: FilterResult[] = [];

  // VELOZ mode: bypass ALL filters immediately — no analysis
  if (ctx.tradingMode === "veloz") {
    logger.info(CTX, `VELOZ mode — bypassing all ${ctx.activeFilterIds.length} filters`);
    for (const filterId of ctx.activeFilterIds) {
      results.push({
        filterId,
        passed: true,
        reason: "Bypassed in VELOZ mode (all filters)",
        bypassed: true,
      });
    }
    return results;
  }

  for (const filterId of ctx.activeFilterIds) {
    const filterConfig = ctx.filtersConfig[filterId] || {};

    // 0. Runtime blindagem: strip forbidden fields before evaluation
    stripForbiddenFields(filterId, filterConfig);

    // 1. Check if filter is implemented — FAIL for safety
    const fn = filterFunctions.get(filterId);
    if (!fn) {
      logger.error(CTX, `Filter not implemented — BLOCKING entry for safety`, { filterId });
      results.push({
        filterId,
        passed: false,
        reason: "Filter not implemented — blocked for safety",
        bypassed: false,
      });
      continue;
    }

    // 2. Evaluate filter
    try {
      const result = fn(ctx, filterConfig);
      results.push(result);
    } catch (err) {
      logger.error(CTX, `Filter threw error`, {
        filterId,
        error: (err as Error).message,
      });
      results.push({
        filterId,
        passed: false,
        reason: `Error: ${(err as Error).message}`,
        bypassed: false,
      });
    }
  }

  return results;
}

/**
 * Check if a filter has a registered implementation.
 */
export function isFilterImplemented(filterId: string): boolean {
  return filterFunctions.has(filterId);
}

/**
 * Get list of all registered (implemented) filter IDs.
 */
export function getImplementedFilterIds(): string[] {
  return Array.from(filterFunctions.keys());
}
