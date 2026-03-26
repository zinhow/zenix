import { describe, it, expect } from "vitest";
import { sanitizeRuntimeConfig, stripForbiddenFields } from "../../worker/src/filters/configValidator";

describe("configValidator — Runtime Blindagem", () => {
  describe("sanitizeRuntimeConfig", () => {
    it("removes forbidden fields (av01 digitoAlvo)", () => {
      const config: Record<string, unknown> = {
        janelaAnalise: 20,
        operador: ">=",
        frequencia: 1,
        digitoAlvo: "3,5",
        bypassVeloz: true,
      };
      const violations = sanitizeRuntimeConfig("av01", config);
      expect(config.digitoAlvo).toBeUndefined();
      expect(violations).toHaveLength(1);
      expect(violations[0].type).toBe("forbidden_removed");
    });

    it("removes forbidden fields (av02 digitoAlvo)", () => {
      const config: Record<string, unknown> = { digitoAlvo: "0,1,2" };
      const violations = sanitizeRuntimeConfig("av02", config);
      expect(config.digitoAlvo).toBeUndefined();
      expect(violations.some((v) => v.type === "forbidden_removed")).toBe(true);
    });

    it("clamps janelaAnalise below min", () => {
      const config: Record<string, unknown> = { janelaAnalise: 1 };
      const violations = sanitizeRuntimeConfig("dg01", config);
      expect(config.janelaAnalise).toBe(2);
      expect(violations.some((v) => v.type === "clamped")).toBe(true);
    });

    it("clamps janelaAnalise above max", () => {
      const config: Record<string, unknown> = { janelaAnalise: 9999 };
      const violations = sanitizeRuntimeConfig("dg01", config);
      expect(config.janelaAnalise).toBe(500);
    });

    it("applies default for missing required number field", () => {
      const config: Record<string, unknown> = {};
      const violations = sanitizeRuntimeConfig("dg01", config);
      // janelaAnalise default = 20, frequencia default = 1
      expect(config.janelaAnalise).toBe(20);
      expect(config.frequencia).toBe(1);
      expect(violations.some((v) => v.type === "default_applied")).toBe(true);
    });

    it("replaces invalid operator with default", () => {
      const config: Record<string, unknown> = { operador: "INVALID" };
      const violations = sanitizeRuntimeConfig("dg01", config);
      expect(config.operador).toBe(">=");
      expect(violations.some((v) => v.type === "invalid_removed")).toBe(true);
    });

    it("cleans invalid digit list entries", () => {
      const config: Record<string, unknown> = { digitoAlvo: "3,abc,7" };
      const violations = sanitizeRuntimeConfig("dg01", config);
      expect(config.digitoAlvo).toBe("3,7");
      expect(violations.some((v) => v.type === "clamped")).toBe(true);
    });

    it("removes completely invalid digit list", () => {
      const config: Record<string, unknown> = { digitoAlvo: "abc,xyz" };
      const violations = sanitizeRuntimeConfig("dg01", config);
      expect(config.digitoAlvo).toBeUndefined();
      expect(violations.some((v) => v.type === "invalid_removed")).toBe(true);
    });

    it("passes clean config without violations", () => {
      const config: Record<string, unknown> = {
        janelaAnalise: 20,
        operador: ">=",
        frequencia: 3,
        decisaoCompra: "Over",
      };
      const violations = sanitizeRuntimeConfig("av01", config);
      expect(violations).toHaveLength(0);
    });

    it("returns empty for unknown filter", () => {
      const config: Record<string, unknown> = { anything: "value" };
      const violations = sanitizeRuntimeConfig("unknown_filter", config);
      expect(violations).toHaveLength(0);
    });
  });

  describe("stripForbiddenFields", () => {
    it("strips digitoAlvo from av01", () => {
      const config: Record<string, unknown> = { digitoAlvo: "5", janelaAnalise: 20 };
      const stripped = stripForbiddenFields("av01", config);
      expect(stripped).toBe(true);
      expect(config.digitoAlvo).toBeUndefined();
      expect(config.janelaAnalise).toBe(20);
    });

    it("returns false when no forbidden fields present", () => {
      const config: Record<string, unknown> = { janelaAnalise: 20 };
      const stripped = stripForbiddenFields("av01", config);
      expect(stripped).toBe(false);
    });

    it("returns false for filters without forbidden list", () => {
      const config: Record<string, unknown> = { digitoAlvo: "5" };
      const stripped = stripForbiddenFields("dg01", config);
      expect(stripped).toBe(false);
      expect(config.digitoAlvo).toBe("5"); // dg01 allows digitoAlvo
    });
  });
});
