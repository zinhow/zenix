import { SessionEngine, SessionType } from "./sessionTypes";
import { logger } from "../infra/logger";

const CTX = "SessionRouter";

/**
 * Central router: maps session_type → engine factory.
 * Only strategyEngine is registered now; others will be added as implemented.
 */
const engineRegistry = new Map<SessionType, () => SessionEngine>();

/**
 * Register an engine factory for a given session type.
 */
export function registerEngine(type: SessionType, factory: () => SessionEngine): void {
  engineRegistry.set(type, factory);
  logger.info(CTX, `Engine registered`, { type });
}

/**
 * Create the correct engine instance for a session type.
 * Throws if no engine is registered for that type.
 */
export function createEngine(type: SessionType): SessionEngine {
  const factory = engineRegistry.get(type);
  if (!factory) {
    throw new Error(`No engine registered for session type: ${type}`);
  }
  logger.info(CTX, `Creating engine`, { type });
  return factory();
}

/**
 * Check if an engine is available for a given session type.
 */
export function hasEngine(type: SessionType): boolean {
  return engineRegistry.has(type);
}
