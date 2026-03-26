import { describe, it, expect } from "vitest";

/**
 * Tests for edge function blindagem logic.
 * Since we can't import Deno code directly, we mirror the sanitization logic.
 */

// ── Mirrored sanitization logic from edge function ──

type FieldType = "single-digit" | "digit-list" | "number" | "operator" | "direction" | "digit-group";
interface FieldSchema {
  field: string; type: FieldType; required: boolean;
  default?: string; min?: number; max?: number; validValues?: string[];
}
interface FilterSchemaEntry {
  filterId: string; fields: FieldSchema[]; forbiddenFields?: string[];
}
interface SanitizationViolation {
  filterId: string; field: string;
  type: "forbidden_removed" | "clamped" | "default_applied" | "invalid_removed";
  detail: string;
}

const janela: FieldSchema = { field: "janelaAnalise", type: "number", required: false, default: "20", min: 2, max: 500 };
const operador: FieldSchema = { field: "operador", type: "operator", required: false, default: ">=", validValues: [">=", "<=", "==", ">", "<", "!="] };
const frequencia: FieldSchema = { field: "frequencia", type: "number", required: false, default: "1", min: 0, max: 500 };
const decisao: FieldSchema = { field: "decisaoCompra", type: "direction", required: false };

const schemas: FilterSchemaEntry[] = [
  { filterId: "av01", fields: [janela, operador, frequencia, decisao], forbiddenFields: ["digitoAlvo"] },
  { filterId: "av02", fields: [janela, operador, frequencia, decisao], forbiddenFields: ["digitoAlvo"] },
];
const schemaMap = new Map<string, FilterSchemaEntry>();
for (const s of schemas) schemaMap.set(s.filterId, s);

function sanitizeModeValues(filterId: string, config: Record<string, unknown>): SanitizationViolation[] {
  const schema = schemaMap.get(filterId);
  if (!schema) return [];
  const violations: SanitizationViolation[] = [];

  if (schema.forbiddenFields) {
    for (const forbidden of schema.forbiddenFields) {
      if (config[forbidden] !== undefined) {
        delete config[forbidden];
        violations.push({ filterId, field: forbidden, type: "forbidden_removed", detail: `Forbidden field "${forbidden}" removed` });
      }
    }
  }

  for (const fs of schema.fields) {
    const val = config[fs.field];
    if (val === undefined || val === null || val === "") {
      if (fs.default !== undefined) {
        config[fs.field] = fs.type === "number" ? Number(fs.default) : fs.default;
        violations.push({ filterId, field: fs.field, type: "default_applied", detail: `Default "${fs.default}" applied` });
      }
      continue;
    }
    switch (fs.type) {
      case "number": {
        const num = Number(val);
        if (isNaN(num)) {
          if (fs.default !== undefined) {
            config[fs.field] = Number(fs.default);
            violations.push({ filterId, field: fs.field, type: "invalid_removed", detail: `Invalid number "${val}" replaced` });
          } else { delete config[fs.field]; }
        } else {
          let clamped = num;
          if (fs.min !== undefined && num < fs.min) clamped = fs.min;
          if (fs.max !== undefined && num > fs.max) clamped = fs.max;
          if (clamped !== num) {
            config[fs.field] = clamped;
            violations.push({ filterId, field: fs.field, type: "clamped", detail: `${num} clamped to ${clamped}` });
          }
        }
        break;
      }
      case "operator": {
        if (fs.validValues && !fs.validValues.includes(String(val))) {
          config[fs.field] = fs.default || fs.validValues[0];
          violations.push({ filterId, field: fs.field, type: "invalid_removed", detail: `Invalid operator "${val}"` });
        }
        break;
      }
    }
  }
  return violations;
}

// ── Tests ──

describe("Edge Blindagem — sanitizeModeValues", () => {
  it("removes forbidden field digitoAlvo from av01", () => {
    const config: Record<string, unknown> = { digitoAlvo: 7, janelaAnalise: 20, operador: ">=", frequencia: 1 };
    const v = sanitizeModeValues("av01", config);
    expect(config.digitoAlvo).toBeUndefined();
    expect(v.some(vi => vi.type === "forbidden_removed" && vi.field === "digitoAlvo")).toBe(true);
  });

  it("clamps janelaAnalise below min", () => {
    const config: Record<string, unknown> = { janelaAnalise: 0, operador: ">=", frequencia: 1 };
    const v = sanitizeModeValues("av01", config);
    expect(config.janelaAnalise).toBe(2);
    expect(v.some(vi => vi.type === "clamped")).toBe(true);
  });

  it("clamps janelaAnalise above max", () => {
    const config: Record<string, unknown> = { janelaAnalise: 9999, operador: ">=", frequencia: 1 };
    const v = sanitizeModeValues("av01", config);
    expect(config.janelaAnalise).toBe(500);
  });

  it("replaces invalid operator", () => {
    const config: Record<string, unknown> = { janelaAnalise: 20, operador: "INVALIDO", frequencia: 1 };
    const v = sanitizeModeValues("av01", config);
    expect(config.operador).toBe(">=");
    expect(v.some(vi => vi.type === "invalid_removed")).toBe(true);
  });

  it("applies defaults for missing fields", () => {
    const config: Record<string, unknown> = {};
    const v = sanitizeModeValues("av01", config);
    expect(config.janelaAnalise).toBe(20);
    expect(config.operador).toBe(">=");
    expect(config.frequencia).toBe(1);
    expect(v.filter(vi => vi.type === "default_applied").length).toBe(3);
  });

  it("passes through valid config without violations", () => {
    const config: Record<string, unknown> = { janelaAnalise: 50, operador: ">=", frequencia: 3, decisaoCompra: "Over" };
    const v = sanitizeModeValues("av01", config);
    expect(v.length).toBe(0);
    expect(config.janelaAnalise).toBe(50);
  });

  it("returns empty for unknown filter", () => {
    const config: Record<string, unknown> = { digitoAlvo: 7 };
    const v = sanitizeModeValues("unknown99", config);
    expect(v.length).toBe(0);
  });

  it("handles all violations together", () => {
    const config: Record<string, unknown> = { digitoAlvo: 7, janelaAnalise: 0, operador: "INVALIDO", frequencia: 2 };
    const v = sanitizeModeValues("av01", config);
    expect(config.digitoAlvo).toBeUndefined();
    expect(config.janelaAnalise).toBe(2);
    expect(config.operador).toBe(">=");
    expect(config.frequencia).toBe(2); // valid, no change
    expect(v.length).toBe(3); // forbidden_removed + clamped + invalid_removed
  });
});
