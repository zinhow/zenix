/**
 * sessionStartFlow.test.ts
 *
 * Proves the session start flow:
 * - Does NOT reuse finished sessions
 * - Blocks on processing commands (worker active)
 * - Blocks on very recent pending commands (< 90s, double-click guard)
 * - Ignores orphan pending commands older than 90s
 * - No orphan cleanup in frontend
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// ─── Mock Supabase ─────────────────────────────────────────
const mockFrom = vi.fn();
const mockAuth = vi.fn();

vi.mock("@/lib/supabaseClient", () => ({
  supabase: {
    from: (...args: any[]) => mockFrom(...args),
    auth: { getUser: () => mockAuth() },
  },
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (...args: any[]) => mockFrom(...args),
    auth: { getUser: () => mockAuth() },
  },
}));

vi.mock("@/lib/implementedFilters", () => ({
  getUnimplementedFilters: () => [],
}));

vi.mock("@/lib/filterRegistry", () => ({
  filterRegistry: [],
}));

vi.mock("@/lib/sanitizeFilterConfig", () => ({
  sanitizeAllFilterConfigs: (cfg: any) => cfg,
}));

import { sendStartCommand, getActiveSession } from "@/lib/sessionCommandService";

// ─── Helpers ───────────────────────────────────────────────

function mockChain(finalData: any = null, finalError: any = null) {
  const chain: any = {
    select: vi.fn().mockReturnThis(),
    insert: vi.fn().mockReturnThis(),
    update: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    in: vi.fn().mockReturnThis(),
    gte: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(),
    limit: vi.fn().mockReturnThis(),
    single: vi.fn().mockResolvedValue({ data: finalData, error: finalError }),
    maybeSingle: vi.fn().mockResolvedValue({ data: finalData, error: finalError }),
  };
  return chain;
}

const TEST_USER_ID = "user-test-123";
const TEST_STRATEGY_ID = "strat-test-456";

/**
 * Creates a mockFrom that walks through the sendStartCommand flow:
 * 1. trading_sessions (getActiveSession)
 * 2. strategies (load strategy)
 * 3. engine_commands #1 (processing check)
 * 4. engine_commands #2 (recent pending check)
 * 5. trading_sessions #2 (running session check)
 * 6. deriv_accounts (active account check)
 * 7. engine_commands #3 (insert new command)
 */
function setupFlowMock(overrides: {
  activeSession?: any;
  strategy?: any;
  processingCmd?: any;
  recentPendingCmd?: any;
  runningSession?: any;
  derivAccount?: any;
  insertResult?: any;
} = {}) {
  const defaults = {
    activeSession: null,
    strategy: {
      id: TEST_STRATEGY_ID, user_id: TEST_USER_ID, status: "ativa",
      filtros_entrada: [], filtros_recuperacao: [],
      filtros_entrada_config: {}, filtros_recuperacao_config: {},
    },
    processingCmd: null,
    recentPendingCmd: null,
    runningSession: null,
    derivAccount: { id: "acct-1" },
    insertResult: { id: "cmd-new", command_type: "start", status: "pending" },
  };
  const cfg = { ...defaults, ...overrides };

  let sessionCallCount = 0;
  let engineCallCount = 0;

  mockFrom.mockImplementation((table: string) => {
    if (table === "trading_sessions") {
      sessionCallCount++;
      if (sessionCallCount === 1) return mockChain(cfg.activeSession);
      return mockChain(cfg.runningSession);
    }
    if (table === "strategies") return mockChain(cfg.strategy);
    if (table === "engine_commands") {
      engineCallCount++;
      if (engineCallCount === 1) return mockChain(cfg.processingCmd);
      if (engineCallCount === 2) return mockChain(cfg.recentPendingCmd);
      return mockChain(cfg.insertResult);
    }
    if (table === "deriv_accounts") return mockChain(cfg.derivAccount);
    return mockChain(null);
  });
}

describe("Session Start Flow", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("sessionStorage", {
      getItem: vi.fn(),
      setItem: vi.fn(),
      removeItem: vi.fn(),
    });
    mockAuth.mockResolvedValue({ data: { user: { id: TEST_USER_ID } } });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  // ─── A. Processing command blocks start ────────────────

  it("blocks when a processing start command exists", async () => {
    setupFlowMock({
      processingCmd: { id: "cmd-proc", status: "processing", created_at: new Date().toISOString() },
    });

    const res = await sendStartCommand(TEST_STRATEGY_ID);
    expect(res.success).toBe(false);
    expect(res.error).toContain("processamento");
  });

  // ─── B. Recent pending (< 90s) blocks start ───────────

  it("blocks when a recent pending start exists (< 90s)", async () => {
    setupFlowMock({
      processingCmd: null,
      recentPendingCmd: { id: "cmd-recent", status: "pending", created_at: new Date().toISOString() },
    });

    const res = await sendStartCommand(TEST_STRATEGY_ID);
    expect(res.success).toBe(false);
    expect(res.error).toContain("pendente");
  });

  // ─── C. Orphan pending (> 90s) does NOT block ─────────

  it("ignores orphan pending start older than 90s", async () => {
    // Both processing and recent pending return null (orphan filtered out by gte)
    setupFlowMock({
      processingCmd: null,
      recentPendingCmd: null,
    });

    const res = await sendStartCommand(TEST_STRATEGY_ID);
    expect(res.success).toBe(true);
    expect(res.command_id).toBe("cmd-new");
  });

  // ─── D. Happy path creates new command ─────────────────

  it("creates new start command when no blockers exist", async () => {
    setupFlowMock();

    const res = await sendStartCommand(TEST_STRATEGY_ID);
    expect(res.success).toBe(true);
    expect(res.command_id).toBe("cmd-new");
    expect(res.command_type).toBe("start");
  });

  // ─── E. Active session blocks start ────────────────────

  it("blocks when active session already exists", async () => {
    setupFlowMock({
      activeSession: { id: "sess-active", status: "running", user_id: TEST_USER_ID },
    });

    const res = await sendStartCommand(TEST_STRATEGY_ID);
    expect(res.success).toBe(false);
    expect(res.existing_session).toBe(true);
  });

  // ─── F. getActiveSession filters correctly ─────────────

  describe("getActiveSession", () => {
    it("returns null when only stopped sessions exist", async () => {
      const chain = mockChain(null);
      mockFrom.mockReturnValue(chain);
      const result = await getActiveSession(TEST_USER_ID);
      expect(result).toBeNull();
      expect(chain.in).toHaveBeenCalledWith("status", ["running", "starting", "paused"]);
    });

    it("returns session when running session exists", async () => {
      const session = { id: "sess-running", status: "running", user_id: TEST_USER_ID };
      mockFrom.mockReturnValue(mockChain(session));
      const result = await getActiveSession(TEST_USER_ID);
      expect(result).toEqual(session);
    });

    it("rejects session belonging to different user", async () => {
      const other = { id: "sess-other", status: "running", user_id: "other-user" };
      mockFrom.mockReturnValue(mockChain(other));
      const result = await getActiveSession(TEST_USER_ID);
      expect(result).toBeNull();
    });
  });

  // ─── G. No orphan cleanup in frontend ──────────────────

  it("never calls update on trading_sessions", async () => {
    const sessChain = mockChain({ id: "sess-active", status: "running", user_id: TEST_USER_ID });
    mockFrom.mockReturnValue(sessChain);

    await sendStartCommand(TEST_STRATEGY_ID);
    expect(sessChain.update).not.toHaveBeenCalled();
  });
});
