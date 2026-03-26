/**
 * Shared filter utilities — single re-export point.
 */
export { compare } from "./compare";
export { countConsecutiveFromEnd, countConsecutiveMatchFromEnd } from "./sequence";
export { parseDigitList, parseGroupDigits } from "./parseConfig";
export { digitDistribution, shannonEntropy } from "./statistics";
export { SMA, stdDev, EMA, RSI, stochasticK } from "./indicators";
export { isVirtualWin } from "./virtualTrade";
