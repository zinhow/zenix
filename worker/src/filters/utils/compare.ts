/**
 * Shared comparison operator utility.
 * Used by filters that compare a computed value against a threshold.
 */
export function compare(op: string, value: number, threshold: number): boolean {
  switch (op) {
    case ">=": return value >= threshold;
    case "<=": return value <= threshold;
    case "==": return value === threshold;
    case ">":  return value > threshold;
    case "<":  return value < threshold;
    case "!=": return value !== threshold;
    default:   return value >= threshold;
  }
}
