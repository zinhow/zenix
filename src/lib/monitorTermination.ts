export type MonitorTerminationReason =
  | "stop_gain"
  | "stop_loss"
  | "stop_blindado"
  | "manual"
  | "error"
  | "unknown";

export interface TerminalLogLike {
  event_type?: string | null;
  title?: string | null;
  message?: string | null;
}

export const TERMINAL_STATUSES = ["stopped", "completed", "error"] as const;
export type TerminalStatus = typeof TERMINAL_STATUSES[number];
export const LAST_ENDED_SESSION_KEY = "zenix_last_ended_session_id";

export function isTerminalStatus(status: string | null | undefined): status is TerminalStatus {
  return !!status && (TERMINAL_STATUSES as readonly string[]).includes(status);
}

interface TerminalReasonMatcher {
  reason: MonitorTerminationReason;
  matches: (log: TerminalLogLike) => boolean;
}

const includesText = (value: string | null | undefined, expected: string) =>
  (value || "").toLowerCase().includes(expected.toLowerCase());

const TERMINATION_REASON_PRIORITY: TerminalReasonMatcher[] = [
  {
    reason: "stop_gain",
    matches: (log) => ["stop_gain_triggered", "stop_gain"].includes(String(log.event_type || "")),
  },
  {
    reason: "stop_blindado",
    matches: (log) => ["stop_blindado_triggered", "blindado_triggered", "stop_blindado"].includes(String(log.event_type || "")),
  },
  {
    reason: "stop_loss",
    matches: (log) => ["stop_loss_triggered", "stop_loss", "balance_insufficient"].includes(String(log.event_type || "")),
  },
  {
    reason: "manual",
    matches: (log) => {
      const eventType = String(log.event_type || "");
      return eventType === "manual_stop"
        || (eventType === "session_stopped"
          && (
            includesText(log.message, "usuário")
            || includesText(log.message, "manual")
            || includesText(log.title, "manual")
          ));
    },
  },
  {
    reason: "error",
    matches: (log) => [
      "fatal_deriv_error",
      "critical_execution_error",
      "forced_shutdown",
      "fatal_error",
      "error",
      "stake_blocked",
    ].includes(String(log.event_type || "")),
  },
];

export function resolveTerminationReasonFromLogs(logs: TerminalLogLike[]): MonitorTerminationReason {
  for (const matcher of TERMINATION_REASON_PRIORITY) {
    if (logs.some((log) => matcher.matches(log))) {
      return matcher.reason;
    }
  }

  return "unknown";
}

interface FetchTerminationReasonWithRetryOptions {
  sessionId: string;
  existingLogs: TerminalLogLike[];
  fetchLogs: (sessionId: string) => Promise<TerminalLogLike[]>;
  maxRetries?: number;
  delayMs?: number;
  sleep?: (ms: number) => Promise<void>;
}

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export async function fetchTerminationReasonWithRetry({
  sessionId,
  existingLogs,
  fetchLogs,
  maxRetries = 3,
  delayMs = 800,
  sleep = defaultSleep,
}: FetchTerminationReasonWithRetryOptions): Promise<{
  reason: MonitorTerminationReason;
  freshLogs: TerminalLogLike[];
}> {
  const immediateReason = resolveTerminationReasonFromLogs(existingLogs);
  if (immediateReason !== "unknown") {
    return { reason: immediateReason, freshLogs: existingLogs };
  }

  let latestLogs = existingLogs;

  for (let attempt = 0; attempt < maxRetries; attempt += 1) {
    await sleep(delayMs);

    const fetchedLogs = await fetchLogs(sessionId);
    if (fetchedLogs.length > 0) {
      latestLogs = fetchedLogs;
    }

    const resolvedReason = resolveTerminationReasonFromLogs(latestLogs);
    if (resolvedReason !== "unknown") {
      return { reason: resolvedReason, freshLogs: latestLogs };
    }
  }

  return { reason: "unknown", freshLogs: latestLogs };
}
