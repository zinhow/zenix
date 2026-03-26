/**
 * Shared statistics utilities for digit-based filters.
 */

/**
 * Build a frequency distribution of digits 0-9 from an array.
 * Returns a Map<digit, count>.
 */
export function digitDistribution(digits: number[]): Map<number, number> {
  const dist = new Map<number, number>();
  for (let d = 0; d <= 9; d++) dist.set(d, 0);
  for (const d of digits) {
    dist.set(d, (dist.get(d) ?? 0) + 1);
  }
  return dist;
}

/**
 * Calculate Shannon entropy of a digit distribution.
 * Max entropy for 10 equally likely digits = log2(10) ≈ 3.3219.
 * Returns 0 if all same digit (perfectly predictable).
 */
export function shannonEntropy(distribution: Map<number, number>): number {
  const total = Array.from(distribution.values()).reduce((a, b) => a + b, 0);
  if (total === 0) return 0;

  let entropy = 0;
  for (const count of distribution.values()) {
    if (count === 0) continue;
    const p = count / total;
    entropy -= p * Math.log2(p);
  }
  return entropy;
}
