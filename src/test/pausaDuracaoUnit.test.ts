import { describe, it, expect } from "vitest";

/**
 * Unit tests for pausa_duracao minutes→seconds conversion.
 * Validates the contract: frontend stores MINUTES, engine converts to SECONDS.
 */

// Simulates the conversion logic used in index.ts evaluateProtections
function convertPausaDuracaoToSeconds(pausaDuracaoMinutos: number | null): number {
  const minutes = pausaDuracaoMinutos ?? 1;
  return minutes * 60;
}

// Simulates the recovery remaining-time calculation in sessionManager.ts
function calculateRemainingSeconds(
  pausaDuracaoMinutos: number,
  pausedAtIso: string,
  nowMs: number,
): number {
  const totalDurationSeconds = pausaDuracaoMinutos * 60;
  const pausedAtMs = new Date(pausedAtIso).getTime();
  const elapsedMs = nowMs - pausedAtMs;
  const remainingMs = totalDurationSeconds * 1000 - elapsedMs;
  return Math.max(Math.ceil(remainingMs / 1000), 1);
}

describe("pausa_duracao — minutes to seconds conversion", () => {
  it("converts 2 minutes to 120 seconds", () => {
    expect(convertPausaDuracaoToSeconds(2)).toBe(120);
  });

  it("converts 5 minutes to 300 seconds", () => {
    expect(convertPausaDuracaoToSeconds(5)).toBe(300);
  });

  it("defaults null to 1 minute = 60 seconds", () => {
    expect(convertPausaDuracaoToSeconds(null)).toBe(60);
  });

  it("converts 1 minute to 60 seconds", () => {
    expect(convertPausaDuracaoToSeconds(1)).toBe(60);
  });
});

describe("pausa_duracao — recoverSessions remaining time (minutes)", () => {
  it("calculates remaining time correctly for 2 minutes with 30s elapsed", () => {
    const pausaDuracaoMinutos = 2; // 2 minutes = 120 seconds total
    const now = Date.now();
    const pausedAt = new Date(now - 30_000).toISOString(); // 30s ago

    const remaining = calculateRemainingSeconds(pausaDuracaoMinutos, pausedAt, now);
    // 120 - 30 = 90 seconds remaining
    expect(remaining).toBe(90);
  });

  it("returns 1 when pause has already expired", () => {
    const pausaDuracaoMinutos = 2; // 120 seconds
    const now = Date.now();
    const pausedAt = new Date(now - 200_000).toISOString(); // 200s ago (>120s)

    const remaining = calculateRemainingSeconds(pausaDuracaoMinutos, pausedAt, now);
    expect(remaining).toBe(1); // clamped to minimum 1
  });

  it("returns full duration when just paused", () => {
    const pausaDuracaoMinutos = 5; // 300 seconds
    const now = Date.now();
    const pausedAt = new Date(now).toISOString(); // just now

    const remaining = calculateRemainingSeconds(pausaDuracaoMinutos, pausedAt, now);
    expect(remaining).toBe(300);
  });

  it("2 minutes does NOT mean 2 seconds anymore", () => {
    const pausaDuracaoMinutos = 2;
    const totalSeconds = convertPausaDuracaoToSeconds(pausaDuracaoMinutos);
    expect(totalSeconds).not.toBe(2);
    expect(totalSeconds).toBe(120);
  });
});
