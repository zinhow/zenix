import { getSupabase } from "./supabaseClient";
import { logger } from "./logger";
import { config } from "../config";
import { handleCommand } from "../sessions/sessionManager";
import { EngineCommand } from "../sessions/sessionTypes";

const CTX = "CommandListener";

let pollInterval: ReturnType<typeof setInterval> | null = null;
let isProcessing = false;

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), timeoutMs);

    promise
      .then((value) => {
        clearTimeout(timer);
        resolve(value);
      })
      .catch((error) => {
        clearTimeout(timer);
        reject(error);
      });
  });
}

/**
 * Start polling engine_commands for pending commands.
 */
export function startCommandListener(): void {
  if (pollInterval) {
    logger.warn(CTX, "Command listener already running");
    return;
  }

  logger.info(CTX, `Starting command listener (poll every ${config.worker.commandPollIntervalMs}ms)`);

  pollInterval = setInterval(pollCommands, config.worker.commandPollIntervalMs);

  // Run immediately on start
  pollCommands();
}

/**
 * Stop polling.
 */
export function stopCommandListener(): void {
  if (pollInterval) {
    clearInterval(pollInterval);
    pollInterval = null;
    logger.info(CTX, "Command listener stopped");
  }
}

/**
 * Poll for pending commands and process them sequentially.
 */
async function pollCommands(): Promise<void> {
  if (isProcessing) return; // prevent overlapping polls
  isProcessing = true;

  try {
    const supabase = getSupabase();

    const { data: commands, error } = await supabase
      .from("engine_commands")
      .select("*")
      .eq("status", "pending")
      .order("created_at", { ascending: true })
      .limit(10);

    if (error) {
      logger.error(CTX, "Failed to poll commands", {
        errorMessage: error.message,
        errorCode: error.code,
        errorDetails: error.details,
        errorHint: error.hint,
      });
      return;
    }

    if (!commands || commands.length === 0) return;

    logger.info(CTX, `Found ${commands.length} pending command(s)`);

    for (const cmd of commands as EngineCommand[]) {
      await processCommand(cmd);
    }
  } catch (err) {
    logger.error(CTX, "Unexpected error in poll cycle", { error: (err as Error).message });
  } finally {
    isProcessing = false;
  }
}

/**
 * Process a single command: mark processing → execute → mark completed/failed.
 */
async function processCommand(cmd: EngineCommand): Promise<void> {
  const supabase = getSupabase();

  const { data: claimedCommand, error: claimError } = await supabase
    .from("engine_commands")
    .update({ status: "processing" as const })
    .eq("id", cmd.id)
    .eq("status", "pending")
    .select("id")
    .maybeSingle();

  if (claimError) {
    logger.error(CTX, "Failed to claim command", {
      commandId: cmd.id,
      type: cmd.command_type,
      error: claimError.message,
    });
    return;
  }

  if (!claimedCommand) {
    logger.warn(CTX, "Command already claimed or no longer pending", {
      commandId: cmd.id,
      type: cmd.command_type,
    });
    return;
  }

  try {
    await withTimeout(
      handleCommand(cmd),
      config.worker.commandTimeoutMs,
      `Command timeout after ${config.worker.commandTimeoutMs}ms`,
    );

    // Mark as completed
    await supabase
      .from("engine_commands")
      .update({
        status: "completed" as const,
        processed_at: new Date().toISOString(),
        error_message: null,
      })
      .eq("id", cmd.id);

    logger.info(CTX, `Command completed`, { commandId: cmd.id, type: cmd.command_type });
  } catch (err) {
    const errorMessage = (err as Error).message;

    await supabase
      .from("engine_commands")
      .update({
        status: "failed" as const,
        error_message: errorMessage,
        processed_at: new Date().toISOString(),
      })
      .eq("id", cmd.id);

    logger.error(CTX, `Command failed`, { commandId: cmd.id, type: cmd.command_type, error: errorMessage });
  }
}
