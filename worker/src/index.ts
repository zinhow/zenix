import { config, validateConfig } from "./config";
import { logger } from "./infra/logger";
import { startCommandListener, stopCommandListener } from "./infra/commandListener";
import { recoverSessions } from "./sessions/sessionManager";
import { registerEngine } from "./sessions/sessionRouter";
import { StrategyEngine } from "./execution/strategyEngine/index";
import { startHealthServer, stopHealthServer } from "./infra/healthServer";
import { activeSessions } from "./sessions/activeSessions";
import { setShutdownInProgress } from "./infra/shutdownFlag";
// Auto-register all implemented filter functions
import "./filters/impl/index";

const CTX = "Worker";

async function main(): Promise<void> {
  logger.info(CTX, "=== Zenix Execution Engine starting ===");
  logger.info(CTX, `Worker ID: ${config.worker.id}`);
  logger.info(CTX, `SUPABASE_URL configured: ${config.supabase.url ? "YES" : "MISSING"}`);
  logger.info(CTX, `SERVICE_ROLE_KEY configured: ${config.supabase.serviceRoleKey ? "YES" : "MISSING"}`);

  // Validate environment
  validateConfig();

  // Register available engines
  registerEngine("strategy", () => new StrategyEngine());

  // Recovery: restore sessions that were running before restart
  logger.info(CTX, "Starting session recovery...");
  await recoverSessions();

  // Start listening for new commands
  startCommandListener();

  // Start HTTP health server
  const healthPort = Number(process.env.HEALTH_PORT) || 8080;
  startHealthServer(healthPort);

  logger.info(CTX, "=== Zenix Execution Engine ready ===");
}

// Graceful shutdown — preserves sessions for recovery on next boot
function handleShutdown(signal: string): void {
  setShutdownInProgress(true);

  const sessionCount = activeSessions.count();
  const sessionIds = activeSessions.getAll().map((r) => r.sessionId);

  logger.warn(CTX, `Worker shutdown detected — preserving ${sessionCount} active session(s) for recovery`, {
    signal,
    activeSessions: sessionIds,
    reason: "process_signal",
  });

  // Stop accepting new commands
  stopCommandListener();
  stopHealthServer();

  // Disconnect resources WITHOUT finalizing sessions
  // Sessions remain as running/paused in DB for recoverSessions() on next boot
  for (const runtime of activeSessions.getAll()) {
    try {
      // Clear timers
      if (runtime.pausaTimer) {
        clearTimeout(runtime.pausaTimer);
        runtime.pausaTimer = null;
      }
      if (runtime.heartbeatTimer) {
        clearInterval(runtime.heartbeatTimer);
        runtime.heartbeatTimer = null;
      }

      // Disconnect deriv (fire-and-forget)
      if (runtime.tickStream) {
        runtime.tickStream.destroy().catch(() => {});
        runtime.tickStream = null;
      }
      if (runtime.derivClient) {
        runtime.derivClient.disconnect().catch(() => {});
        runtime.derivClient = null;
      }

      logger.info(CTX, `Resources released for session (NOT finalized)`, {
        sessionId: runtime.sessionId,
        status: runtime.status,
      });
    } catch (err) {
      logger.error(CTX, `Error releasing resources for session`, {
        sessionId: runtime.sessionId,
        error: (err as Error).message,
      });
    }
  }

  // Give time for fire-and-forget disconnections
  setTimeout(() => {
    logger.info(CTX, "Shutdown complete — sessions preserved for recovery");
    process.exit(0);
  }, 3000);
}

process.on("SIGTERM", () => handleShutdown("SIGTERM"));
process.on("SIGINT", () => handleShutdown("SIGINT"));

process.on("unhandledRejection", (reason) => {
  logger.error(CTX, "Unhandled rejection", { reason: String(reason) });
});

process.on("uncaughtException", (err) => {
  logger.error(CTX, "Uncaught exception", { error: err.message, stack: err.stack });
  process.exit(1);
});

main().catch((err) => {
  logger.error(CTX, "Fatal error during startup", { error: err.message });
  process.exit(1);
});
