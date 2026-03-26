/**
 * Shared sequence detection utilities.
 * Used by filters that count consecutive elements satisfying a predicate.
 */

/**
 * Count consecutive elements from the end of an array that satisfy a predicate.
 * The predicate receives (current, previous) for comparison-based checks,
 * or just (current) for standalone checks.
 *
 * @param arr - Array to scan (scans from last element backwards)
 * @param predicate - (current, previous) => boolean. Called for each pair from the end.
 * @returns Number of consecutive elements satisfying the predicate (starting from the tail)
 */
export function countConsecutiveFromEnd<T>(
  arr: T[],
  predicate: (current: T, previous: T) => boolean,
): number {
  if (arr.length < 2) return 0;

  let count = 0;
  for (let i = arr.length - 1; i > 0; i--) {
    if (predicate(arr[i], arr[i - 1])) {
      count++;
    } else {
      break;
    }
  }
  return count;
}

/**
 * Count consecutive elements from the end that satisfy a standalone predicate.
 * Unlike countConsecutiveFromEnd, this checks each element independently.
 *
 * @param arr - Array to scan
 * @param predicate - (element) => boolean
 * @returns Number of consecutive matching elements from the tail
 */
export function countConsecutiveMatchFromEnd<T>(
  arr: T[],
  predicate: (element: T) => boolean,
): number {
  if (arr.length === 0) return 0;

  let count = 0;
  for (let i = arr.length - 1; i >= 0; i--) {
    if (predicate(arr[i])) {
      count++;
    } else {
      break;
    }
  }
  return count;
}
