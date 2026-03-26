import { describe, it, expect } from "vitest";

/**
 * Tests for parseSingleDigit and isVirtualWin fallback behavior.
 * These are worker-side functions, so we replicate the logic here for validation.
 */

// Replicate parseSingleDigit from worker/src/filters/utils/virtualTrade.ts
function parseSingleDigit(value: unknown): number | null {
  if (typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 9) {
    return value;
  }
  const normalized = String(value ?? "").trim();
  if (!/^\d$/.test(normalized)) {
    return null;
  }
  return Number(normalized);
}

describe("parseSingleDigit", () => {
  // T1: rejects "0,1" and accepts valid single digits
  it("rejects multi-digit string '0,1'", () => {
    expect(parseSingleDigit("0,1")).toBeNull();
  });

  it("rejects multi-digit string '0, 1'", () => {
    expect(parseSingleDigit("0, 1")).toBeNull();
  });

  it("rejects two-digit number string '10'", () => {
    expect(parseSingleDigit("10")).toBeNull();
  });

  it("rejects alphabetic string 'abc'", () => {
    expect(parseSingleDigit("abc")).toBeNull();
  });

  it("rejects empty string", () => {
    expect(parseSingleDigit("")).toBeNull();
  });

  it("rejects null", () => {
    expect(parseSingleDigit(null)).toBeNull();
  });

  it("rejects undefined", () => {
    expect(parseSingleDigit(undefined)).toBeNull();
  });

  it("accepts single digit string '1'", () => {
    expect(parseSingleDigit("1")).toBe(1);
  });

  it("accepts single digit string '0'", () => {
    expect(parseSingleDigit("0")).toBe(0);
  });

  it("accepts single digit string '9'", () => {
    expect(parseSingleDigit("9")).toBe(9);
  });

  it("accepts number 5", () => {
    expect(parseSingleDigit(5)).toBe(5);
  });

  it("accepts number 0", () => {
    expect(parseSingleDigit(0)).toBe(0);
  });

  it("rejects number 10", () => {
    expect(parseSingleDigit(10)).toBeNull();
  });

  it("rejects negative number", () => {
    expect(parseSingleDigit(-1)).toBeNull();
  });

  it("rejects float", () => {
    expect(parseSingleDigit(1.5)).toBeNull();
  });
});

// Replicate isVirtualWin logic for testing fallback
function isVirtualWin(
  direction: string,
  digit: number,
  price: number,
  prevPrice: number | undefined,
  config: Record<string, unknown>,
): boolean {
  const strategyDigitPrediction = parseSingleDigit(config.strategyDigitPrediction);

  if (direction.includes("Over") || direction.includes("DIGITOVER")) {
    const prediction = parseSingleDigit(config.digitoAlvo) ?? strategyDigitPrediction ?? 4;
    return digit > prediction;
  }
  if (direction.includes("Under") || direction.includes("DIGITUNDER")) {
    const prediction = parseSingleDigit(config.digitoAlvo) ?? strategyDigitPrediction ?? 5;
    return digit < prediction;
  }
  if (direction.includes("Even") || direction.includes("DIGITEVEN")) {
    return digit % 2 === 0;
  }
  if (direction.includes("Odd") || direction.includes("DIGITODD")) {
    return digit % 2 !== 0;
  }
  if (prevPrice === undefined) return false;
  if (direction.includes("Rise") || direction.includes("CALL")) {
    return price > prevPrice;
  }
  if (direction.includes("Fall") || direction.includes("PUT")) {
    return price < prevPrice;
  }
  return false;
}

describe("isVirtualWin fallback behavior", () => {
  // T2: Uses fallback when digitoAlvo is invalid
  it("uses strategyDigitPrediction when digitoAlvo is '0,1' (invalid)", () => {
    const config = { digitoAlvo: "0,1", strategyDigitPrediction: "3" };
    // digit 5 > prediction 3 → should be win
    expect(isVirtualWin("Over", 5, 100, 99, config)).toBe(true);
    // digit 2 > prediction 3 → should be loss
    expect(isVirtualWin("Over", 2, 100, 99, config)).toBe(false);
  });

  it("uses strategyDigitPrediction when digitoAlvo is absent", () => {
    const config = { strategyDigitPrediction: "1" };
    // digit 5 > prediction 1 → win
    expect(isVirtualWin("Over", 5, 100, 99, config)).toBe(true);
    // digit 0 > prediction 1 → loss
    expect(isVirtualWin("Over", 0, 100, 99, config)).toBe(false);
  });

  it("uses digitoAlvo when it is a valid single digit", () => {
    const config = { digitoAlvo: "7", strategyDigitPrediction: "3" };
    // digit 8 > prediction 7 (digitoAlvo takes priority) → win
    expect(isVirtualWin("Over", 8, 100, 99, config)).toBe(true);
    // digit 5 > prediction 7 → loss
    expect(isVirtualWin("Over", 5, 100, 99, config)).toBe(false);
  });

  it("falls back to hardcoded default when both are missing", () => {
    const config = {};
    // Over default is 4: digit 5 > 4 → win
    expect(isVirtualWin("Over", 5, 100, 99, config)).toBe(true);
    // digit 4 > 4 → loss (not strictly greater)
    expect(isVirtualWin("Over", 4, 100, 99, config)).toBe(false);
  });

  it("Under uses fallback correctly", () => {
    const config = { digitoAlvo: "0,1", strategyDigitPrediction: "6" };
    // digit 3 < prediction 6 → win
    expect(isVirtualWin("Under", 3, 100, 99, config)).toBe(true);
    // digit 7 < prediction 6 → loss
    expect(isVirtualWin("Under", 7, 100, 99, config)).toBe(false);
  });
});
