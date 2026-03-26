/**
 * Shared config parsing utilities for filters.
 */

/**
 * Parse a comma-separated list of digit values (0-9) from a config field.
 * Returns all digits 0-9 if input is empty/invalid.
 */
export function parseDigitList(raw: unknown): number[] {
  if (!raw) return [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
  const str = String(raw).replace(/\s/g, "");
  const parsed = str.split(",").map(Number).filter((n) => !isNaN(n) && n >= 0 && n <= 9);
  return parsed.length > 0 ? parsed : [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
}

/**
 * Parse a group of digits from the grupoDigitos config field.
 * Returns empty array if input is empty/invalid.
 */
export function parseGroupDigits(raw: unknown): number[] {
  if (!raw) return [];
  const str = String(raw).replace(/\s/g, "");
  return str.split(",").map(Number).filter((n) => !isNaN(n) && n >= 0 && n <= 9);
}
