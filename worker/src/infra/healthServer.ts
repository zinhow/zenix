import http from "node:http";
import { logger } from "./logger";
import { config, getSupabaseProjectId } from "../config";

const CTX = "HealthServer";
const startedAt = Date.now();

let server: http.Server | null = null;

export function startHealthServer(port: number = 8080): void {
  server = http.createServer((_req, res) => {
    // CORS headers for browser access
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");

    if (_req.method === "OPTIONS") {
      res.writeHead(204);
      res.end();
      return;
    }

    if (_req.url === "/health" && _req.method === "GET") {
      const body = JSON.stringify({
        status: "ok",
        uptime: Math.floor((Date.now() - startedAt) / 1000),
        timestamp: Date.now(),
        workerId: process.env.WORKER_ID || "unknown",
        backendProjectId: getSupabaseProjectId(),
        commandPollIntervalMs: config.worker.commandPollIntervalMs,
        commandTimeoutMs: config.worker.commandTimeoutMs,
      });
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(body);
      return;
    }

    res.writeHead(404);
    res.end("Not Found");
  });

  server.listen(port, () => {
    logger.info(CTX, `Health server listening on port ${port}`);
  });
}

export function stopHealthServer(): void {
  if (server) {
    server.close();
    server = null;
  }
}
