import { describe, expect, it } from "vitest";
import { getMonitorStartErrorCopy, getWorkerStartBlockMessage, resolveStartFailureReason } from "@/lib/workerStartDiagnostics";

describe("workerStartDiagnostics", () => {
  it("maps offline worker to blocking message", () => {
    expect(getWorkerStartBlockMessage("offline")).toContain("offline");
  });

  it("maps misconfigured worker to backend mismatch reason", () => {
    expect(resolveStartFailureReason("misconfigured")).toBe("misconfigured");
    expect(getMonitorStartErrorCopy("misconfigured").description).toContain("outro backend");
  });

  it("keeps timeout as generic fallback when worker looks online", () => {
    expect(resolveStartFailureReason("online")).toBe("timeout");
    expect(getMonitorStartErrorCopy("timeout").description).toContain("não respondeu a tempo");
  });
});