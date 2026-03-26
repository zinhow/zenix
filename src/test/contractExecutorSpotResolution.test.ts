import { describe, expect, it } from "vitest";
import { buildSettlementResultFromOpenContract } from "../../worker/src/execution/strategyEngine/contractExecutor";

describe("contractExecutor settlement spot resolution", () => {
  it("usa entry_spot e exit_spot da Deriv quando presentes", () => {
    const result = buildSettlementResultFromOpenContract({
      entry_spot: 608.11,
      exit_spot: 608.32,
      sell_price: 12.5,
      profit: 2.5,
      account_balance: 9500.25,
    });

    expect(result.entrySpot).toBe(608.11);
    expect(result.exitSpot).toBe(608.32);
    expect(result.exitDigit).toBe(2);
    expect(result.balanceAfter).toBe(9500.25);
  });

  it("faz fallback para entry_tick e exit_tick quando os campos principais não vêm", () => {
    const result = buildSettlementResultFromOpenContract({
      entry_tick: "701.48",
      exit_tick: "701.56",
      sell_price: 8,
      profit: -1,
    });

    expect(result.entrySpot).toBe(701.48);
    expect(result.exitSpot).toBe(701.56);
    expect(result.exitDigit).toBe(6);
  });

  it("faz fallback para audit_details e mantém consistência preço ↔ dígito", () => {
    const result = buildSettlementResultFromOpenContract({
      sell_price: 9,
      profit: 1.2,
      audit_details: {
        contract_start: [{ tick: 512.41 }],
        contract_end: [{ tick: 512.47 }, { tick: 512.49 }],
      },
    });

    expect(result.entrySpot).toBe(512.41);
    expect(result.exitSpot).toBe(512.49);
    expect(result.exitDigit).toBe(9);
  });
});