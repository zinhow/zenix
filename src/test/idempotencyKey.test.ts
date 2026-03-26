/**
 * idempotencyKey.test.ts
 *
 * Tests for deterministic idempotency key generation.
 */

import { describe, it, expect } from "vitest";
import { generateIdempotencyKey } from "../../worker/src/lib/idempotencyKey";

describe("idempotencyKey", () => {
  it("generates deterministic UUID from same inputs", () => {
    const key1 = generateIdempotencyKey("sess-001", "session_end", 42);
    const key2 = generateIdempotencyKey("sess-001", "session_end", 42);
    expect(key1).toBe(key2);
  });

  it("generates different keys for different event indices", () => {
    const key1 = generateIdempotencyKey("sess-001", "session_end", 42);
    const key2 = generateIdempotencyKey("sess-001", "session_end", 43);
    expect(key1).not.toBe(key2);
  });

  it("generates different keys for different event types", () => {
    const key1 = generateIdempotencyKey("sess-001", "session_end", 42);
    const key2 = generateIdempotencyKey("sess-001", "trade_result", 42);
    expect(key1).not.toBe(key2);
  });

  it("generates different keys for different sessions", () => {
    const key1 = generateIdempotencyKey("sess-001", "session_end", 42);
    const key2 = generateIdempotencyKey("sess-002", "session_end", 42);
    expect(key1).not.toBe(key2);
  });

  it("outputs UUID format (8-4-4-4-12)", () => {
    const key = generateIdempotencyKey("sess-001", "trade_result", 1);
    expect(key).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
  });

  it("handles empty session ID gracefully", () => {
    const key = generateIdempotencyKey("", "session_end", 0);
    expect(key).toMatch(/^[0-9a-f]{8}-/);
  });

  it("handles large event indices", () => {
    const key = generateIdempotencyKey("sess-001", "session_end", 999999);
    expect(key).toMatch(/^[0-9a-f]{8}-/);
  });
});
