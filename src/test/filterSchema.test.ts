/**
 * Phase 2 — Filter Schema Contract Tests
 *
 * Validates:
 * 1. All implemented filters have schemas
 * 2. Schema validation catches invalid configs
 * 3. Sanitization follows schema contract
 * 4. Forbidden fields are enforced
 * 5. Digit-list vs digit-group validation
 * 6. Min/max clamping
 */
import { describe, it, expect } from "vitest";
import {
  getFilterSchema,
  hasFilterSchema,
  validateFilterConfig,
  validateFieldValue,
  normalizeFieldValue,
  getAllSchemaFilterIds,
  getSchemaAllowedFields,
  getForbiddenFields,
} from "../lib/filterSchema";
import { sanitizeFilterConfig, sanitizeAllFilterConfigs } from "../lib/sanitizeFilterConfig";
import { IMPLEMENTED_FILTER_IDS } from "../lib/implementedFilters";
import { filterRegistry } from "../lib/filterRegistry";

describe("Filter Schema Contract", () => {
  // ---- 1. Schema coverage ----
  describe("Schema coverage", () => {
    it("every implemented filter has a schema", () => {
      for (const filterId of IMPLEMENTED_FILTER_IDS) {
        expect(hasFilterSchema(filterId), `Missing schema for ${filterId}`).toBe(true);
      }
    });

    it("every filter in filterRegistry has a schema", () => {
      for (const def of filterRegistry) {
        expect(hasFilterSchema(def.id), `Missing schema for ${def.id}`).toBe(true);
      }
    });

    it("schema fields match registry fields for each filter", () => {
      for (const def of filterRegistry) {
        const schema = getFilterSchema(def.id);
        if (!schema) continue;
        const schemaFieldNames = new Set(schema.fields.map((f) => f.field));
        const registryFieldNames = new Set(def.fields.map((f) => f.field));
        // Schema should contain all registry fields (schema is source of truth)
        for (const regField of registryFieldNames) {
          expect(schemaFieldNames.has(regField), `Schema for ${def.id} missing field "${regField}"`).toBe(true);
        }
      }
    });
  });

  // ---- 2. Forbidden fields ----
  describe("Forbidden fields enforcement", () => {
    it("av01 forbids digitoAlvo", () => {
      expect(getForbiddenFields("av01")).toContain("digitoAlvo");
    });

    it("av02 forbids digitoAlvo", () => {
      expect(getForbiddenFields("av02")).toContain("digitoAlvo");
    });

    it("dg01 does NOT forbid digitoAlvo", () => {
      expect(getForbiddenFields("dg01")).not.toContain("digitoAlvo");
    });

    it("getSchemaAllowedFields excludes forbidden fields", () => {
      const allowed = getSchemaAllowedFields("av01");
      expect(allowed.has("digitoAlvo")).toBe(false);
      expect(allowed.has("janelaAnalise")).toBe(true);
      expect(allowed.has("mode")).toBe(true);
    });
  });

  // ---- 3. Validation ----
  describe("Schema validation", () => {
    it("validates av01 config without digitoAlvo — passes", () => {
      const errors = validateFilterConfig("av01", {
        janelaAnalise: "5",
        operador: ">=",
        frequencia: "2",
        decisaoCompra: "Over",
      });
      expect(errors).toHaveLength(0);
    });

    it("validates av01 config with digitoAlvo — reports error", () => {
      const errors = validateFilterConfig("av01", {
        janelaAnalise: "5",
        operador: ">=",
        frequencia: "2",
        decisaoCompra: "Over",
        digitoAlvo: "3",
      });
      expect(errors.length).toBeGreaterThan(0);
      expect(errors.some((e) => e.includes("digitoAlvo"))).toBe(true);
    });

    it("rejects janelaAnalise < 2", () => {
      const err = validateFieldValue("av01", "janelaAnalise", "1");
      expect(err).not.toBeNull();
      expect(err).toContain("mínimo");
    });

    it("accepts janelaAnalise = 2", () => {
      const err = validateFieldValue("av01", "janelaAnalise", "2");
      expect(err).toBeNull();
    });

    it("rejects invalid operator", () => {
      const err = validateFieldValue("dg01", "operador", "INVALID");
      expect(err).not.toBeNull();
    });

    it("accepts valid operator", () => {
      const err = validateFieldValue("dg01", "operador", ">=");
      expect(err).toBeNull();
    });

    it("rejects invalid digit list", () => {
      const err = validateFieldValue("dg01", "digitoAlvo", "abc");
      expect(err).not.toBeNull();
    });

    it("accepts valid digit list", () => {
      const err = validateFieldValue("dg01", "digitoAlvo", "0,3,7");
      expect(err).toBeNull();
    });

    it("reports error for filter without schema", () => {
      const errors = validateFilterConfig("NONEXISTENT", { foo: "bar" });
      expect(errors.length).toBeGreaterThan(0);
      expect(errors[0]).toContain("não possui schema");
    });
  });

  // ---- 4. Normalization ----
  describe("Schema normalization", () => {
    it("clamps janelaAnalise below min to 2", () => {
      const schema = getFilterSchema("av01");
      const janelaField = schema!.fields.find((f) => f.field === "janelaAnalise")!;
      expect(normalizeFieldValue(janelaField, "1")).toBe("2");
    });

    it("keeps valid janelaAnalise unchanged", () => {
      const schema = getFilterSchema("av01");
      const janelaField = schema!.fields.find((f) => f.field === "janelaAnalise")!;
      expect(normalizeFieldValue(janelaField, "20")).toBe("20");
    });

    it("clamps janelaAnalise above max to 500", () => {
      const schema = getFilterSchema("av01");
      const janelaField = schema!.fields.find((f) => f.field === "janelaAnalise")!;
      expect(normalizeFieldValue(janelaField, "9999")).toBe("500");
    });

    it("sanitizes invalid digit list", () => {
      const schema = getFilterSchema("dg01");
      const digitField = schema!.fields.find((f) => f.field === "digitoAlvo")!;
      expect(normalizeFieldValue(digitField, "0,abc,3")).toBe("0,3");
    });

    it("returns undefined for completely invalid digit list", () => {
      const schema = getFilterSchema("dg01");
      const digitField = schema!.fields.find((f) => f.field === "digitoAlvo")!;
      expect(normalizeFieldValue(digitField, "abc,xyz")).toBeUndefined();
    });

    it("returns default for empty value", () => {
      const schema = getFilterSchema("av01");
      const janelaField = schema!.fields.find((f) => f.field === "janelaAnalise")!;
      expect(normalizeFieldValue(janelaField, "")).toBe("20");
    });

    it("fixes invalid operator to default", () => {
      const schema = getFilterSchema("dg01");
      const opField = schema!.fields.find((f) => f.field === "operador")!;
      expect(normalizeFieldValue(opField, "INVALID")).toBe(">=");
    });
  });

  // ---- 5. Sanitization integration ----
  describe("Schema-driven sanitization", () => {
    it("removes digitoAlvo from av01 config", () => {
      const result = sanitizeFilterConfig("av01", {
        janelaAnalise: "5",
        operador: ">=",
        digitoAlvo: "3",
        mode: "normal",
      });
      expect(result.digitoAlvo).toBeUndefined();
      expect(result.janelaAnalise).toBe("5");
    });

    it("removes digitoAlvo from av02 modeConfigs", () => {
      const result = sanitizeFilterConfig("av02", {
        mode: "normal",
        modeConfigs: {
          veloz: { janelaAnalise: "2", digitoAlvo: "5" },
          normal: { janelaAnalise: "10" },
          preciso: { janelaAnalise: "20", digitoAlvo: "7" },
        },
      });
      expect(result.modeConfigs.veloz.digitoAlvo).toBeUndefined();
      expect(result.modeConfigs.preciso.digitoAlvo).toBeUndefined();
      expect(result.modeConfigs.veloz.janelaAnalise).toBe("2");
    });

    it("clamps janelaAnalise below 2 in modeConfigs", () => {
      const result = sanitizeFilterConfig("av01", {
        mode: "normal",
        modeConfigs: {
          veloz: { janelaAnalise: "1" },
          normal: { janelaAnalise: "10" },
          preciso: { janelaAnalise: "0" },
        },
      });
      expect(result.modeConfigs.veloz.janelaAnalise).toBe("2");
      expect(result.modeConfigs.preciso.janelaAnalise).toBe("2");
    });

    it("sanitizeAllFilterConfigs removes inactive filter configs", () => {
      const result = sanitizeAllFilterConfigs(
        { av01: { janelaAnalise: "5" }, dg01: { digitoAlvo: "3" } },
        ["av01"],
      );
      expect(result.av01).toBeDefined();
      expect(result.dg01).toBeUndefined();
    });

    it("preserves valid digit list in dg01", () => {
      const result = sanitizeFilterConfig("dg01", {
        digitoAlvo: "0,3,7",
        janelaAnalise: "20",
      });
      expect(result.digitoAlvo).toBe("0,3,7");
    });

    it("cleans invalid digits from digit list", () => {
      const result = sanitizeFilterConfig("dg01", {
        digitoAlvo: "0,abc,3,xyz,7",
      });
      expect(result.digitoAlvo).toBe("0,3,7");
    });
  });

  // ---- 6. Defaults per mode ----
  describe("Defaults consistency", () => {
    it("all number fields have reasonable defaults", () => {
      const allIds = getAllSchemaFilterIds();
      for (const id of allIds) {
        const schema = getFilterSchema(id)!;
        for (const field of schema.fields) {
          if (field.type === "number" && field.default !== undefined) {
            const val = Number(field.default);
            expect(!isNaN(val), `${id}.${field.field} default is NaN`).toBe(true);
            if (field.min !== undefined) {
              expect(val >= field.min, `${id}.${field.field} default ${val} < min ${field.min}`).toBe(true);
            }
            if (field.max !== undefined) {
              expect(val <= field.max, `${id}.${field.field} default ${val} > max ${field.max}`).toBe(true);
            }
          }
        }
      }
    });
  });
});
