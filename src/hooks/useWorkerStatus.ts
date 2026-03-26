import { useState, useEffect, useRef, useCallback } from "react";

export type WorkerStatus = "online" | "offline" | "checking" | "misconfigured";

export interface WorkerHealthResponse {
  status: string;
  uptime: number;
  timestamp: number;
  workerId?: string;
  backendProjectId?: string | null;
  commandPollIntervalMs?: number;
  commandTimeoutMs?: number;
}

export function resolveWorkerHealthStatus(
  health: WorkerHealthResponse,
  expectedProjectId?: string,
): WorkerStatus {
  if (
    expectedProjectId &&
    health.backendProjectId &&
    health.backendProjectId !== expectedProjectId
  ) {
    return "misconfigured";
  }

  return "online";
}

const POLL_INTERVAL_MS = 5000;
const TIMEOUT_MS = 4000;

/**
 * Polls the worker /health endpoint every 5 seconds.
 * @param workerUrl Base URL of the worker (e.g. "http://localhost:8080")
 */
export function useWorkerStatus(workerUrl?: string): {
  status: WorkerStatus;
  uptime: number | null;
  workerId: string | null;
  lastCheckedAt: number | null;
  checkNow: () => void;
} {
  const [status, setStatus] = useState<WorkerStatus>("checking");
  const [uptime, setUptime] = useState<number | null>(null);
  const [workerId, setWorkerId] = useState<string | null>(null);
  const [lastCheckedAt, setLastCheckedAt] = useState<number | null>(null);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const baseUrl = workerUrl || import.meta.env.VITE_WORKER_URL || "https://energetic-appreciation-production.up.railway.app";
  const expectedProjectId = import.meta.env.VITE_WORKER_BACKEND_PROJECT_ID || import.meta.env.VITE_SUPABASE_PROJECT_ID;

  const check = useCallback(async () => {
    if (!baseUrl) {
      setStatus("offline");
      return;
    }

    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), TIMEOUT_MS);

      const res = await fetch(`${baseUrl}/health`, {
        signal: controller.signal,
      });
      clearTimeout(timeout);

      if (res.ok) {
        const data: WorkerHealthResponse = await res.json();
        setStatus(resolveWorkerHealthStatus(data, expectedProjectId));
        setUptime(data.uptime);
        setWorkerId(data.workerId || null);
      } else {
        setStatus("offline");
        setUptime(null);
        setWorkerId(null);
      }
    } catch (err) {
      console.warn("[useWorkerStatus] Health check failed:", err instanceof Error ? err.message : err);
      setStatus("offline");
      setUptime(null);
      setWorkerId(null);
    }
    setLastCheckedAt(Date.now());
  }, [baseUrl, expectedProjectId]);

  useEffect(() => {
    check();
    intervalRef.current = setInterval(check, POLL_INTERVAL_MS);
    return () => {
      if (intervalRef.current) clearInterval(intervalRef.current);
    };
  }, [check]);

  return { status, uptime, workerId, lastCheckedAt, checkNow: check };
}
