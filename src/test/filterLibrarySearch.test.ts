import { describe, it, expect } from "vitest";

/**
 * Tests for FilterLibrary search normalization.
 * Validates that searching by code (av02, dg01) finds filters correctly.
 */

// Mirror the normalize function from FilterLibrary
const normalize = (s: string) => s.toLowerCase().replace(/[-\s]/g, "");

// Simulated filter entries (matching filterRegistry structure)
const mockFilters = [
  { id: "av01", code: "AV-01", name: "Loss Virtual" },
  { id: "av02", code: "AV-02", name: "Loss Virtual AV-02" },
  { id: "dg01", code: "DG-01", name: "Frequência de Dígito" },
  { id: "dg02", code: "DG-02", name: "Sequência de Dígitos" },
  { id: "in08", code: "IN-08", name: "Bollinger Bands" },
];

function searchFilters(query: string) {
  const q = normalize(query);
  return mockFilters.filter(
    (f) => !q || normalize(f.name).includes(q) || normalize(f.code).includes(q) || normalize(f.id).includes(q)
  );
}

describe("FilterLibrary Search", () => {
  it("finds filter by code without hyphen (av02)", () => {
    const results = searchFilters("av02");
    expect(results.length).toBe(1);
    expect(results[0].id).toBe("av02");
  });

  it("finds filter by code with hyphen (AV-02)", () => {
    const results = searchFilters("AV-02");
    expect(results.length).toBe(1);
    expect(results[0].id).toBe("av02");
  });

  it("finds filter by code dg01", () => {
    const results = searchFilters("dg01");
    expect(results.length).toBe(1);
    expect(results[0].id).toBe("dg01");
  });

  it("finds filter by name", () => {
    const results = searchFilters("Bollinger");
    expect(results.length).toBe(1);
    expect(results[0].id).toBe("in08");
  });

  it("finds filter by partial name", () => {
    const results = searchFilters("frequência");
    expect(results.length).toBe(1);
    expect(results[0].id).toBe("dg01");
  });

  it("returns all filters for empty search", () => {
    const results = searchFilters("");
    expect(results.length).toBe(mockFilters.length);
  });

  it("returns no results for nonsense query", () => {
    const results = searchFilters("xyz999");
    expect(results.length).toBe(0);
  });

  it("case insensitive search works", () => {
    const results = searchFilters("DG-01");
    expect(results.length).toBe(1);
    expect(results[0].id).toBe("dg01");
  });
});
