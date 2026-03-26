import { TickPipelineContext } from "../execution/strategyEngine/tickProcessor";

/**
 * Result returned by a single filter evaluation.
 */
export interface FilterResult {
  filterId: string;
  passed: boolean;
  reason: string;
  /** Optional suggested direction (some filters may recommend CALL/PUT) */
  suggestedDirection?: string;
  /** Optional suggested digit (for digit-based filters) */
  suggestedDigit?: number;
  /** Whether this filter was bypassed (veloz mode) */
  bypassed: boolean;
}

/**
 * A filter function evaluates a TickPipelineContext and returns a FilterResult.
 * Each filter receives:
 * - ctx: the full pipeline context (ticks, prices, digits, config, etc.)
 * - config: the resolved per-filter config for the current trading mode
 */
export type FilterFn = (
  ctx: TickPipelineContext,
  config: Record<string, unknown>,
) => FilterResult;
