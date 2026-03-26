/**
 * Shared virtual trade evaluation utility.
 * Extracted from av01/av02 to avoid duplication.
 *
 * Determines if a tick would have been a WIN given a direction and config.
 */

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

/**
 * Evaluate whether a virtual trade at the given tick would be a win.
 *
 * @param direction - The trade direction (e.g. "CALL", "PUT", "DIGITOVER", etc.)
 * @param digit - The last digit of the tick price
 * @param price - The tick price
 * @param prevPrice - The previous tick price (undefined for first tick)
 * @param config - Per-filter config (may contain digitoAlvo or strategy digit prediction)
 */
export function isVirtualWin(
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
  // Rise/Fall: need previous price
  if (prevPrice === undefined) return false;
  if (direction.includes("Rise") || direction.includes("CALL")) {
    return price > prevPrice;
  }
  if (direction.includes("Fall") || direction.includes("PUT")) {
    return price < prevPrice;
  }
  return false;
}
