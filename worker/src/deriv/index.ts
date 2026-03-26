/**
 * Deriv module — WebSocket connection layer.
 *
 * Exports:
 * - DerivClient: persistent WebSocket connection with auth and reconnect
 * - TickStream: per-session tick subscription manager
 *
 * Architecture:
 * - Each active session gets its own DerivClient + TickStream pair
 * - Complete isolation: no data mixing between sessions/users
 * - Reconnect with exponential backoff
 * - Ping/pong keepalive (30s interval)
 * - Prepared for future proposal/buy/contract tracking
 */
export { DerivClient } from "./derivClient";
export type { DerivConnectionState, DerivClientCallbacks } from "./derivClient";
export { TickStream } from "./tickStream";
export type { TickHandler } from "./tickStream";
