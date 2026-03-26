import WebSocket from "ws";
import { logger } from "../infra/logger";
import { config } from "../config";

const CTX = "DerivClient";

/**
 * Connection state lifecycle.
 */
export type DerivConnectionState =
  | "disconnected"
  | "connecting"
  | "connected"
  | "authorizing"
  | "authorized"
  | "closing";

/**
 * Callback types for the client.
 */
export interface DerivClientCallbacks {
  /** Called when connection is authorized and ready */
  onReady?: () => void;
  /** Called on every incoming message (raw parsed JSON) */
  onMessage?: (msg: Record<string, unknown>) => void;
  /** Called when connection is lost (before reconnect attempt) */
  onDisconnect?: (reason: string) => void;
  /** Called on fatal error (after max retries exhausted) */
  onFatalError?: (error: string) => void;
}

/**
 * Configuration for reconnection behavior.
 */
interface ReconnectConfig {
  maxRetries: number;
  baseDelayMs: number;
  maxDelayMs: number;
}

const DEFAULT_RECONNECT: ReconnectConfig = {
  maxRetries: 10,
  baseDelayMs: 1000,
  maxDelayMs: 30000,
};

/**
 * DerivClient — persistent WebSocket connection to Deriv API.
 *
 * Lifecycle: connect → authorize → ready
 * Each session gets its own DerivClient instance (isolated connections).
 *
 * Features:
 * - Automatic authorization on connect
 * - Exponential backoff reconnect
 * - Ping/pong keepalive
 * - Structured logging
 * - Prepared for future proposal/buy calls
 */
export class DerivClient {
  private ws: WebSocket | null = null;
  private state: DerivConnectionState = "disconnected";
  private token: string;
  private sessionId: string;
  private callbacks: DerivClientCallbacks;

  private reconnectAttempts = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private reconnectConfig: ReconnectConfig;
  private intentionalClose = false;

  /** Pending request resolvers keyed by req_id */
  private pendingRequests = new Map<
    number,
    { resolve: (data: Record<string, unknown>) => void; reject: (err: Error) => void }
  >();
  private reqIdCounter = 1;

  /** Extra message listeners (survives reconnect). Used by contractExecutor settlement monitoring. */
  private messageListeners = new Set<(msg: Record<string, unknown>) => void>();

  /** Currency of the authorized account (populated after authorize) */
  public accountCurrency: string = "USD";

  /** Balance of the authorized account (populated after authorize, updated on balance stream) */
  public accountBalance: number | null = null;

  constructor(
    token: string,
    sessionId: string,
    callbacks: DerivClientCallbacks = {},
    reconnectConfig?: Partial<ReconnectConfig>,
  ) {
    this.token = token;
    this.sessionId = sessionId;
    this.callbacks = callbacks;
    this.reconnectConfig = { ...DEFAULT_RECONNECT, ...reconnectConfig };
  }

  // ─── Public API ─────────────────────────────────────────

  /** Open WebSocket and authorize. */
  async connect(): Promise<void> {
    if (this.state !== "disconnected") {
      logger.warn(CTX, "Already connected or connecting", {
        sessionId: this.sessionId,
        state: this.state,
      });
      return;
    }

    this.intentionalClose = false;
    await this.openSocket();
  }

  /** Gracefully close the connection. */
  async disconnect(): Promise<void> {
    this.intentionalClose = true;
    this.clearTimers();
    this.pendingRequests.forEach(({ reject }) => reject(new Error("Connection closed")));
    this.pendingRequests.clear();

    if (this.ws) {
      this.state = "closing";
      this.ws.close(1000, "Session ended");
      this.ws = null;
    }

    this.state = "disconnected";
    logger.info(CTX, "Disconnected", { sessionId: this.sessionId });
  }

  /** Send a raw message to Deriv API. Returns the response. */
  async send(payload: Record<string, unknown>): Promise<Record<string, unknown>> {
    if (!this.ws || this.state !== "authorized") {
      throw new Error(`Cannot send: state=${this.state}`);
    }

    const reqId = this.reqIdCounter++;
    const message = { ...payload, req_id: reqId };

    return new Promise((resolve, reject) => {
      this.pendingRequests.set(reqId, { resolve, reject });
      this.ws!.send(JSON.stringify(message));

      // Timeout for individual requests
      setTimeout(() => {
        if (this.pendingRequests.has(reqId)) {
          this.pendingRequests.delete(reqId);
          reject(new Error(`Request timeout: req_id=${reqId}`));
        }
      }, 15000);
    });
  }

  /** Send a message without waiting for response (fire-and-forget). */
  sendRaw(payload: Record<string, unknown>): void {
    if (!this.ws || this.state !== "authorized") {
      logger.warn(CTX, "Cannot sendRaw: not authorized", {
        sessionId: this.sessionId,
        state: this.state,
      });
      return;
    }
    this.ws.send(JSON.stringify(payload));
  }

  /** Add a persistent message listener (survives reconnects). */
  addMessageListener(listener: (msg: Record<string, unknown>) => void): void {
    this.messageListeners.add(listener);
  }

  /** Remove a message listener. */
  removeMessageListener(listener: (msg: Record<string, unknown>) => void): void {
    this.messageListeners.delete(listener);
  }

  /** Current connection state. */
  getState(): DerivConnectionState {
    return this.state;
  }

  /** Whether the client is authorized and ready. */
  isReady(): boolean {
    return this.state === "authorized";
  }

  // ─── Internal ───────────────────────────────────────────

  private openSocket(): Promise<void> {
    return new Promise((resolve, reject) => {
      this.state = "connecting";

      const url = `${config.deriv.wsUrl}?app_id=${config.deriv.appId}`;
      this.ws = new WebSocket(url);

      const onOpenError = (err: Error) => {
        this.ws?.removeListener("error", onOpenError);
        reject(err);
      };
      this.ws.once("error", onOpenError);

      this.ws.on("open", () => {
        this.ws?.removeListener("error", onOpenError);
        this.state = "connected";
        this.reconnectAttempts = 0;

        logger.info(CTX, "WebSocket opened", { sessionId: this.sessionId });

        // Start authorization
        this.authorize().then(resolve).catch(reject);
      });

      this.ws.on("message", (data: WebSocket.Data) => {
        this.handleMessage(data);
      });

      this.ws.on("close", (code: number, reason: Buffer) => {
        this.handleClose(code, reason.toString());
      });

      this.ws.on("error", (err: Error) => {
        logger.error(CTX, "WebSocket error", {
          sessionId: this.sessionId,
          error: err.message,
        });
      });

      this.ws.on("pong", () => {
        logger.debug(CTX, "Pong received", { sessionId: this.sessionId });
      });
    });
  }

  private async authorize(): Promise<void> {
    if (!this.ws) return;

    this.state = "authorizing";
    logger.info(CTX, "Authorizing...", { sessionId: this.sessionId });

    this.ws.send(
      JSON.stringify({
        authorize: this.token,
        req_id: 0, // Special req_id for auth
      }),
    );

    // Authorization response is handled in handleMessage
    // We wait for the onReady callback
  }

  private handleMessage(data: WebSocket.Data): void {
    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(data.toString());
    } catch {
      logger.warn(CTX, "Failed to parse message", { sessionId: this.sessionId });
      return;
    }

    // Handle authorization response
    if (msg.msg_type === "authorize") {
      if (msg.error) {
        const errorMsg = (msg.error as Record<string, unknown>)?.message || "Authorization failed";
        logger.error(CTX, "Authorization failed", {
          sessionId: this.sessionId,
          error: String(errorMsg),
        });
        this.state = "connected";
        this.callbacks.onFatalError?.(String(errorMsg));
        return;
      }

      this.state = "authorized";
      this.startPing();

      const authData = msg.authorize as Record<string, unknown>;
      this.accountCurrency = (authData?.currency as string) || "USD";
      this.accountBalance = (authData?.balance as number) ?? null;

      logger.info(CTX, "Authorized successfully", {
        sessionId: this.sessionId,
        accountId: authData?.loginid as string,
        currency: this.accountCurrency,
        balance: authData?.balance as number,
      });

      this.callbacks.onReady?.();
      return;
    }

    // Handle pending request responses
    const reqId = msg.req_id as number;
    if (reqId && this.pendingRequests.has(reqId)) {
      const { resolve, reject } = this.pendingRequests.get(reqId)!;
      this.pendingRequests.delete(reqId);

      if (msg.error) {
        reject(
          new Error(
            String((msg.error as Record<string, unknown>)?.message || "API error"),
          ),
        );
      } else {
        resolve(msg);
      }
      return;
    }

    // Handle balance updates (from balance subscription or transaction events)
    if (msg.msg_type === "balance") {
      const balData = msg.balance as Record<string, unknown> | undefined;
      if (balData && typeof balData.balance === "number") {
        this.accountBalance = balData.balance as number;
      }
    }

    // Forward all other messages (tick streams, contract updates, etc.)
    this.callbacks.onMessage?.(msg);

    // Notify extra message listeners (contractExecutor settlement, etc.)
    for (const listener of this.messageListeners) {
      try {
        listener(msg);
      } catch (e: unknown) {
        const errMsg = e instanceof Error ? e.message : String(e);
        logger.warn(CTX, "Message listener error", { error: errMsg });
      }
    }
  }

  private handleClose(code: number, reason: string): void {
    this.clearTimers();
    const prevState = this.state;
    this.state = "disconnected";

    logger.info(CTX, "WebSocket closed", {
      sessionId: this.sessionId,
      code,
      reason,
      intentional: this.intentionalClose,
    });

    this.callbacks.onDisconnect?.(reason);

    // Don't reconnect if intentional close
    if (this.intentionalClose) return;

    // Attempt reconnect
    this.scheduleReconnect();
  }

  private scheduleReconnect(): void {
    if (this.reconnectAttempts >= this.reconnectConfig.maxRetries) {
      const msg = `Max reconnect attempts reached (${this.reconnectConfig.maxRetries})`;
      logger.error(CTX, msg, { sessionId: this.sessionId });
      this.callbacks.onFatalError?.(msg);
      return;
    }

    this.reconnectAttempts++;
    const delay = Math.min(
      this.reconnectConfig.baseDelayMs * Math.pow(2, this.reconnectAttempts - 1),
      this.reconnectConfig.maxDelayMs,
    );

    logger.info(CTX, `Reconnecting in ${delay}ms`, {
      sessionId: this.sessionId,
      attempt: this.reconnectAttempts,
      maxRetries: this.reconnectConfig.maxRetries,
    });

    this.reconnectTimer = setTimeout(async () => {
      try {
        await this.openSocket();
      } catch (err) {
        logger.error(CTX, "Reconnect failed", {
          sessionId: this.sessionId,
          error: (err as Error).message,
        });
        this.scheduleReconnect();
      }
    }, delay);
  }

  private startPing(): void {
    this.stopPing();
    // Send ping every 30s to keep connection alive
    this.pingTimer = setInterval(() => {
      if (this.ws?.readyState === WebSocket.OPEN) {
        this.ws.ping();
        // Also send Deriv-level ping
        this.ws.send(JSON.stringify({ ping: 1 }));
      }
    }, 30000);
  }

  private stopPing(): void {
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  private clearTimers(): void {
    this.stopPing();
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }
}
