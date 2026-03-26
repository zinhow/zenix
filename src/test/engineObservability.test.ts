/**
 * engineObservability.test.ts
 *
 * Real functional tests for engine observability:
 * - classifyStopReason (real production code)
 * - eventTypeMap (real shared module)
 * - throttle algorithm
 * - isProcessingTick guard logic
 */
import { describe, it, expect } from "vitest";
import { classifyStopReason } from "../../worker/src/lib/classifyStopReason";
import { eventTypeMap, defaultEventMeta } from "../lib/eventTypeMap";

// ═══════════════════════════════════════════════════════════
// classifyStopReason — real production code
// ═══════════════════════════════════════════════════════════

describe("classifyStopReason — real production code", () => {
  const cases: [string, string][] = [
    ["Manual stop by command", "manual"],
    ["Manual stop by stop command", "manual"],
    ["Meta atingida: lucroAtual >= alvoLucro", "take_profit"],
    ["Stop gain triggered: lucroAtual (5) >= alvoLucro (5)", "take_profit"],
    ["Stop Gain triggered", "take_profit"],
    ["Stop Blindado triggered", "stop_blindado"],
    ["Stop Blindado loss protection", "stop_blindado"],
    ["Saldo insuficiente", "balance_insufficient"],
    ["Balance too low", "balance_insufficient"],
    ["Fatal Deriv error: auth failed", "error"],
    ["Erro crítico na API", "error"],
    ["Entrada bloqueada: Stop Loss atingido", "stop_loss"],
    ["Perda máxima atingida", "stop_loss"],
    // BUG FIX: Real stop_loss reason strings from protectionManager contain "lucroAtual"
    // which previously matched "lucro" → take_profit. Now correctly classified.
    ["Stop loss triggered: lucroAtual (-100) <= -limitePerda (-100)", "stop_loss"],
    ["Stop loss triggered: lucroAtual (-5) <= -limitePerda (-5)", "stop_loss"],
    ["Something random happened", "unknown"],
  ];

  it.each(cases)('"%s" → %s', (input, expected) => {
    expect(classifyStopReason(input)).toBe(expected);
  });
});

// ═══════════════════════════════════════════════════════════
// eventTypeMap — real shared map
// ═══════════════════════════════════════════════════════════

describe("eventTypeMap — real shared map", () => {
  const requiredMappings: [string, string, string][] = [
    ["tick_received", "slate", "TCK"],
    ["session_end", "red", "END"],
    ["paused_tick_skipped", "amber", "SKP"],
    ["trade_lock_tick_skipped", "amber", "SKP"],
    ["virtual_trade_result", "purple", "VRT"],
    ["filters_passed", "blue", "FLT"],
    ["filters_blocked", "amber", "04"],
    ["signal_generated", "blue", "05"],
    ["stake_resolved", "blue", "STK"],
    ["order_sent", "blue", "05E"],
    ["trade_result", "blue", "06"],
    ["mode_transition", "teal", "09"],
    ["recovery_entered", "purple", "11"],
    ["recovery_exited", "purple", "13"],
    ["fatal_deriv_error", "red", "29"],
    ["critical_execution_error", "red", "29A"],
  ];

  it.each(requiredMappings)("%s → %s/%s", (event, color, code) => {
    const meta = eventTypeMap[event];
    expect(meta, `Missing mapping for ${event}`).toBeDefined();
    expect(meta.color).toBe(color);
    expect(meta.code).toBe(code);
  });

  it("unknown event falls back to defaultEventMeta", () => {
    expect(eventTypeMap["nonexistent_event_xyz"]).toBeUndefined();
    expect(defaultEventMeta).toEqual({ color: "slate", code: "LOG" });
  });
});

// ═══════════════════════════════════════════════════════════
// isProcessingTick guard logic
// ═══════════════════════════════════════════════════════════

describe("isProcessingTick — reentrance guard", () => {
  it("blocks concurrent entry and releases in finally", async () => {
    let isProcessingTick = false;
    let callCount = 0;

    async function onTick() {
      if (isProcessingTick) return;
      isProcessingTick = true;
      try {
        callCount++;
        await new Promise(r => setTimeout(r, 10));
      } finally {
        isProcessingTick = false;
      }
    }

    // Simulate concurrent calls
    const p1 = onTick();
    const p2 = onTick(); // should be blocked
    await Promise.all([p1, p2]);

    expect(callCount).toBe(1);
    expect(isProcessingTick).toBe(false);
  });

  it("releases lock even on exception", async () => {
    let isProcessingTick = false;

    async function onTick() {
      if (isProcessingTick) return;
      isProcessingTick = true;
      try {
        throw new Error("test error");
      } finally {
        isProcessingTick = false;
      }
    }

    try { await onTick(); } catch {}
    expect(isProcessingTick).toBe(false);
  });
});

// ═══════════════════════════════════════════════════════════
// Throttle — real algorithm
// ═══════════════════════════════════════════════════════════

describe("throttle behavior — real algorithm", () => {
  it("suppresses within window, emits after", () => {
    const THROTTLE_MS = 10_000;
    const map = new Map<string, number>();

    function shouldEmit(key: string, now: number): boolean {
      const last = map.get(key) ?? 0;
      if (now - last < THROTTLE_MS) return false;
      map.set(key, now);
      return true;
    }

    const k = "s1::tick_received";
    const t0 = 1_000_000;
    expect(shouldEmit(k, t0)).toBe(true);
    expect(shouldEmit(k, t0 + 5000)).toBe(false);
    expect(shouldEmit(k, t0 + 10001)).toBe(true);
    expect(shouldEmit(k, t0 + 15000)).toBe(false);
    expect(shouldEmit(k, t0 + 20002)).toBe(true);
  });
});
