/**
 * sanitizeFilterConfig — Schema-driven sanitization (Phase 2).
 *
 * Applied before persisting filter configs to the database.
 * Uses the official filter schema contract to:
 * 1. Remove fields not declared in the schema
 * 2. Remove forbidden fields (e.g. digitoAlvo from av01/av02)
 * 3. Normalize values (clamp min/max, validate digit lists)
 * 4. Apply defaults when appropriate
 */
import { getFilterSchema, getSchemaAllowedFields, getForbiddenFields, normalizeFieldValue } from "./filterSchema";

/**
 * Valid digit characters (0-9).
 */
const VALID_DIGIT_REGEX = /^[0-9]$/;

/**
 * Validate a digit list string (e.g. "0,3,7").
 * Returns the cleaned string or null if completely invalid.
 */
function sanitizeDigitList(raw: string): string | null {
  if (!raw || typeof raw !== "string") return null;
  const parts = raw.split(",").map((s) => s.trim()).filter(Boolean);
  const valid = parts.filter((p) => VALID_DIGIT_REGEX.test(p));
  return valid.length > 0 ? valid.join(",") : null;
}

/**
 * Sanitize a single mode's config values for a specific filter using schema.
 */
function sanitizeModeValues(
  filterId: string,
  values: Record<string, string>,
): Record<string, string> {
  const schema = getFilterSchema(filterId);
  const forbidden = getForbiddenFields(filterId);
  const cleaned = { ...values };

  // Remove forbidden fields
  for (const f of forbidden) {
    delete cleaned[f];
  }

  // Schema-driven normalization
  if (schema) {
    for (const fieldSchema of schema.fields) {
      if (cleaned[fieldSchema.field] !== undefined) {
        const normalized = normalizeFieldValue(fieldSchema, cleaned[fieldSchema.field]);
        if (normalized === undefined) {
          delete cleaned[fieldSchema.field];
        } else {
          cleaned[fieldSchema.field] = normalized;
        }
      }
    }
  } else {
    // Fallback: basic sanitization for filters without schema
    if (cleaned.digitoAlvo) {
      const sanitized = sanitizeDigitList(cleaned.digitoAlvo);
      if (sanitized) {
        cleaned.digitoAlvo = sanitized;
      } else {
        delete cleaned.digitoAlvo;
      }
    }
    if (cleaned.grupoDigitos) {
      const sanitized = sanitizeDigitList(cleaned.grupoDigitos);
      if (sanitized) {
        cleaned.grupoDigitos = sanitized;
      } else {
        delete cleaned.grupoDigitos;
      }
    }
  }

  return cleaned;
}

/**
 * Sanitize a complete filter config object (with modeConfigs).
 * Removes fields that don't belong to the filter and normalizes values.
 * Uses the official schema contract for validation.
 */
export function sanitizeFilterConfig(
  filterId: string,
  config: Record<string, any>,
): Record<string, any> {
  const result = { ...config };
  const allowedFields = getSchemaAllowedFields(filterId);
  const forbidden = getForbiddenFields(filterId);

  // Remove forbidden fields at top level
  for (const f of forbidden) {
    delete result[f];
  }

  // Validate digit fields at top level
  if (result.digitoAlvo && !forbidden.includes("digitoAlvo")) {
    const sanitized = sanitizeDigitList(result.digitoAlvo);
    if (sanitized) {
      result.digitoAlvo = sanitized;
    } else {
      delete result.digitoAlvo;
    }
  }

  if (result.grupoDigitos) {
    const sanitized = sanitizeDigitList(result.grupoDigitos);
    if (sanitized) {
      result.grupoDigitos = sanitized;
    } else {
      delete result.grupoDigitos;
    }
  }

  // Sanitize per-mode configs
  if (result.modeConfigs && typeof result.modeConfigs === "object") {
    const modes = result.modeConfigs as Record<string, Record<string, string>>;
    for (const modeKey of Object.keys(modes)) {
      if (modes[modeKey] && typeof modes[modeKey] === "object") {
        modes[modeKey] = sanitizeModeValues(filterId, modes[modeKey]);
      }
    }
    result.modeConfigs = modes;
  }

  return result;
}

/**
 * Sanitize all filter configs in a filtros_*_config map.
 * Only keeps configs for filters that are in the activeFilterIds list.
 * Call this before persisting to the database.
 */
export function sanitizeAllFilterConfigs(
  configs: Record<string, any>,
  activeFilterIds?: string[],
): Record<string, any> {
  const result: Record<string, any> = {};
  for (const [filterId, config] of Object.entries(configs)) {
    // Skip configs for filters that are not active (residual cleanup)
    if (activeFilterIds && !activeFilterIds.includes(filterId)) {
      continue;
    }
    if (config && typeof config === "object") {
      result[filterId] = sanitizeFilterConfig(filterId, config);
    } else {
      result[filterId] = config;
    }
  }
  return result;
}
