import { describe, it, expect } from "vitest";

/**
 * Unit tests for dynamic trading mode transition during recovery.
 *
 * Rules:
 * - Enter recovery → currentTradingMode = NORMAL, counter = 0
 * - 1st loss in NORMAL during recovery → counter = 1, stay NORMAL
 * - 2nd loss in NORMAL during recovery → counter = 2, escalate to PRECISO
 * - Exit recovery → restore initialTradingMode, counter = 0
 *
 * We test the pure logic extracted from StrategyEngine.applyModeTransition.
 */

// ─── Minimal runtime type for testing ──────────────────────

interface ModeTransitionRuntime {
  currentTradingMode: string;
  initialTradingMode: string;
  recoveryNormalLosses: number;
}

const RECOVERY_NORMAL_LOSS_THRESHOLD = 2;

/**
 * Pure-function extraction of applyModeTransition logic.
 * Mirrors StrategyEngine.applyModeTransition exactly.
 */
function applyModeTransition(
  runtime: ModeTransitionRuntime,
  action: string,
  outcome: "win" | "loss",
): void {
  if (action === "enter_recovery") {
    runtime.currentTradingMode = "normal";
    runtime.recoveryNormalLosses = 0;
    return;
  }

  if (action === "exit_recovery") {
    runtime.currentTradingMode = runtime.initialTradingMode;
    runtime.recoveryNormalLosses = 0;
    return;
  }

  if (action === "continue_recovery" && outcome === "loss" && runtime.currentTradingMode === "normal") {
    runtime.recoveryNormalLosses++;
    if (runtime.recoveryNormalLosses >= RECOVERY_NORMAL_LOSS_THRESHOLD) {
      runtime.currentTradingMode = "preciso";
    }
  }
}

// ─── Helpers ───────────────────────────────────────────────

function makeRuntime(initial: string): ModeTransitionRuntime {
  return {
    currentTradingMode: initial,
    initialTradingMode: initial,
    recoveryNormalLosses: 0,
  };
}

// ─── Tests ─────────────────────────────────────────────────

describe("Mode Transition — enter recovery", () => {
  it("forces NORMAL when entering recovery from VELOZ", () => {
    const rt = makeRuntime("veloz");
    applyModeTransition(rt, "enter_recovery", "loss");

    expect(rt.currentTradingMode).toBe("normal");
    expect(rt.recoveryNormalLosses).toBe(0);
    expect(rt.initialTradingMode).toBe("veloz"); // unchanged
  });

  it("stays NORMAL when entering recovery from NORMAL", () => {
    const rt = makeRuntime("normal");
    applyModeTransition(rt, "enter_recovery", "loss");

    expect(rt.currentTradingMode).toBe("normal");
    expect(rt.recoveryNormalLosses).toBe(0);
  });

  it("forces NORMAL when entering recovery from PRECISO", () => {
    const rt = makeRuntime("preciso");
    applyModeTransition(rt, "enter_recovery", "loss");

    expect(rt.currentTradingMode).toBe("normal");
    expect(rt.recoveryNormalLosses).toBe(0);
  });
});

describe("Mode Transition — losses during recovery", () => {
  it("1st loss in NORMAL stays NORMAL, counter = 1", () => {
    const rt = makeRuntime("veloz");
    applyModeTransition(rt, "enter_recovery", "loss");
    applyModeTransition(rt, "continue_recovery", "loss");

    expect(rt.currentTradingMode).toBe("normal");
    expect(rt.recoveryNormalLosses).toBe(1);
  });

  it("2nd loss in NORMAL escalates to PRECISO", () => {
    const rt = makeRuntime("veloz");
    applyModeTransition(rt, "enter_recovery", "loss");
    applyModeTransition(rt, "continue_recovery", "loss"); // 1st
    applyModeTransition(rt, "continue_recovery", "loss"); // 2nd → PRECISO

    expect(rt.currentTradingMode).toBe("preciso");
    expect(rt.recoveryNormalLosses).toBe(2);
  });

  it("win during recovery in NORMAL does NOT increment counter", () => {
    const rt = makeRuntime("veloz");
    applyModeTransition(rt, "enter_recovery", "loss");
    applyModeTransition(rt, "continue_recovery", "win");

    expect(rt.currentTradingMode).toBe("normal");
    expect(rt.recoveryNormalLosses).toBe(0);
  });

  it("loss in PRECISO does NOT change mode further", () => {
    const rt = makeRuntime("veloz");
    applyModeTransition(rt, "enter_recovery", "loss");
    applyModeTransition(rt, "continue_recovery", "loss");
    applyModeTransition(rt, "continue_recovery", "loss"); // → PRECISO
    applyModeTransition(rt, "continue_recovery", "loss"); // stays PRECISO

    expect(rt.currentTradingMode).toBe("preciso");
  });
});

describe("Mode Transition — exit recovery", () => {
  it("restores VELOZ after recovery from VELOZ initial", () => {
    const rt = makeRuntime("veloz");
    applyModeTransition(rt, "enter_recovery", "loss");
    applyModeTransition(rt, "continue_recovery", "loss");
    applyModeTransition(rt, "continue_recovery", "loss"); // → PRECISO
    applyModeTransition(rt, "exit_recovery", "win");

    expect(rt.currentTradingMode).toBe("veloz");
    expect(rt.recoveryNormalLosses).toBe(0);
  });

  it("restores PRECISO after recovery from PRECISO initial", () => {
    const rt = makeRuntime("preciso");
    applyModeTransition(rt, "enter_recovery", "loss"); // → NORMAL
    applyModeTransition(rt, "exit_recovery", "win");

    expect(rt.currentTradingMode).toBe("preciso");
    expect(rt.recoveryNormalLosses).toBe(0);
  });

  it("restores NORMAL after recovery from NORMAL initial (no visible change)", () => {
    const rt = makeRuntime("normal");
    applyModeTransition(rt, "enter_recovery", "loss");
    applyModeTransition(rt, "exit_recovery", "win");

    expect(rt.currentTradingMode).toBe("normal");
  });
});

describe("Mode Transition — full lifecycle", () => {
  it("VELOZ → enter_recovery(NORMAL) → loss → loss(PRECISO) → win → win(exit→VELOZ)", () => {
    const rt = makeRuntime("veloz");

    // Session starts in VELOZ
    expect(rt.currentTradingMode).toBe("veloz");

    // Enter recovery
    applyModeTransition(rt, "enter_recovery", "loss");
    expect(rt.currentTradingMode).toBe("normal");

    // 1st loss in recovery
    applyModeTransition(rt, "continue_recovery", "loss");
    expect(rt.currentTradingMode).toBe("normal");
    expect(rt.recoveryNormalLosses).toBe(1);

    // 2nd loss → escalate
    applyModeTransition(rt, "continue_recovery", "loss");
    expect(rt.currentTradingMode).toBe("preciso");

    // Win in recovery (stays PRECISO, continue)
    applyModeTransition(rt, "continue_recovery", "win");
    expect(rt.currentTradingMode).toBe("preciso");

    // Recovery complete
    applyModeTransition(rt, "exit_recovery", "win");
    expect(rt.currentTradingMode).toBe("veloz");
    expect(rt.recoveryNormalLosses).toBe(0);
  });
});
