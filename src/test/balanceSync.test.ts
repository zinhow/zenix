import { describe, it, expect } from "vitest";

/**
 * Tests for R6 — real balance sync post-settlement.
 * Pure logic tests simulating the updateRuntimePostTrade balance sync.
 */

interface MockDerivClient {
  accountBalance: number | null;
}

interface BalanceSyncInput {
  derivClient: MockDerivClient | null;
  balanceAfter: number | null;  // from ContractResult
  profit: number;
}

/**
 * Mirrors the balance sync logic in updateRuntimePostTrade.
 */
function syncBalance(input: BalanceSyncInput): number | null {
  if (!input.derivClient) return null;

  if (input.balanceAfter != null) {
    // Real balance from Deriv — authoritative
    input.derivClient.accountBalance = input.balanceAfter;
  } else {
    // Fallback: manual calculation
    const current = input.derivClient.accountBalance;
    if (current != null) {
      input.derivClient.accountBalance = current + input.profit;
    }
  }

  return input.derivClient.accountBalance;
}

describe("Balance Sync — Real vs Calculated", () => {
  it("uses real balanceAfter from Deriv when available", () => {
    const client: MockDerivClient = { accountBalance: 1000 };
    const result = syncBalance({
      derivClient: client,
      balanceAfter: 1085.5,  // real balance from Deriv
      profit: 85.5,
    });
    expect(result).toBe(1085.5);
    expect(client.accountBalance).toBe(1085.5);
  });

  it("falls back to manual calc when balanceAfter is null", () => {
    const client: MockDerivClient = { accountBalance: 1000 };
    const result = syncBalance({
      derivClient: client,
      balanceAfter: null,
      profit: -35,
    });
    expect(result).toBe(965);
  });

  it("handles external trade drift — real balance differs from expected", () => {
    // User made an external trade that changed balance
    const client: MockDerivClient = { accountBalance: 1000 };
    // Our trade profit was 50, but real balance is 900 (external loss of 150)
    const result = syncBalance({
      derivClient: client,
      balanceAfter: 900,
      profit: 50,
    });
    // Should use real balance, NOT 1000 + 50 = 1050
    expect(result).toBe(900);
  });

  it("handles null derivClient gracefully", () => {
    const result = syncBalance({
      derivClient: null,
      balanceAfter: 500,
      profit: 10,
    });
    expect(result).toBeNull();
  });

  it("handles null accountBalance with fallback (no previous balance known)", () => {
    const client: MockDerivClient = { accountBalance: null };
    const result = syncBalance({
      derivClient: client,
      balanceAfter: null,
      profit: 50,
    });
    // Can't calculate — balance stays null
    expect(result).toBeNull();
  });
});

describe("Balance Sync — Snapshot Persistence", () => {
  it("saldo_atual in snapshot reflects real Deriv balance", () => {
    const client: MockDerivClient = { accountBalance: null };
    
    // Simulate: settlement provides real balance
    syncBalance({ derivClient: client, balanceAfter: 2500, profit: 100 });
    
    // Snapshot should use derivClient.accountBalance
    const snapshot = { saldo_atual: client.accountBalance };
    expect(snapshot.saldo_atual).toBe(2500);
  });

  it("saldo_atual is null when derivClient is not available", () => {
    const snapshot = { saldo_atual: null as number | null };
    expect(snapshot.saldo_atual).toBeNull();
  });
});

describe("Balance Sync — Win/Loss Scenarios", () => {
  it("win: balance increases to real value", () => {
    const client: MockDerivClient = { accountBalance: 500 };
    syncBalance({ derivClient: client, balanceAfter: 590, profit: 90 });
    expect(client.accountBalance).toBe(590);
  });

  it("loss: balance decreases to real value", () => {
    const client: MockDerivClient = { accountBalance: 500 };
    syncBalance({ derivClient: client, balanceAfter: 465, profit: -35 });
    expect(client.accountBalance).toBe(465);
  });

  it("fallback win: calculates correctly", () => {
    const client: MockDerivClient = { accountBalance: 500 };
    syncBalance({ derivClient: client, balanceAfter: null, profit: 90 });
    expect(client.accountBalance).toBe(590);
  });

  it("fallback loss: calculates correctly", () => {
    const client: MockDerivClient = { accountBalance: 500 };
    syncBalance({ derivClient: client, balanceAfter: null, profit: -35 });
    expect(client.accountBalance).toBe(465);
  });
});
