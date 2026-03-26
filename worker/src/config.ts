// Environment variables are injected by the runtime/container.
// Avoid a hard dependency on dotenv here so the worker can compile even when
// its local node_modules are not installed separately.

export const config = {
  supabase: {
    url: process.env.SUPABASE_URL || "",
    serviceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY || "",
  },
  deriv: {
    appId: Number(process.env.DERIV_APP_ID) || 66294,
    wsUrl: process.env.DERIV_WS_URL || "wss://ws.derivws.com/websockets/v3",
  },
  worker: {
    id: process.env.WORKER_ID || `worker-${Date.now()}`,
    commandPollIntervalMs: Number(process.env.COMMAND_POLL_INTERVAL_MS) || 800,
    heartbeatIntervalMs: Number(process.env.HEARTBEAT_INTERVAL_MS) || 5000,
    commandTimeoutMs: Number(process.env.COMMAND_TIMEOUT_MS) || 45000,
  },
};

export function getSupabaseProjectId(): string | null {
  if (!config.supabase.url) return null;

  try {
    const hostname = new URL(config.supabase.url).hostname;
    const projectId = hostname.split(".")[0];
    return projectId || null;
  } catch {
    return null;
  }
}

export function validateConfig(): void {
  if (!config.supabase.url) throw new Error("SUPABASE_URL is required");
  if (!config.supabase.serviceRoleKey) throw new Error("SUPABASE_SERVICE_ROLE_KEY is required");
  if (!getSupabaseProjectId()) throw new Error("SUPABASE_URL is invalid");
}
