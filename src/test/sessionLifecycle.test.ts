/**
 * sessionLifecycle.test.ts
 *
 * Tests for extracted session lifecycle functions.
 * Exercises REAL code — no payload recreation.
 */

import { describe, it, expect } from "vitest";
import {
  runtimeStateSnapshot,
  buildSessionEndPayload,
} from "../../worker/src/execution/strategyEngine/sessionLifecycle";
import { CircularBuffer, Tick } from "../../worker/src/infra/circularBuffer";

function makeRuntime(overrides: Record<string, unknown> = {}): any {
  return {
    sessionId: "sess-lifecycle-001",
    userId: "user-001",
    status: "running",
    tradeLock: false,
    isProcessingTick: false,
    lastTradeAt: null,
    lastOutcome: null,
    emRecuperacao: false,
    currentTradingMode: "normal",
    currentContractId: null,
    strategyConfig: {},
    tickBuffer: new CircularBuffer<Tick>(100),
    eventIndex: 0,
    lucroAtual: 0,
    lucroMaximo: 0,
    lucroMinimo: 0,
    totalTrades: 0,
    totalWins: 0,
    totalLosses: 0,
    consecutiveLosses: 0,
    consecutiveWins: 0,
    valorRecuperar: 0,
    parcelaAtual: 0,
    recoveryNormalLosses: 0,
    derivClient: null,
    ...overrides,
  };
}

describe("sessionLifecycle — runtimeStateSnapshot", () => {
  it("returns all expected fields", () => {
    const runtime = makeRuntime({
      lucroAtual: 15.5,
      lucroMaximo: 20.0,
      totalTrades: 10,
      totalWins: 7,
      totalLosses: 3,
      consecutiveLosses: 1,
      emRecuperacao: true,
      valorRecuperar: 5.0,
      parcelaAtual: 2,
      currentTradingMode: "preciso",
      consecutiveWins: 0,
      recoveryNormalLosses: 1,
      lastOutcome: "loss",
      lastTradeAt: 1700000000000,
    });

    const snap = runtimeStateSnapshot(runtime);

    expect(snap.lucro_atual).toBe(15.5);
    expect(snap.lucro_maximo).toBe(20.0);
    expect(snap.total_trades).toBe(10);
    expect(snap.total_wins).toBe(7);
    expect(snap.total_losses).toBe(3);
    expect(snap.em_recuperacao).toBe(true);
    expect(snap.valor_recuperar).toBe(5.0);
    expect(snap.parcela_atual).toBe(2);
    expect(snap.modo_atual).toBe("preciso");
    expect(snap.consecutive_wins).toBe(0);
    expect(snap.recovery_normal_losses).toBe(1);
    expect(snap.last_outcome).toBe("loss");
    expect(snap.last_trade_at).toMatch(/^\d{4}-/); // ISO string
    expect(snap.saldo_atual).toBeNull(); // no derivClient
  });

  it("uses derivClient balance when available", () => {
    const runtime = makeRuntime({
      derivClient: { accountBalance: 1000 },
    });
    const snap = runtimeStateSnapshot(runtime);
    expect(snap.saldo_atual).toBe(1000);
  });

  it("returns null last_trade_at when never traded", () => {
    const runtime = makeRuntime();
    const snap = runtimeStateSnapshot(runtime);
    expect(snap.last_trade_at).toBeNull();
  });
});

describe("sessionLifecycle — buildSessionEndPayload", () => {
  it("classifies manual stop correctly", () => {
    const runtime = makeRuntime({ lucroAtual: 10, totalTrades: 5, totalWins: 3, totalLosses: 2 });
    const payload = buildSessionEndPayload(runtime, "Manual stop by user", 42);

    expect(payload.eventType).toBe("session_end");
    expect(payload.eventIndex).toBe(42);
    expect(payload.data?.reason).toBe("manual");
    expect(payload.data?.reason_detail).toBe("Manual stop by user");
    expect(payload.data?.final_profit).toBe(10);
    expect(payload.data?.total_trades).toBe(5);
    expect(payload.severity).toBe("warning");
  });

  it("classifies take_profit correctly", () => {
    const runtime = makeRuntime({ lucroAtual: 50 });
    const payload = buildSessionEndPayload(runtime, "Stop gain triggered: lucroAtual (50) >= alvoLucro (50)", 99);
    expect(payload.data?.reason).toBe("take_profit");
    expect(payload.severity).toBe("info");
  });

  it("classifies stop_loss correctly", () => {
    const runtime = makeRuntime({ lucroAtual: -20 });
    const payload = buildSessionEndPayload(runtime, "Stop loss atingido", 77);
    expect(payload.data?.reason).toBe("stop_loss");
    expect(payload.severity).toBe("warning");
  });

  it("classifies error correctly", () => {
    const runtime = makeRuntime();
    const payload = buildSessionEndPayload(runtime, "Fatal error in Deriv API", 10);
    expect(payload.data?.reason).toBe("error");
    expect(payload.severity).toBe("error");
  });

  it("classifies stop_blindado correctly", () => {
    const runtime = makeRuntime({ lucroAtual: 5 });
    const payload = buildSessionEndPayload(runtime, "Stop blindado atingido", 55);
    expect(payload.data?.reason).toBe("stop_blindado");
  });

  it("classifies balance_insufficient correctly", () => {
    const runtime = makeRuntime();
    const payload = buildSessionEndPayload(runtime, "Saldo insuficiente para operar", 30);
    expect(payload.data?.reason).toBe("balance_insufficient");
  });

  it("falls back to unknown for unrecognized reasons", () => {
    const runtime = makeRuntime();
    const payload = buildSessionEndPayload(runtime, "something completely new", 1);
    expect(payload.data?.reason).toBe("unknown");
  });

  it("includes eventIndex in payload", () => {
    const runtime = makeRuntime();
    const payload = buildSessionEndPayload(runtime, "Manual stop", 123);
    expect(payload.eventIndex).toBe(123);
  });

  it("includes lucro_maximo and balance_final", () => {
    const runtime = makeRuntime({
      lucroAtual: 30,
      lucroMaximo: 45,
      derivClient: { accountBalance: 1500 },
    });
    const payload = buildSessionEndPayload(runtime, "Stop gain triggered: lucroAtual (30) >= alvoLucro (30)", 50);
    expect(payload.data?.lucro_maximo).toBe(45);
    expect(payload.data?.balance_final).toBe(1500);
  });
});
