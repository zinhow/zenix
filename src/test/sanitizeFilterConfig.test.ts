import { describe, it, expect } from "vitest";
import { sanitizeFilterConfig, sanitizeAllFilterConfigs } from "../lib/sanitizeFilterConfig";

describe("sanitizeFilterConfig", () => {
  // ---- T3: Remove digitoAlvo from av01/av02 ----
  it("removes digitoAlvo from av01 config", () => {
    const config = {
      digitoAlvo: "0,1",
      janelaAnalise: "20",
      operador: ">=",
      frequencia: "1",
      modeConfigs: {
        veloz: { digitoAlvo: "3", janelaAnalise: "5" },
        normal: { digitoAlvo: "0,1", janelaAnalise: "20" },
        preciso: { janelaAnalise: "30" },
      },
    };
    const result = sanitizeFilterConfig("av01", config);
    expect(result.digitoAlvo).toBeUndefined();
    expect(result.modeConfigs.veloz.digitoAlvo).toBeUndefined();
    expect(result.modeConfigs.normal.digitoAlvo).toBeUndefined();
    expect(result.modeConfigs.veloz.janelaAnalise).toBe("5");
  });

  it("removes digitoAlvo from av02 config", () => {
    const config = {
      digitoAlvo: "0,1",
      modeConfigs: {
        veloz: { digitoAlvo: "5" },
        normal: { digitoAlvo: "0,1" },
        preciso: {},
      },
    };
    const result = sanitizeFilterConfig("av02", config);
    expect(result.digitoAlvo).toBeUndefined();
    expect(result.modeConfigs.veloz.digitoAlvo).toBeUndefined();
    expect(result.modeConfigs.normal.digitoAlvo).toBeUndefined();
  });

  // ---- T4: Normalize janelaAnalise < 2 ----
  it("normalizes janelaAnalise < 2 to 2 for av01", () => {
    const config = {
      modeConfigs: {
        veloz: { janelaAnalise: "1" },
        normal: { janelaAnalise: "0" },
        preciso: { janelaAnalise: "20" },
      },
    };
    const result = sanitizeFilterConfig("av01", config);
    expect(result.modeConfigs.veloz.janelaAnalise).toBe("2");
    expect(result.modeConfigs.normal.janelaAnalise).toBe("2");
    expect(result.modeConfigs.preciso.janelaAnalise).toBe("20");
  });

  it("normalizes janelaAnalise < 2 to 2 for av02", () => {
    const config = {
      modeConfigs: {
        veloz: { janelaAnalise: "1" },
        normal: { janelaAnalise: "10" },
        preciso: { janelaAnalise: "1" },
      },
    };
    const result = sanitizeFilterConfig("av02", config);
    expect(result.modeConfigs.veloz.janelaAnalise).toBe("2");
    expect(result.modeConfigs.normal.janelaAnalise).toBe("10");
    expect(result.modeConfigs.preciso.janelaAnalise).toBe("2");
  });

  // ---- Keeps valid digitoAlvo for other filters ----
  it("keeps valid digitoAlvo for dg01", () => {
    const config = {
      digitoAlvo: "0,3,7",
      modeConfigs: {
        veloz: { digitoAlvo: "0,3,7" },
        normal: { digitoAlvo: "5" },
        preciso: { digitoAlvo: "1,2" },
      },
    };
    const result = sanitizeFilterConfig("dg01", config);
    expect(result.digitoAlvo).toBe("0,3,7");
    expect(result.modeConfigs.veloz.digitoAlvo).toBe("0,3,7");
    expect(result.modeConfigs.normal.digitoAlvo).toBe("5");
  });

  // ---- Validates digitoAlvo format ----
  it("removes completely invalid digitoAlvo", () => {
    const config = {
      digitoAlvo: "abc",
      modeConfigs: {
        veloz: { digitoAlvo: "xyz" },
        normal: { digitoAlvo: "10" },
        preciso: { digitoAlvo: "" },
      },
    };
    const result = sanitizeFilterConfig("dg01", config);
    expect(result.digitoAlvo).toBeUndefined();
    expect(result.modeConfigs.veloz.digitoAlvo).toBeUndefined();
    expect(result.modeConfigs.normal.digitoAlvo).toBeUndefined();
  });

  it("cleans partially valid digitoAlvo", () => {
    const config = {
      digitoAlvo: "0,abc,3,10,7",
      modeConfigs: {
        veloz: {},
        normal: { digitoAlvo: "0,abc,3,10,7" },
        preciso: {},
      },
    };
    const result = sanitizeFilterConfig("dg01", config);
    expect(result.digitoAlvo).toBe("0,3,7");
    expect(result.modeConfigs.normal.digitoAlvo).toBe("0,3,7");
  });

  // ---- Validates grupoDigitos format ----
  it("sanitizes grupoDigitos with invalid entries", () => {
    const config = {
      modeConfigs: {
        veloz: { grupoDigitos: "0,a,2,b,4" },
        normal: { grupoDigitos: "1,3,5" },
        preciso: {},
      },
    };
    const result = sanitizeFilterConfig("av04", config);
    expect(result.modeConfigs.veloz.grupoDigitos).toBe("0,2,4");
    expect(result.modeConfigs.normal.grupoDigitos).toBe("1,3,5");
  });

  // ---- Schema-driven: janelaAnalise min=2 applies to ALL filters that use it ----
  it("clamps janelaAnalise to min 2 for dg01 (schema-driven)", () => {
    const config = {
      modeConfigs: {
        veloz: { janelaAnalise: "1" },
        normal: { janelaAnalise: "5" },
        preciso: { janelaAnalise: "10" },
      },
    };
    const result = sanitizeFilterConfig("dg01", config);
    expect(result.modeConfigs.veloz.janelaAnalise).toBe("2"); // clamped by schema min
    expect(result.modeConfigs.normal.janelaAnalise).toBe("5");
  });

  // ---- Handles missing modeConfigs ----
  it("handles config without modeConfigs", () => {
    const config = { digitoAlvo: "0,1", janelaAnalise: "1" };
    const result = sanitizeFilterConfig("av02", config);
    expect(result.digitoAlvo).toBeUndefined();
    // janelaAnalise at top level is not mode-specific, kept as-is
  });
});

describe("sanitizeAllFilterConfigs", () => {
  it("sanitizes all filter configs in a map", () => {
    const configs = {
      av01: {
        digitoAlvo: "0,1",
        modeConfigs: {
          veloz: { janelaAnalise: "1", digitoAlvo: "3" },
          normal: { janelaAnalise: "20" },
          preciso: { janelaAnalise: "30" },
        },
      },
      av02: {
        digitoAlvo: "5",
        modeConfigs: {
          veloz: { janelaAnalise: "1" },
          normal: {},
          preciso: {},
        },
      },
      dg01: {
        digitoAlvo: "0,3",
        modeConfigs: {
          veloz: { digitoAlvo: "0,3" },
          normal: {},
          preciso: {},
        },
      },
    };

    const result = sanitizeAllFilterConfigs(configs);
    // av01: digitoAlvo removed, janelaAnalise normalized
    expect(result.av01.digitoAlvo).toBeUndefined();
    expect(result.av01.modeConfigs.veloz.digitoAlvo).toBeUndefined();
    expect(result.av01.modeConfigs.veloz.janelaAnalise).toBe("2");
    // av02: digitoAlvo removed, janelaAnalise normalized
    expect(result.av02.digitoAlvo).toBeUndefined();
    expect(result.av02.modeConfigs.veloz.janelaAnalise).toBe("2");
    // dg01: digitoAlvo kept
    expect(result.dg01.digitoAlvo).toBe("0,3");
    expect(result.dg01.modeConfigs.veloz.digitoAlvo).toBe("0,3");
  });
});
