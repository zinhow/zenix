/**
 * configValidator.ts — Runtime config blindagem (Phase 3)
 *
 * Worker-side validation and sanitization of filter configs.
 * This is the LAST line of defense before filters execute.
 *
 * Responsibilities:
 * 1. Strip forbidden fields (e.g. digitoAlvo from av01/av02)
 * 2. Clamp numeric values to schema bounds
 * 3. Apply defaults for missing required fields
 * 4. Log all violations for observability
 *
 * The schema is duplicated from src/lib/filterSchema.ts intentionally —
 * the worker must not import from the frontend codebase.
 */

import { logger } from "../infra/logger";

const CTX = "ConfigValidator";

// ---- Types ----

type FieldType = "single-digit" | "digit-list" | "number" | "operator" | "direction" | "digit-group";

interface FieldSchema {
  field: string;
  type: FieldType;
  required: boolean;
  default?: string;
  min?: number;
  max?: number;
  validValues?: string[];
}

interface FilterSchema {
  filterId: string;
  fields: FieldSchema[];
  forbiddenFields?: string[];
}

// ---- Shared field schemas ----

const digitoAlvo: FieldSchema = { field: "digitoAlvo", type: "digit-list", required: false };
const janela: FieldSchema = { field: "janelaAnalise", type: "number", required: false, default: "20", min: 2, max: 500 };
const operador: FieldSchema = { field: "operador", type: "operator", required: false, default: ">=", validValues: [">=", "<=", "==", ">", "<", "!="] };
const frequencia: FieldSchema = { field: "frequencia", type: "number", required: false, default: "1", min: 0, max: 500 };
const decisao: FieldSchema = { field: "decisaoCompra", type: "direction", required: false };
const periodo: FieldSchema = { field: "periodo", type: "number", required: false, default: "14", min: 2, max: 200 };
const limiar: FieldSchema = { field: "limiar", type: "number", required: false, default: "50", min: 0, max: 10000 };
const sequenciaMin: FieldSchema = { field: "sequenciaMin", type: "number", required: false, default: "3", min: 1, max: 100 };
const grupoDigitos: FieldSchema = { field: "grupoDigitos", type: "digit-group", required: false };
const desvio: FieldSchema = { field: "desvio", type: "number", required: false, default: "2", min: 0.1, max: 10 };
const multiplicador: FieldSchema = { field: "multiplicador", type: "number", required: false, default: "1.5", min: 0.1, max: 100 };

// ---- Schema Registry (mirrors src/lib/filterSchema.ts) ----

const schemas: FilterSchema[] = [
  // Análise de Dígitos
  { filterId: "dg01", fields: [digitoAlvo, janela, operador, frequencia, decisao] },
  { filterId: "dg02", fields: [janela, sequenciaMin, decisao] },
  { filterId: "dg03", fields: [digitoAlvo, sequenciaMin, decisao] },
  { filterId: "dg04", fields: [sequenciaMin, janela, decisao] },
  { filterId: "dg05", fields: [janela, sequenciaMin, decisao] },
  { filterId: "dg06", fields: [sequenciaMin, janela, decisao] },
  { filterId: "dg07", fields: [janela, operador, frequencia, decisao] },
  { filterId: "dg08", fields: [janela, limiar, decisao] },
  { filterId: "dg09", fields: [limiar, sequenciaMin, janela, decisao] },
  { filterId: "dg10", fields: [limiar, janela, operador, frequencia, decisao] },
  { filterId: "dg11", fields: [digitoAlvo, janela, operador, frequencia, decisao] },
  { filterId: "dg12", fields: [digitoAlvo, janela, decisao] },
  { filterId: "dg13", fields: [digitoAlvo, janela, decisao] },
  { filterId: "dg14", fields: [digitoAlvo, janela, limiar, decisao] },
  { filterId: "dg15", fields: [janela, limiar, decisao] },
  { filterId: "dg16", fields: [digitoAlvo, sequenciaMin, decisao] },
  { filterId: "dg17", fields: [janela, limiar, decisao] },
  { filterId: "dg18", fields: [janela, limiar, decisao] },
  { filterId: "dg19", fields: [janela, limiar, decisao] },
  { filterId: "dg20", fields: [janela, operador, limiar, decisao] },
  { filterId: "dg21", fields: [grupoDigitos, janela, decisao] },

  // Análise de Preço
  { filterId: "in01", fields: [periodo, operador, limiar, decisao] },
  { filterId: "in02", fields: [periodo, decisao] },
  { filterId: "in03", fields: [{ ...periodo }, { ...limiar, default: "21" }, decisao] },
  { filterId: "in04", fields: [periodo, operador, limiar, decisao] },
  { filterId: "in05", fields: [periodo, operador, { ...limiar, default: "30" }, decisao] },
  { filterId: "in06", fields: [decisao] },
  { filterId: "in07", fields: [periodo, operador, limiar, decisao] },
  { filterId: "in08", fields: [periodo, desvio, decisao] },
  { filterId: "in09", fields: [periodo, operador, limiar, decisao] },
  { filterId: "in10", fields: [janela, multiplicador, decisao] },
  { filterId: "in11", fields: [janela, operador, limiar, decisao] },
  { filterId: "in12", fields: [janela, sequenciaMin, decisao] },

  // Mercados Específicos
  { filterId: "mk01", fields: [janela, multiplicador, decisao] },
  { filterId: "mk02", fields: [janela, limiar, decisao] },
  { filterId: "mk03", fields: [janela, multiplicador, limiar, decisao] },
  { filterId: "mk04", fields: [janela, sequenciaMin, decisao] },
  { filterId: "mk05", fields: [janela, limiar, decisao] },

  // Filtros Avançados
  { filterId: "av01", fields: [janela, operador, frequencia, decisao], forbiddenFields: ["digitoAlvo"] },
  { filterId: "av02", fields: [janela, operador, frequencia, decisao], forbiddenFields: ["digitoAlvo"] },
  { filterId: "av03", fields: [janela, sequenciaMin, decisao] },
  { filterId: "av04", fields: [grupoDigitos, janela, operador, frequencia, decisao] },
  { filterId: "av05", fields: [grupoDigitos, janela, limiar, decisao] },
];

const schemaMap = new Map<string, FilterSchema>();
for (const s of schemas) {
  schemaMap.set(s.filterId, s);
}

// ---- Public API ----

export interface ValidationViolation {
  filterId: string;
  field: string;
  type: "forbidden_removed" | "clamped" | "default_applied" | "invalid_removed";
  detail: string;
}

/**
 * Sanitize a single filter's resolved config in-place.
 * Returns list of violations found (for logging).
 */
export function sanitizeRuntimeConfig(
  filterId: string,
  config: Record<string, unknown>,
): ValidationViolation[] {
  const schema = schemaMap.get(filterId);
  if (!schema) return []; // No schema = no validation (unknown filter)

  const violations: ValidationViolation[] = [];

  // 1. Remove forbidden fields
  if (schema.forbiddenFields) {
    for (const forbidden of schema.forbiddenFields) {
      if (config[forbidden] !== undefined) {
        delete config[forbidden];
        violations.push({
          filterId,
          field: forbidden,
          type: "forbidden_removed",
          detail: `Forbidden field "${forbidden}" removed from ${filterId} at runtime`,
        });
      }
    }
  }

  // 2. Validate and normalize declared fields
  for (const fieldSchema of schema.fields) {
    const val = config[fieldSchema.field];
    if (val === undefined || val === null || val === "") {
      // Apply default if available
      if (fieldSchema.default !== undefined) {
        config[fieldSchema.field] = fieldSchema.type === "number"
          ? Number(fieldSchema.default)
          : fieldSchema.default;
        violations.push({
          filterId,
          field: fieldSchema.field,
          type: "default_applied",
          detail: `Default "${fieldSchema.default}" applied for missing "${fieldSchema.field}"`,
        });
      }
      continue;
    }

    switch (fieldSchema.type) {
      case "number": {
        const num = Number(val);
        if (isNaN(num)) {
          if (fieldSchema.default !== undefined) {
            config[fieldSchema.field] = Number(fieldSchema.default);
            violations.push({
              filterId, field: fieldSchema.field, type: "invalid_removed",
              detail: `Invalid number "${val}" replaced with default "${fieldSchema.default}"`,
            });
          } else {
            delete config[fieldSchema.field];
            violations.push({
              filterId, field: fieldSchema.field, type: "invalid_removed",
              detail: `Invalid number "${val}" removed (no default)`,
            });
          }
        } else {
          let clamped = num;
          if (fieldSchema.min !== undefined && num < fieldSchema.min) clamped = fieldSchema.min;
          if (fieldSchema.max !== undefined && num > fieldSchema.max) clamped = fieldSchema.max;
          if (clamped !== num) {
            config[fieldSchema.field] = clamped;
            violations.push({
              filterId, field: fieldSchema.field, type: "clamped",
              detail: `Value ${num} clamped to ${clamped} (min=${fieldSchema.min}, max=${fieldSchema.max})`,
            });
          }
        }
        break;
      }
      case "operator": {
        if (fieldSchema.validValues && !fieldSchema.validValues.includes(String(val))) {
          const fallback = fieldSchema.default || fieldSchema.validValues[0];
          config[fieldSchema.field] = fallback;
          violations.push({
            filterId, field: fieldSchema.field, type: "invalid_removed",
            detail: `Invalid operator "${val}" replaced with "${fallback}"`,
          });
        }
        break;
      }
      case "digit-list":
      case "digit-group": {
        const str = String(val);
        const parts = str.split(",").map((s) => s.trim()).filter(Boolean);
        const valid = parts.filter((p) => /^[0-9]$/.test(p));
        if (valid.length === 0) {
          delete config[fieldSchema.field];
          violations.push({
            filterId, field: fieldSchema.field, type: "invalid_removed",
            detail: `Invalid digit list "${val}" removed`,
          });
        } else if (valid.length !== parts.length) {
          config[fieldSchema.field] = valid.join(",");
          violations.push({
            filterId, field: fieldSchema.field, type: "clamped",
            detail: `Digit list cleaned: "${val}" → "${valid.join(",")}"`,
          });
        }
        break;
      }
      case "single-digit": {
        if (!/^[0-9]$/.test(String(val).trim())) {
          delete config[fieldSchema.field];
          violations.push({
            filterId, field: fieldSchema.field, type: "invalid_removed",
            detail: `Invalid single digit "${val}" removed`,
          });
        }
        break;
      }
      // "direction" — no strict validation, context-dependent
    }
  }

  return violations;
}

/**
 * Validate and sanitize ALL filter configs for a session.
 * Called once at session start (initialize) for full audit.
 * Mutates configs in-place, logs locally, and returns violations
 * so the caller can persist them to engine_logs.
 */
export function validateSessionConfigs(
  filtersConfig: Record<string, Record<string, unknown>>,
  activeFilterIds: string[],
  sessionId: string,
): ValidationViolation[] {
  const allViolations: ValidationViolation[] = [];

  for (const filterId of activeFilterIds) {
    const config = filtersConfig[filterId];
    if (!config) continue;

    const violations = sanitizeRuntimeConfig(filterId, config);
    if (violations.length > 0) {
      allViolations.push(...violations);
      for (const v of violations) {
        logger.warn(CTX, `[Blindagem] ${v.detail}`, {
          sessionId,
          filterId: v.filterId,
          field: v.field,
          type: v.type,
        });
      }
    }
  }

  if (allViolations.length > 0) {
    logger.warn(CTX, `[Blindagem] Session config sanitized: ${allViolations.length} violation(s) corrected`, {
      sessionId,
      totalViolations: allViolations.length,
    });
  } else {
    logger.info(CTX, `[Blindagem] Session configs validated — no violations`, { sessionId });
  }

  return allViolations;
}

/**
 * Quick per-tick sanitization for a single filter's config.
 * Lighter than full validation — only strips forbidden fields.
 * Returns true if any field was removed.
 */
export function stripForbiddenFields(
  filterId: string,
  config: Record<string, unknown>,
): boolean {
  const schema = schemaMap.get(filterId);
  if (!schema?.forbiddenFields) return false;

  let stripped = false;
  for (const forbidden of schema.forbiddenFields) {
    if (config[forbidden] !== undefined) {
      delete config[forbidden];
      stripped = true;
    }
  }
  return stripped;
}
