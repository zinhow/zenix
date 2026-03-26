/**
 * Shared price indicator utilities.
 */

/**
 * Simple Moving Average of the last `period` values.
 */
export function SMA(values: number[], period: number): number {
  if (values.length === 0 || period <= 0) return 0;
  const slice = values.slice(-period);
  return slice.reduce((a, b) => a + b, 0) / slice.length;
}

/**
 * Standard deviation of the last `period` values.
 */
export function stdDev(values: number[], period: number): number {
  if (values.length === 0 || period <= 0) return 0;
  const slice = values.slice(-period);
  const mean = slice.reduce((a, b) => a + b, 0) / slice.length;
  const variance = slice.reduce((sum, v) => sum + (v - mean) ** 2, 0) / slice.length;
  return Math.sqrt(variance);
}

/**
 * Exponential Moving Average over all provided values.
 * Returns the final EMA value. Uses SMA of first `period` values as seed.
 */
export function EMA(values: number[], period: number): number {
  if (values.length === 0 || period <= 0) return 0;
  if (values.length < period) return SMA(values, values.length);
  const k = 2 / (period + 1);
  let ema = SMA(values.slice(0, period), period);
  for (let i = period; i < values.length; i++) {
    ema = values[i] * k + ema * (1 - k);
  }
  return ema;
}

/**
 * RSI (Relative Strength Index) using Wilder's smoothing.
 * Returns 0-100.
 */
export function RSI(values: number[], period: number): number {
  if (values.length < period + 1) return 50; // neutral fallback
  const changes: number[] = [];
  for (let i = 1; i < values.length; i++) {
    changes.push(values[i] - values[i - 1]);
  }
  // Initial averages from first `period` changes
  let avgGain = 0;
  let avgLoss = 0;
  for (let i = 0; i < period; i++) {
    if (changes[i] > 0) avgGain += changes[i];
    else avgLoss += Math.abs(changes[i]);
  }
  avgGain /= period;
  avgLoss /= period;
  // Wilder's smoothing for remaining
  for (let i = period; i < changes.length; i++) {
    const gain = changes[i] > 0 ? changes[i] : 0;
    const loss = changes[i] < 0 ? Math.abs(changes[i]) : 0;
    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;
  }
  if (avgLoss === 0) return 100;
  const rs = avgGain / avgLoss;
  return 100 - 100 / (1 + rs);
}

/**
 * Stochastic %K oscillator (0-100).
 * %K = (close - lowest_low) / (highest_high - lowest_low) * 100
 */
export function stochasticK(values: number[], period: number): number {
  if (values.length < period) return 50;
  const slice = values.slice(-period);
  const high = Math.max(...slice);
  const low = Math.min(...slice);
  if (high === low) return 50;
  const close = slice[slice.length - 1];
  return ((close - low) / (high - low)) * 100;
}
