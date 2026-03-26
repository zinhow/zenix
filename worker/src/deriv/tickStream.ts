import { DerivClient } from "./derivClient";
import { Tick } from "../infra/circularBuffer";
import { logger } from "../infra/logger";

const CTX = "TickStream";

/**
 * Callback invoked on each tick received from Deriv.
 */
export type TickHandler = (tick: Tick) => void;

/**
 * TickStream — manages tick subscription for a single session.
 *
 * Each session has its own TickStream tied to its own DerivClient.
 * This ensures complete isolation between sessions/users.
 *
 * Flow: setSymbol(symbol) → client connects → onReady → resubscribe() → Deriv streams ticks
 */
export class TickStream {
  private client: DerivClient;
  private sessionId: string;
  private tickHandler: TickHandler;
  private subscriptionId: string | null = null;
  private subscribedSymbol: string | null = null;
  private active = false;

  constructor(client: DerivClient, sessionId: string, tickHandler: TickHandler) {
    this.client = client;
    this.sessionId = sessionId;
    this.tickHandler = tickHandler;
  }

  /**
   * Set the target symbol without sending the subscribe message.
   * Used during initialization before the client is connected.
   */
  setSymbol(symbol: string): void {
    this.subscribedSymbol = symbol;
  }

  /**
   * Subscribe to tick stream for a given market symbol.
   * Requires the DerivClient to be authorized.
   */
  async subscribe(symbol: string): Promise<void> {
    // Unsubscribe if already subscribed to a different symbol
    if (this.subscribedSymbol && this.subscribedSymbol !== symbol && this.active) {
      await this.unsubscribe();
    }

    if (!this.client.isReady()) {
      throw new Error("DerivClient not ready — cannot subscribe to ticks");
    }

    logger.info(CTX, `Subscribing to ticks`, {
      sessionId: this.sessionId,
      symbol,
    });

    // Send ticks subscription request
    this.client.sendRaw({
      ticks: symbol,
      subscribe: 1,
    });

    this.subscribedSymbol = symbol;
    this.active = true;

    logger.info(CTX, `Subscribed to ticks`, {
      sessionId: this.sessionId,
      symbol,
    });
  }

  /**
   * Process an incoming message from DerivClient.
   * Should be called for every message to filter tick data.
   */
  handleMessage(msg: Record<string, unknown>): void {
    if (!this.active) return;

    // Tick message format: { msg_type: "tick", tick: { ... } }
    if (msg.msg_type !== "tick") return;

    const tickData = msg.tick as Record<string, unknown> | undefined;
    if (!tickData) return;

    // Track subscription ID for unsubscribe
    if (!this.subscriptionId && msg.subscription) {
      const sub = msg.subscription as Record<string, unknown>;
      this.subscriptionId = sub.id as string;
    }

    const price = tickData.quote as number;
    const epoch = tickData.epoch as number;

    if (typeof price !== "number" || typeof epoch !== "number") {
      logger.warn(CTX, "Invalid tick data", {
        sessionId: this.sessionId,
        tickData: JSON.stringify(tickData),
      });
      return;
    }

    // Extract last digit from price
    const priceStr = price.toString();
    const digit = parseInt(priceStr[priceStr.length - 1], 10);

    const tick: Tick = {
      price,
      digit,
      timestamp: epoch * 1000, // Convert to ms
    };

    this.tickHandler(tick);
  }

  /**
   * Unsubscribe from the current tick stream.
   */
  async unsubscribe(): Promise<void> {
    if (!this.active) return;

    this.active = false;

    if (this.subscriptionId && this.client.isReady()) {
      try {
        this.client.sendRaw({
          forget: this.subscriptionId,
        });
        logger.info(CTX, `Unsubscribed from ticks`, {
          sessionId: this.sessionId,
          symbol: this.subscribedSymbol,
          subscriptionId: this.subscriptionId,
        });
      } catch (err) {
        logger.warn(CTX, `Failed to unsubscribe`, {
          sessionId: this.sessionId,
          error: (err as Error).message,
        });
      }
    }

    this.subscriptionId = null;
    // Keep subscribedSymbol so resubscribe() can use it
  }

  /**
   * Re-subscribe after reconnect (or initial connect).
   * Called from onReady callback when DerivClient (re-)authorizes.
   */
  async resubscribe(): Promise<void> {
    const symbol = this.subscribedSymbol;
    if (!symbol) return;

    // Reset state
    this.subscriptionId = null;
    this.active = false;

    logger.info(CTX, `(Re)subscribing to ticks`, {
      sessionId: this.sessionId,
      symbol,
    });

    await this.subscribe(symbol);
  }

  /**
   * Full cleanup.
   */
  async destroy(): Promise<void> {
    await this.unsubscribe();
    this.subscribedSymbol = null;
  }

  /** Whether actively subscribed. */
  isActive(): boolean {
    return this.active;
  }

  /** Backward-compatible property access used by the strategy engine logs. */
  get currentSymbol(): string | null {
    return this.subscribedSymbol;
  }

  /** Currently subscribed symbol. */
  getSymbol(): string | null {
    return this.subscribedSymbol;
  }
}
