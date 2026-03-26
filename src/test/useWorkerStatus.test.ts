import { describe, expect, it } from "vitest";
import { resolveWorkerHealthStatus, type WorkerHealthResponse } from "@/hooks/useWorkerStatus";

describe("resolveWorkerHealthStatus", () => {
  const baseHealth: WorkerHealthResponse = {
    status: "ok",
    uptime: 123,
    timestamp: Date.now(),
    workerId: "zenix-worker-01",
  };

  it("returns online when worker project matches the frontend project", () => {
    expect(
      resolveWorkerHealthStatus(
        { ...baseHealth, backendProjectId: "fmxasuqxnkwogzuneokl" },
        "fmxasuqxnkwogzuneokl",
      ),
    ).toBe("online");
  });

  it("returns misconfigured when worker points to a different backend project", () => {
    expect(
      resolveWorkerHealthStatus(
        { ...baseHealth, backendProjectId: "imfoyglbcqgglordfqpi" },
        "fmxasuqxnkwogzuneokl",
      ),
    ).toBe("misconfigured");
  });

  it("returns online when backend project id is not provided by health response", () => {
    expect(resolveWorkerHealthStatus(baseHealth, "fmxasuqxnkwogzuneokl")).toBe("online");
  });
});