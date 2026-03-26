import { describe, expect, it, vi } from "vitest";
import {
  fetchTerminationReasonWithRetry,
  resolveTerminationReasonFromLogs,
} from "@/lib/monitorTermination";

describe("monitorTermination", () => {
  it("prioriza stop_gain sobre session_stopped mesmo se o log manual vier primeiro", () => {
    const logs = [
      { event_type: "session_stopped", message: "Sessão encerrada pelo usuário" },
      { event_type: "stop_gain_triggered", message: "Meta atingida" },
    ];

    expect(resolveTerminationReasonFromLogs(logs)).toBe("stop_gain");
  });

  it("reconhece stop blindado acima de stop loss quando ambos existem", () => {
    const logs = [
      { event_type: "stop_loss_triggered" },
      { event_type: "stop_blindado_triggered" },
    ];

    expect(resolveTerminationReasonFromLogs(logs)).toBe("stop_blindado");
  });

  it("reconhece erros terminais reais do worker", () => {
    expect(resolveTerminationReasonFromLogs([{ event_type: "forced_shutdown" }])).toBe("error");
    expect(resolveTerminationReasonFromLogs([{ event_type: "critical_execution_error" }])).toBe("error");
    expect(resolveTerminationReasonFromLogs([{ event_type: "fatal_deriv_error" }])).toBe("error");
    expect(resolveTerminationReasonFromLogs([{ event_type: "stake_blocked" }])).toBe("error");
  });

  it("classifica saldo insuficiente como encerramento financeiro autorizado", () => {
    expect(resolveTerminationReasonFromLogs([{ event_type: "balance_insufficient" }])).toBe("stop_loss");
  });

  it("não abre como unknown quando o status chega antes do log terminal", async () => {
    const fetchLogs = vi
      .fn<(_: string) => Promise<Array<{ event_type: string }>>>()
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ event_type: "stop_loss_triggered" }]);

    const sleep = vi.fn().mockResolvedValue(undefined);

    const result = await fetchTerminationReasonWithRetry({
      sessionId: "session-1",
      existingLogs: [],
      fetchLogs,
      maxRetries: 3,
      delayMs: 0,
      sleep,
    });

    expect(result.reason).toBe("stop_loss");
    expect(fetchLogs).toHaveBeenCalledTimes(2);
    expect(sleep).toHaveBeenCalled();
  });

  it("mantém unknown apenas após esgotar os retries", async () => {
    const fetchLogs = vi.fn().mockResolvedValue([]);

    const result = await fetchTerminationReasonWithRetry({
      sessionId: "session-2",
      existingLogs: [],
      fetchLogs,
      maxRetries: 2,
      delayMs: 0,
      sleep: vi.fn().mockResolvedValue(undefined),
    });

    expect(result.reason).toBe("unknown");
    expect(fetchLogs).toHaveBeenCalledTimes(2);
  });
});
