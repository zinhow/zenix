import { SessionRuntime } from "./sessionTypes";
import { logger } from "../infra/logger";

const CTX = "ActiveSessions";

/**
 * In-memory store of all currently active session runtimes.
 * Supports multiple simultaneous sessions.
 */
const sessions = new Map<string, SessionRuntime>();

export const activeSessions = {
  get(sessionId: string): SessionRuntime | undefined {
    return sessions.get(sessionId);
  },

  set(sessionId: string, runtime: SessionRuntime): void {
    sessions.set(sessionId, runtime);
    logger.info(CTX, `Session registered`, { sessionId, type: runtime.sessionType });
  },

  delete(sessionId: string): boolean {
    const existed = sessions.delete(sessionId);
    if (existed) {
      logger.info(CTX, `Session removed`, { sessionId });
    }
    return existed;
  },

  has(sessionId: string): boolean {
    return sessions.has(sessionId);
  },

  getAll(): SessionRuntime[] {
    return Array.from(sessions.values());
  },

  getByUserId(userId: string): SessionRuntime[] {
    return Array.from(sessions.values()).filter((s) => s.userId === userId);
  },

  count(): number {
    return sessions.size;
  },

  clear(): void {
    sessions.clear();
    logger.info(CTX, "All sessions cleared");
  },
};
