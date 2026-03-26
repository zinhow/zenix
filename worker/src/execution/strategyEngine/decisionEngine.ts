import { FilterResult } from "../../filters/types";
import { TickPipelineContext } from "./tickProcessor";
import { logger } from "../../infra/logger";

const CTX = "DecisionEngine";

// ─── Types ─────────────────────────────────────────────────

/**
 * Final decision output from the decision engine.
 */
export interface TradeDecision {
  /** Whether the trade should be executed */
  shouldTrade: boolean;
  /** Human-readable reason for the decision */
  reason: string;
  /** Resolved final direction for the contract (e.g. "CALL", "PUT", "Over", "Under", "Even", "Odd") */
  resolvedDirection: string | null;
  /** Resolved digit prediction (for digit-based contracts) */
  resolvedDigit: number | null;
  /** Filter results summary */
  filterResults: FilterResult[];
  /** Percentage of filters that passed */
  passedPct: number;
}

/**
 * Direction vote from a single filter.
 */
interface DirectionVote {
  filterId: string;
  direction: string;
  source: "decisaoCompra" | "suggestedDirection";
}

// ─── Core Decision Logic ───────────────────────────────────

/**
 * Main entry point: given filter results + pipeline context, produce a final TradeDecision.
 *
 * Flow:
 * 1. Check filter pass percentage against threshold (filtros_pct)
 * 2. If threshold not met → block
 * 3. Resolve final direction:
 *    a. Collect direction votes from passed filters (via decisaoCompra + suggestedDirection)
 *    b. Apply conflict resolution rules
 *    c. Fall back to strategy base direction if no filter votes
 * 4. If direction is still empty → block (no direction = no trade)
 * 5. Return TradeDecision
 */
export function makeTradeDecision(
  filterResults: FilterResult[],
  ctx: TickPipelineContext,
): TradeDecision {
  // ── Step 1: Filter pass percentage ──────────────────────
  const { passed: passedCount, total, pct: passedPct } = computePassRate(filterResults);
  const requiredPct = ctx.filtersPct;

  if (total > 0 && passedPct < requiredPct) {
    const reason = `Filters blocked: ${passedCount}/${total} (${passedPct.toFixed(0)}% < ${requiredPct}%)`;
    logger.debug(CTX, reason);
    return {
      shouldTrade: false,
      reason,
      resolvedDirection: null,
      resolvedDigit: null,
      filterResults,
      passedPct,
    };
  }

  // ── Step 2: Resolve direction ───────────────────────────
  const strategyDirection = ctx.direction || "";
  const directionResult = resolveDirection(filterResults, ctx.filtersConfig, strategyDirection);

  if (directionResult.conflict) {
    const reason = `Direction conflict between filters: ${directionResult.conflictDetail}`;
    logger.warn(CTX, reason);
    return {
      shouldTrade: false,
      reason,
      resolvedDirection: null,
      resolvedDigit: null,
      filterResults,
      passedPct,
    };
  }

  const finalDirection = directionResult.direction;

  if (!finalDirection) {
    const reason = "No direction resolved — strategy has no base direction and no filter suggested one";
    logger.warn(CTX, reason);
    return {
      shouldTrade: false,
      reason,
      resolvedDirection: null,
      resolvedDigit: null,
      filterResults,
      passedPct,
    };
  }

  // ── Step 3: Resolve digit (for digit-based contracts) ───
  const resolvedDigit = resolveDigit(filterResults);

  // ── Step 4: Build success result ────────────────────────
  const reason = total > 0
    ? `Filters passed: ${passedCount}/${total} (${passedPct.toFixed(0)}% >= ${requiredPct}%) — direction: ${finalDirection}`
    : `No filters configured — trade allowed — direction: ${finalDirection}`;

  logger.info(CTX, reason);

  return {
    shouldTrade: true,
    reason,
    resolvedDirection: finalDirection,
    resolvedDigit,
    filterResults,
    passedPct,
  };
}

// ─── Pass Rate ─────────────────────────────────────────────

function computePassRate(results: FilterResult[]): { passed: number; total: number; pct: number } {
  const total = results.length;
  if (total === 0) return { passed: 0, total: 0, pct: 100 };
  const passed = results.filter((r) => r.passed).length;
  return { passed, total, pct: (passed / total) * 100 };
}

// ─── Direction Resolution ──────────────────────────────────

interface DirectionResolution {
  direction: string | null;
  conflict: boolean;
  conflictDetail?: string;
}

/**
 * Resolve the final trade direction from filter results and per-filter decisaoCompra config.
 *
 * Rules:
 * 1. Only PASSED filters participate in direction voting.
 * 2. For each passed filter that has a `decisaoCompra` in its config:
 *    - If decisaoCompra is a specific direction (e.g. "Over", "Rise", "Call") → vote for that direction.
 *    - If decisaoCompra is "Ambos" → use the filter's `suggestedDirection` if available; skip otherwise.
 *    - If decisaoCompra is empty or missing → inherit strategy direction (no vote).
 * 3. Filters without `decisaoCompra` config: if they have `suggestedDirection`, it's treated as advisory
 *    but does NOT override the strategy direction unless the filter explicitly set decisaoCompra = "Ambos".
 * 4. Conflict resolution:
 *    - If all votes agree → use the voted direction.
 *    - If votes conflict (e.g. one says "CALL", another says "PUT") → block entry.
 *    - If no votes → fall back to strategy base direction.
 * 5. Direction normalization: map common aliases to canonical forms.
 */
function resolveDirection(
  results: FilterResult[],
  filtersConfig: Record<string, Record<string, unknown>>,
  strategyDirection: string,
): DirectionResolution {
  const votes: DirectionVote[] = [];

  for (const result of results) {
    // Only passed filters vote
    if (!result.passed || result.bypassed) continue;

    const filterCfg = filtersConfig[result.filterId] || {};
    const decisao = String(filterCfg.decisaoCompra || "").trim();

    if (!decisao) {
      // No decisaoCompra set → inherit strategy direction, no explicit vote
      continue;
    }

    if (decisao === "Ambos") {
      // "Ambos" = follow the filter's suggestedDirection
      if (result.suggestedDirection) {
        votes.push({
          filterId: result.filterId,
          direction: normalizeDirection(result.suggestedDirection),
          source: "suggestedDirection",
        });
      }
      // If no suggestedDirection, this filter has no opinion → skip
      continue;
    }

    // Specific direction chosen in UI
    votes.push({
      filterId: result.filterId,
      direction: normalizeDirection(decisao),
      source: "decisaoCompra",
    });
  }

  // No votes → use strategy direction
  if (votes.length === 0) {
    return {
      direction: normalizeDirection(strategyDirection) || null,
      conflict: false,
    };
  }

  // Check for conflicts among votes
  const uniqueDirections = new Set(votes.map((v) => v.direction));

  if (uniqueDirections.size === 1) {
    // All votes agree
    return {
      direction: votes[0].direction,
      conflict: false,
    };
  }

  // Multiple different directions → conflict
  const detail = votes
    .map((v) => `${v.filterId}→${v.direction}(${v.source})`)
    .join(", ");

  return {
    direction: null,
    conflict: true,
    conflictDetail: detail,
  };
}

// ─── Digit Resolution ──────────────────────────────────────

/**
 * Resolve a suggested digit from filter results.
 * Takes the first suggestedDigit from a passed, non-bypassed filter.
 */
function resolveDigit(results: FilterResult[]): number | null {
  for (const r of results) {
    if (r.passed && !r.bypassed && r.suggestedDigit !== undefined) {
      return r.suggestedDigit;
    }
  }
  return null;
}

// ─── Direction Normalization ───────────────────────────────

/**
 * Normalize direction strings to canonical forms used by Deriv API.
 * Maps UI labels to contract-level direction values.
 */
function normalizeDirection(raw: string): string {
  if (!raw) return "";
  const upper = raw.toUpperCase().trim();

  // Rise/Fall family
  if (upper === "RISE" || upper === "CALL") return "CALL";
  if (upper === "FALL" || upper === "PUT") return "PUT";

  // Higher/Lower
  if (upper === "HIGHER") return "CALL";
  if (upper === "LOWER") return "PUT";

  // Digit Over/Under
  if (upper === "OVER" || upper === "DIGITOVER") return "DIGITOVER";
  if (upper === "UNDER" || upper === "DIGITUNDER") return "DIGITUNDER";

  // Digit Even/Odd
  if (upper === "EVEN" || upper === "DIGITEVEN") return "DIGITEVEN";
  if (upper === "ODD" || upper === "DIGITODD") return "DIGITODD";

  // Digit Matches/Differs
  if (upper === "MATCHES" || upper === "DIGITMATCH") return "DIGITMATCH";
  if (upper === "DIFFERS" || upper === "DIGITDIFF") return "DIGITDIFF";

  // Touch/No Touch
  if (upper === "TOUCH" || upper === "ONETOUCH") return "ONETOUCH";
  if (upper === "NO TOUCH" || upper === "NOTOUCH") return "NOTOUCH";

  // Ends In/Out
  if (upper === "ENDS IN" || upper === "EXPIRYRANGE") return "EXPIRYRANGE";
  if (upper === "ENDS OUT" || upper === "EXPIRYMISS") return "EXPIRYMISS";

  // Crash/Boom (up/down)
  if (upper === "UP") return "CALL";
  if (upper === "DOWN") return "PUT";

  // Reset Call/Put
  if (upper === "RESET CALL" || upper === "RESETCALL") return "RESETCALL";
  if (upper === "RESET PUT" || upper === "RESETPUT") return "RESETPUT";

  // High/Low Tick
  if (upper === "HIGH TICK" || upper === "TICKHIGH") return "TICKHIGH";
  if (upper === "LOW TICK" || upper === "TICKLOW") return "TICKLOW";

  // Accumulator
  if (upper === "ACCUMULATOR" || upper === "ACCU") return "ACCU";

  // If nothing matches, return as-is (uppercase)
  return upper;
}
