/**
 * filterSchema.ts — Official Filter Configuration Contract (Phase 2)
 *
 * This is the single source of truth for what fields each filter accepts,
 * their types, constraints, defaults, and validation rules.
 *
 * RULE: No new filter can be integrated into builder/save/runtime without
 * a schema entry here. This prevents ambiguous or invalid configurations.
 */

// ---- Field Schema Types ----

export type FieldType = "single-digit" | "digit-list" | "number" | "operator" | "direction" | "digit-group";

export interface FieldSchema {
  /** The field key as stored in config */
  field: string;
  /** Data type for validation */
  type: FieldType;
  /** Whether this field is required for the filter to function */
  required: boolean;
  /** Default value (string, applied when missing) */
  default?: string;
  /** Minimum value (for number fields) */
  min?: number;
  /** Maximum value (for number fields) */
  max?: number;
  /** Allowed values (for operator/direction fields) */
  validValues?: string[];
}

export interface FilterSchema {
  /** Filter ID (e.g. "dg01", "av01") */
  filterId: string;
  /** Allowed config fields — any field NOT listed here is stripped during sanitization */
  fields: FieldSchema[];
  /** Fields that this filter must NEVER have (enforced removal) */
  forbiddenFields?: string[];
}

// ---- Shared field schemas ----

const digitoAlvoSchema: FieldSchema = {
  field: "digitoAlvo", type: "digit-list", required: false,
};

const janelaSchema: FieldSchema = {
  field: "janelaAnalise", type: "number", required: false, default: "20", min: 2, max: 500,
};

const operadorSchema: FieldSchema = {
  field: "operador", type: "operator", required: false, default: ">=",
  validValues: [">=", "<=", "==", ">", "<", "!="],
};

const frequenciaSchema: FieldSchema = {
  field: "frequencia", type: "number", required: false, default: "1", min: 0, max: 500,
};

const decisaoSchema: FieldSchema = {
  field: "decisaoCompra", type: "direction", required: false,
};

const periodoSchema: FieldSchema = {
  field: "periodo", type: "number", required: false, default: "14", min: 2, max: 200,
};

const limiarSchema: FieldSchema = {
  field: "limiar", type: "number", required: false, default: "50", min: 0, max: 10000,
};

const sequenciaMinSchema: FieldSchema = {
  field: "sequenciaMin", type: "number", required: false, default: "3", min: 1, max: 100,
};

const grupoDigitosSchema: FieldSchema = {
  field: "grupoDigitos", type: "digit-group", required: false,
};

const desvioSchema: FieldSchema = {
  field: "desvio", type: "number", required: false, default: "2", min: 0.1, max: 10,
};

const multiplicadorSchema: FieldSchema = {
  field: "multiplicador", type: "number", required: false, default: "1.5", min: 0.1, max: 100,
};

// ---- Complete Schema Registry ----

const schemas: FilterSchema[] = [
  // === ANÁLISE DE DÍGITOS ===
  { filterId: "dg01", fields: [digitoAlvoSchema, janelaSchema, operadorSchema, frequenciaSchema, decisaoSchema] },
  { filterId: "dg02", fields: [janelaSchema, sequenciaMinSchema, decisaoSchema] },
  { filterId: "dg03", fields: [digitoAlvoSchema, sequenciaMinSchema, decisaoSchema] },
  { filterId: "dg04", fields: [sequenciaMinSchema, janelaSchema, decisaoSchema] },
  { filterId: "dg05", fields: [janelaSchema, sequenciaMinSchema, decisaoSchema] },
  { filterId: "dg06", fields: [sequenciaMinSchema, janelaSchema, decisaoSchema] },
  { filterId: "dg07", fields: [janelaSchema, operadorSchema, frequenciaSchema, decisaoSchema] },
  { filterId: "dg08", fields: [janelaSchema, limiarSchema, decisaoSchema] },
  { filterId: "dg09", fields: [limiarSchema, sequenciaMinSchema, janelaSchema, decisaoSchema] },
  { filterId: "dg10", fields: [limiarSchema, janelaSchema, operadorSchema, frequenciaSchema, decisaoSchema] },
  { filterId: "dg11", fields: [digitoAlvoSchema, janelaSchema, operadorSchema, frequenciaSchema, decisaoSchema] },
  { filterId: "dg12", fields: [digitoAlvoSchema, janelaSchema, decisaoSchema] },
  { filterId: "dg13", fields: [digitoAlvoSchema, janelaSchema, decisaoSchema] },
  { filterId: "dg14", fields: [digitoAlvoSchema, janelaSchema, limiarSchema, decisaoSchema] },
  { filterId: "dg15", fields: [janelaSchema, limiarSchema, decisaoSchema] },
  { filterId: "dg16", fields: [digitoAlvoSchema, sequenciaMinSchema, decisaoSchema] },
  { filterId: "dg17", fields: [janelaSchema, limiarSchema, decisaoSchema] },
  { filterId: "dg18", fields: [janelaSchema, limiarSchema, decisaoSchema] },
  { filterId: "dg19", fields: [janelaSchema, limiarSchema, decisaoSchema] },
  { filterId: "dg20", fields: [janelaSchema, operadorSchema, limiarSchema, decisaoSchema] },
  { filterId: "dg21", fields: [grupoDigitosSchema, janelaSchema, decisaoSchema] },

  // === ANÁLISE DE PREÇO ===
  { filterId: "in01", fields: [periodoSchema, operadorSchema, limiarSchema, decisaoSchema] },
  { filterId: "in02", fields: [periodoSchema, decisaoSchema] },
  { filterId: "in03", fields: [
    { ...periodoSchema, field: "periodo" },
    { ...limiarSchema, field: "limiar", default: "21" },
    decisaoSchema,
  ] },
  { filterId: "in04", fields: [periodoSchema, operadorSchema, limiarSchema, decisaoSchema] },
  { filterId: "in05", fields: [periodoSchema, operadorSchema, { ...limiarSchema, default: "30" }, decisaoSchema] },
  { filterId: "in06", fields: [decisaoSchema] },
  { filterId: "in07", fields: [periodoSchema, operadorSchema, limiarSchema, decisaoSchema] },
  { filterId: "in08", fields: [periodoSchema, desvioSchema, decisaoSchema] },
  { filterId: "in09", fields: [periodoSchema, operadorSchema, limiarSchema, decisaoSchema] },
  { filterId: "in10", fields: [janelaSchema, multiplicadorSchema, decisaoSchema] },
  { filterId: "in11", fields: [janelaSchema, operadorSchema, limiarSchema, decisaoSchema] },
  { filterId: "in12", fields: [janelaSchema, sequenciaMinSchema, decisaoSchema] },

  // === MERCADOS ESPECÍFICOS ===
  { filterId: "mk01", fields: [janelaSchema, multiplicadorSchema, decisaoSchema] },
  { filterId: "mk02", fields: [janelaSchema, limiarSchema, decisaoSchema] },
  { filterId: "mk03", fields: [janelaSchema, multiplicadorSchema, limiarSchema, decisaoSchema] },
  { filterId: "mk04", fields: [janelaSchema, sequenciaMinSchema, decisaoSchema] },
  { filterId: "mk05", fields: [janelaSchema, limiarSchema, decisaoSchema] },

  // === FILTROS AVANÇADOS ===
  {
    filterId: "av01",
    fields: [janelaSchema, operadorSchema, frequenciaSchema, decisaoSchema],
    forbiddenFields: ["digitoAlvo"],
  },
  {
    filterId: "av02",
    fields: [janelaSchema, operadorSchema, frequenciaSchema, decisaoSchema],
    forbiddenFields: ["digitoAlvo"],
  },
  { filterId: "av03", fields: [janelaSchema, sequenciaMinSchema, decisaoSchema] },
  { filterId: "av04", fields: [grupoDigitosSchema, janelaSchema, operadorSchema, frequenciaSchema, decisaoSchema] },
  { filterId: "av05", fields: [grupoDigitosSchema, janelaSchema, limiarSchema, decisaoSchema] },
];

// ---- Schema Map (for O(1) lookup) ----

const schemaMap = new Map<string, FilterSchema>();
for (const s of schemas) {
  schemaMap.set(s.filterId, s);
}

// ---- Public API ----

/**
 * Get the schema for a filter by ID.
 * Returns undefined if the filter has no schema (should not happen for implemented filters).
 */
export function getFilterSchema(filterId: string): FilterSchema | undefined {
  return schemaMap.get(filterId);
}

/**
 * Check if a filter has an official schema defined.
 */
export function hasFilterSchema(filterId: string): boolean {
  return schemaMap.has(filterId);
}

/**
 * Get the set of allowed field names for a filter based on its schema.
 * Always includes structural meta fields (mode, modeConfigs, bypassVeloz).
 */
export function getSchemaAllowedFields(filterId: string): Set<string> {
  const schema = schemaMap.get(filterId);
  const allowed = new Set<string>(["mode", "modeConfigs", "bypassVeloz"]);

  if (schema) {
    for (const f of schema.fields) {
      allowed.add(f.field);
    }
    // Enforce forbidden fields
    if (schema.forbiddenFields) {
      for (const f of schema.forbiddenFields) {
        allowed.delete(f);
      }
    }
  }

  return allowed;
}

/**
 * Get forbidden fields for a filter (fields that must be actively removed).
 */
export function getForbiddenFields(filterId: string): string[] {
  return schemaMap.get(filterId)?.forbiddenFields ?? [];
}

/**
 * Validate a single field value against its schema.
 * Returns an error message or null if valid.
 */
export function validateFieldValue(
  filterId: string,
  fieldName: string,
  value: string | undefined,
): string | null {
  const schema = schemaMap.get(filterId);
  if (!schema) return null;

  const fieldSchema = schema.fields.find((f) => f.field === fieldName);
  if (!fieldSchema) return null; // Unknown field — not our concern

  // Required check
  if (fieldSchema.required && (!value || value.trim() === "")) {
    return `Campo "${fieldName}" é obrigatório para ${filterId}`;
  }

  if (!value || value.trim() === "") return null; // Optional and empty = OK

  // Type-specific validation
  switch (fieldSchema.type) {
    case "number": {
      const num = Number(value);
      if (isNaN(num)) return `"${fieldName}" deve ser um número válido`;
      if (fieldSchema.min !== undefined && num < fieldSchema.min) {
        return `"${fieldName}" deve ser no mínimo ${fieldSchema.min} (atual: ${num})`;
      }
      if (fieldSchema.max !== undefined && num > fieldSchema.max) {
        return `"${fieldName}" deve ser no máximo ${fieldSchema.max} (atual: ${num})`;
      }
      break;
    }
    case "operator": {
      if (fieldSchema.validValues && !fieldSchema.validValues.includes(value)) {
        return `"${fieldName}" deve ser um dos: ${fieldSchema.validValues.join(", ")}`;
      }
      break;
    }
    case "single-digit": {
      if (!/^[0-9]$/.test(value.trim())) {
        return `"${fieldName}" deve ser um dígito único (0-9)`;
      }
      break;
    }
    case "digit-list": {
      const parts = value.split(",").map((s) => s.trim()).filter(Boolean);
      if (parts.length === 0) return `"${fieldName}" deve conter pelo menos um dígito`;
      const invalid = parts.filter((p) => !/^[0-9]$/.test(p));
      if (invalid.length > 0) return `"${fieldName}" contém valores inválidos: ${invalid.join(", ")}`;
      break;
    }
    case "digit-group": {
      const parts = value.split(",").map((s) => s.trim()).filter(Boolean);
      if (parts.length === 0) return `"${fieldName}" deve conter pelo menos um dígito`;
      const invalid = parts.filter((p) => !/^[0-9]$/.test(p));
      if (invalid.length > 0) return `"${fieldName}" contém valores inválidos: ${invalid.join(", ")}`;
      break;
    }
    case "direction":
      // Directions are context-dependent, just ensure non-empty
      break;
  }

  return null;
}

/**
 * Validate all fields in a config object for a given filter.
 * Returns array of error messages (empty = valid).
 */
export function validateFilterConfig(
  filterId: string,
  config: Record<string, string>,
): string[] {
  const schema = schemaMap.get(filterId);
  if (!schema) return [`Filtro "${filterId}" não possui schema definido`];

  const errors: string[] = [];

  // Check forbidden fields
  if (schema.forbiddenFields) {
    for (const forbidden of schema.forbiddenFields) {
      if (config[forbidden] !== undefined && config[forbidden] !== "") {
        errors.push(`Campo "${forbidden}" não é permitido em ${filterId}`);
      }
    }
  }

  // Validate each declared field
  for (const fieldSchema of schema.fields) {
    const err = validateFieldValue(filterId, fieldSchema.field, config[fieldSchema.field]);
    if (err) errors.push(err);
  }

  return errors;
}

/**
 * Normalize a config value for a field based on schema constraints.
 * Returns the normalized value or undefined to remove the field.
 */
export function normalizeFieldValue(
  fieldSchema: FieldSchema,
  value: string | undefined,
): string | undefined {
  if (!value || value.trim() === "") {
    return fieldSchema.default;
  }

  switch (fieldSchema.type) {
    case "number": {
      const num = Number(value);
      if (isNaN(num)) return fieldSchema.default;
      let normalized = num;
      if (fieldSchema.min !== undefined) normalized = Math.max(normalized, fieldSchema.min);
      if (fieldSchema.max !== undefined) normalized = Math.min(normalized, fieldSchema.max);
      return String(normalized);
    }
    case "digit-list":
    case "digit-group": {
      const parts = value.split(",").map((s) => s.trim()).filter(Boolean);
      const valid = parts.filter((p) => /^[0-9]$/.test(p));
      return valid.length > 0 ? valid.join(",") : undefined;
    }
    case "operator": {
      if (fieldSchema.validValues && !fieldSchema.validValues.includes(value)) {
        return fieldSchema.default;
      }
      return value;
    }
    default:
      return value;
  }
}

/**
 * Get all registered filter IDs that have schemas.
 */
export function getAllSchemaFilterIds(): string[] {
  return Array.from(schemaMap.keys());
}
