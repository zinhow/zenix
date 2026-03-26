/**
 * monitorLogsComponent.test.tsx
 *
 * REAL render test for MonitorLogs component.
 * Verifies that:
 * - tick_received renders with code TCK
 * - session_end renders with code END
 * - paused_tick_skipped / trade_lock_tick_skipped render with code SKP
 * - unknown event_type falls back to code LOG
 * - ordering uses event_index when present
 * - fallback ordering uses created_at when event_index is absent
 */
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { MonitorLogs } from "@/components/monitor/MonitorLogs";

function makeLog(overrides: Record<string, unknown>) {
  return {
    id: overrides.id ?? String(Math.random()),
    event_type: overrides.event_type ?? "info",
    severity: overrides.severity ?? "info",
    title: overrides.title ?? "Test log",
    message: overrides.message ?? "",
    created_at: overrides.created_at ?? new Date().toISOString(),
    event_index: overrides.event_index ?? null,
    metadata: overrides.metadata ?? { context: {}, data: {}, action: "" },
    stake: null,
    payout: null,
    profit: null,
    phase: null,
    symbol: null,
    contract_id: null,
  };
}

describe("MonitorLogs — real component render", () => {
  it("renders tick_received with code TCK", () => {
    const logs = [makeLog({ id: "log-1", event_type: "tick_received", title: "Tick Recebido" })];
    render(<MonitorLogs logs={logs} sessionId="s1" />);
    expect(screen.getByText("TCK")).toBeDefined();
  });

  it("renders session_end with code END", () => {
    const logs = [makeLog({ id: "log-2", event_type: "session_end", title: "Sessão Encerrada" })];
    render(<MonitorLogs logs={logs} sessionId="s1" />);
    expect(screen.getByText("END")).toBeDefined();
  });

  it("renders paused_tick_skipped with code SKP", () => {
    const logs = [makeLog({ id: "log-3", event_type: "paused_tick_skipped", title: "Tick ignorado" })];
    render(<MonitorLogs logs={logs} sessionId="s1" />);
    expect(screen.getByText("SKP")).toBeDefined();
  });

  it("renders trade_lock_tick_skipped with code SKP", () => {
    const logs = [makeLog({ id: "log-4", event_type: "trade_lock_tick_skipped", title: "Tick ignorado" })];
    render(<MonitorLogs logs={logs} sessionId="s1" />);
    expect(screen.getByText("SKP")).toBeDefined();
  });

  it("renders unknown event type with fallback code LOG", () => {
    const logs = [makeLog({ id: "log-5", event_type: "completely_unknown_event", title: "Unknown" })];
    render(<MonitorLogs logs={logs} sessionId="s1" />);
    expect(screen.getByText("LOG")).toBeDefined();
  });

  it("orders by event_index when present (recent first)", () => {
    const logs = [
      makeLog({ id: "a", event_type: "tick_received", title: "Tick 1", event_index: 1, created_at: "2024-01-01T00:00:01Z" }),
      makeLog({ id: "b", event_type: "session_end", title: "End", event_index: 3, created_at: "2024-01-01T00:00:02Z" }),
      makeLog({ id: "c", event_type: "filters_passed", title: "Filtros OK", event_index: 2, created_at: "2024-01-01T00:00:03Z" }),
    ];
    const { container } = render(<MonitorLogs logs={logs} sessionId="s1" />);

    // The log titles should appear in order: END first (event_index 3), then FLT (2), then TCK (1)
    const allText = container.textContent || "";
    const endIdx = allText.indexOf("End");
    const filtIdx = allText.indexOf("Filtros OK");
    const tickIdx = allText.indexOf("Tick 1");
    // Default sort is "recent" → highest event_index first
    expect(endIdx).toBeLessThan(filtIdx);
    expect(filtIdx).toBeLessThan(tickIdx);
  });

  it("falls back to created_at when event_index is null", () => {
    const logs = [
      makeLog({ id: "x", event_type: "tick_received", title: "Old tick", event_index: null, created_at: "2024-01-01T00:00:01Z" }),
      makeLog({ id: "y", event_type: "session_end", title: "Recent end", event_index: null, created_at: "2024-01-01T00:00:05Z" }),
    ];
    const { container } = render(<MonitorLogs logs={logs} sessionId="s1" />);

    const allText = container.textContent || "";
    const endIdx = allText.indexOf("Recent end");
    const tickIdx = allText.indexOf("Old tick");
    // "recent" → latest created_at first
    expect(endIdx).toBeLessThan(tickIdx);
  });
});
