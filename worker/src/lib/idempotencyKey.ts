/**
 * idempotencyKey.ts
 *
 * Generates deterministic UUIDs for critical engine log entries.
 * Used to prevent duplicate inserts during retry.
 *
 * Key format: SHA-256 of `${sessionId}::${eventType}::${eventIndex}`
 * Converted to UUID v4 format (but deterministic).
 *
 * Only critical events get idempotency keys. Non-critical events
 * use Postgres gen_random_uuid() (default).
 */

import { createHash } from "crypto";

/**
 * Generate a deterministic UUID-like string from session + event + index.
 * Format: 8-4-4-4-12 hex characters.
 */
export function generateIdempotencyKey(
  sessionId: string,
  eventType: string,
  eventIndex: number,
): string {
  const input = `${sessionId}::${eventType}::${eventIndex}`;
  const hash = createHash("sha256").update(input).digest("hex");
  // Format as UUID: 8-4-4-4-12
  return [
    hash.slice(0, 8),
    hash.slice(8, 12),
    hash.slice(12, 16),
    hash.slice(16, 20),
    hash.slice(20, 32),
  ].join("-");
}
