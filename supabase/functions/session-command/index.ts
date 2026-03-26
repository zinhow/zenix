import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

interface CommandPayload {
  command: "start" | "pause" | "resume" | "stop";
  strategy_id?: string;
  session_id?: string;
  params?: Record<string, unknown>;
}

// ── Filter Schema (mirrored for edge blindagem) ──────────────────────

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

interface FilterSchemaEntry {
  filterId: string;
  fields: FieldSchema[];
  forbiddenFields?: string[];
}

// Shared field definitions
const janela: FieldSchema = { field: "janelaAnalise", type: "number", required: false, default: "20", min: 2, max: 500 };
const operador: FieldSchema = { field: "operador", type: "operator", required: false, default: ">=", validValues: [">=", "<=", "==", ">", "<", "!="] };
const frequencia: FieldSchema = { field: "frequencia", type: "number", required: false, default: "1", min: 0, max: 500 };
const decisao: FieldSchema = { field: "decisaoCompra", type: "direction", required: false };
const periodo: FieldSchema = { field: "periodo", type: "number", required: false, default: "14", min: 2, max: 200 };
const limiar: FieldSchema = { field: "limiar", type: "number", required: false, default: "50", min: 0, max: 10000 };
const sequenciaMin: FieldSchema = { field: "sequenciaMin", type: "number", required: false, default: "3", min: 1, max: 100 };
const digitoAlvo: FieldSchema = { field: "digitoAlvo", type: "digit-list", required: false };
const grupoDigitos: FieldSchema = { field: "grupoDigitos", type: "digit-group", required: false };
const desvio: FieldSchema = { field: "desvio", type: "number", required: false, default: "2", min: 0.1, max: 10 };
const multiplicador: FieldSchema = { field: "multiplicador", type: "number", required: false, default: "1.5", min: 0.1, max: 100 };

const FILTER_SCHEMAS: FilterSchemaEntry[] = [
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
  { filterId: "mk01", fields: [janela, multiplicador, decisao] },
  { filterId: "mk02", fields: [janela, limiar, decisao] },
  { filterId: "mk03", fields: [janela, multiplicador, limiar, decisao] },
  { filterId: "mk04", fields: [janela, sequenciaMin, decisao] },
  { filterId: "mk05", fields: [janela, limiar, decisao] },
  { filterId: "av01", fields: [janela, operador, frequencia, decisao], forbiddenFields: ["digitoAlvo"] },
  { filterId: "av02", fields: [janela, operador, frequencia, decisao], forbiddenFields: ["digitoAlvo"] },
  { filterId: "av03", fields: [janela, sequenciaMin, decisao] },
  { filterId: "av04", fields: [grupoDigitos, janela, operador, frequencia, decisao] },
  { filterId: "av05", fields: [grupoDigitos, janela, limiar, decisao] },
];

const schemaMap = new Map<string, FilterSchemaEntry>();
for (const s of FILTER_SCHEMAS) schemaMap.set(s.filterId, s);

interface SanitizationViolation {
  filterId: string;
  field: string;
  type: "forbidden_removed" | "clamped" | "default_applied" | "invalid_removed";
  detail: string;
}

/**
 * Sanitize a single filter config's mode values.
 * Mutates config in-place, returns violations.
 */
function sanitizeModeValues(
  filterId: string,
  config: Record<string, unknown>,
): SanitizationViolation[] {
  const schema = schemaMap.get(filterId);
  if (!schema) return [];
  const violations: SanitizationViolation[] = [];

  // 1. Remove forbidden fields
  if (schema.forbiddenFields) {
    for (const forbidden of schema.forbiddenFields) {
      if (config[forbidden] !== undefined) {
        delete config[forbidden];
        violations.push({ filterId, field: forbidden, type: "forbidden_removed", detail: `Forbidden field "${forbidden}" removed` });
      }
    }
  }

  // 2. Validate declared fields
  for (const fs of schema.fields) {
    const val = config[fs.field];
    if (val === undefined || val === null || val === "") {
      if (fs.default !== undefined) {
        config[fs.field] = fs.type === "number" ? Number(fs.default) : fs.default;
        violations.push({ filterId, field: fs.field, type: "default_applied", detail: `Default "${fs.default}" applied for "${fs.field}"` });
      }
      continue;
    }

    switch (fs.type) {
      case "number": {
        const num = Number(val);
        if (isNaN(num)) {
          if (fs.default !== undefined) {
            config[fs.field] = Number(fs.default);
            violations.push({ filterId, field: fs.field, type: "invalid_removed", detail: `Invalid number "${val}" → default "${fs.default}"` });
          } else {
            delete config[fs.field];
            violations.push({ filterId, field: fs.field, type: "invalid_removed", detail: `Invalid number "${val}" removed` });
          }
        } else {
          let clamped = num;
          if (fs.min !== undefined && num < fs.min) clamped = fs.min;
          if (fs.max !== undefined && num > fs.max) clamped = fs.max;
          if (clamped !== num) {
            config[fs.field] = clamped;
            violations.push({ filterId, field: fs.field, type: "clamped", detail: `${num} clamped to ${clamped} (min=${fs.min}, max=${fs.max})` });
          }
        }
        break;
      }
      case "operator": {
        if (fs.validValues && !fs.validValues.includes(String(val))) {
          const fallback = fs.default || fs.validValues[0];
          config[fs.field] = fallback;
          violations.push({ filterId, field: fs.field, type: "invalid_removed", detail: `Invalid operator "${val}" → "${fallback}"` });
        }
        break;
      }
      case "digit-list":
      case "digit-group": {
        const str = String(val);
        const parts = str.split(",").map(s => s.trim()).filter(Boolean);
        const valid = parts.filter(p => /^[0-9]$/.test(p));
        if (valid.length === 0) {
          delete config[fs.field];
          violations.push({ filterId, field: fs.field, type: "invalid_removed", detail: `Invalid digit list "${val}" removed` });
        } else if (valid.length !== parts.length) {
          config[fs.field] = valid.join(",");
          violations.push({ filterId, field: fs.field, type: "clamped", detail: `Digit list cleaned: "${val}" → "${valid.join(",")}"` });
        }
        break;
      }
    }
  }

  return violations;
}

/**
 * Sanitize all filter configs for a strategy at the edge layer.
 * Handles both modeConfigs-based and flat configs.
 * Mutates the config object in-place.
 */
function sanitizeStrategyFilterConfigs(
  filtersConfig: Record<string, unknown>,
  activeFilterIds: string[],
): { sanitized: Record<string, unknown>; violations: SanitizationViolation[] } {
  const allViolations: SanitizationViolation[] = [];
  const result: Record<string, unknown> = {};

  for (const filterId of activeFilterIds) {
    const raw = filtersConfig[filterId];
    if (!raw || typeof raw !== "object") { result[filterId] = raw || {}; continue; }
    const cfg = { ...(raw as Record<string, unknown>) };

    // Sanitize per-mode configs
    if (cfg.modeConfigs && typeof cfg.modeConfigs === "object") {
      const modes = { ...(cfg.modeConfigs as Record<string, unknown>) };
      for (const modeKey of Object.keys(modes)) {
        if (modes[modeKey] && typeof modes[modeKey] === "object") {
          const modeVals = { ...(modes[modeKey] as Record<string, unknown>) };
          const violations = sanitizeModeValues(filterId, modeVals);
          allViolations.push(...violations);
          modes[modeKey] = modeVals;
        }
      }
      cfg.modeConfigs = modes;
    }

    // Sanitize top-level fields (flat/legacy configs)
    const reservedKeys = new Set(["modeConfigs", "bypassVeloz", "mode"]);
    const topLevel: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(cfg)) {
      if (!reservedKeys.has(key)) topLevel[key] = val;
    }
    if (Object.keys(topLevel).length > 0) {
      const violations = sanitizeModeValues(filterId, topLevel);
      allViolations.push(...violations);
      // Write back sanitized top-level fields
      for (const key of Object.keys(cfg)) {
        if (!reservedKeys.has(key)) delete cfg[key];
      }
      for (const [key, val] of Object.entries(topLevel)) {
        cfg[key] = val;
      }
    }

    result[filterId] = cfg;
  }

  return { sanitized: result, violations: allViolations };
}

// ── Main Handler ─────────────────────────────────────────────────────

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    // Get auth token
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      return new Response(JSON.stringify({ error: "Não autorizado" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Create client with user's token for auth validation
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

    const userClient = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } },
    });

    // Verify user
    const { data: { user }, error: authError } = await userClient.auth.getUser();
    if (authError || !user) {
      return new Response(JSON.stringify({ error: "Token inválido" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Parse body
    const body: CommandPayload = await req.json();
    const { command, strategy_id, session_id, params } = body;

    // Validate command type
    if (!["start", "pause", "resume", "stop"].includes(command)) {
      return new Response(JSON.stringify({ error: "Comando inválido" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Use service role for DB operations
    const adminClient = createClient(supabaseUrl, supabaseServiceKey);

    // Validate based on command type
    if (command === "start") {
      if (!strategy_id) {
        return new Response(JSON.stringify({ error: "strategy_id obrigatório para start" }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // Verify ownership of strategy and fetch config for blindagem
      const { data: strategy, error: stratError } = await adminClient
        .from("strategies")
        .select("id, user_id, status, filtros_entrada, filtros_entrada_config, filtros_recuperacao, filtros_recuperacao_config")
        .eq("id", strategy_id)
        .eq("user_id", user.id)
        .single();

      if (stratError || !strategy) {
        return new Response(JSON.stringify({ error: "Estratégia não encontrada" }), {
          status: 404,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // ── EDGE BLINDAGEM: sanitize filter configs before creating command ──
      const entradaFilters = (strategy.filtros_entrada as string[]) || [];
      const recuperacaoFilters = (strategy.filtros_recuperacao as string[]) || [];
      const entradaConfig = (strategy.filtros_entrada_config as Record<string, unknown>) || {};
      const recuperacaoConfig = (strategy.filtros_recuperacao_config as Record<string, unknown>) || {};

      const entradaResult = sanitizeStrategyFilterConfigs(entradaConfig, entradaFilters);
      const recuperacaoResult = sanitizeStrategyFilterConfigs(recuperacaoConfig, recuperacaoFilters);
      const allViolations = [...entradaResult.violations, ...recuperacaoResult.violations];

      // If violations found, update the strategy in DB with sanitized configs
      if (allViolations.length > 0) {
        console.log(`[EdgeBlindagem] ${allViolations.length} violation(s) sanitized for strategy ${strategy_id}:`, 
          allViolations.map(v => `${v.filterId}.${v.field}: ${v.type}`));

        const { error: updateError } = await adminClient
          .from("strategies")
          .update({
            filtros_entrada_config: entradaResult.sanitized,
            filtros_recuperacao_config: recuperacaoResult.sanitized,
          })
          .eq("id", strategy_id);

        if (updateError) {
          console.error("[EdgeBlindagem] Failed to persist sanitized configs:", updateError);
          // Non-fatal — worker will still sanitize at runtime
        }
      }

      // Check for existing active session (running or starting)
      const { data: runningSession } = await adminClient
        .from("trading_sessions")
        .select("id")
        .eq("user_id", user.id)
        .in("status", ["running", "starting", "paused"])
        .limit(1)
        .maybeSingle();

      if (runningSession) {
        return new Response(JSON.stringify({ error: "Já existe uma sessão em execução" }), {
          status: 409,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // Check for pending start command
      const { data: pendingStart } = await adminClient
        .from("engine_commands")
        .select("id")
        .eq("user_id", user.id)
        .eq("command_type", "start")
        .eq("status", "pending")
        .limit(1)
        .maybeSingle();

      if (pendingStart) {
        return new Response(JSON.stringify({ error: "Comando de start já pendente" }), {
          status: 409,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // Verify user has active deriv account
      const { data: activeAccount } = await adminClient
        .from("deriv_accounts")
        .select("id, token, account_id")
        .eq("user_id", user.id)
        .eq("is_active", true)
        .limit(1)
        .maybeSingle();

      if (!activeAccount) {
        return new Response(JSON.stringify({ error: "Nenhuma conta Deriv ativa" }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
    }

    if (["pause", "resume", "stop"].includes(command)) {
      if (!session_id) {
        return new Response(JSON.stringify({ error: "session_id obrigatório para " + command }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // Verify ownership of session
      const { data: session, error: sessError } = await adminClient
        .from("trading_sessions")
        .select("id, user_id, status")
        .eq("id", session_id)
        .eq("user_id", user.id)
        .single();

      if (sessError || !session) {
        return new Response(JSON.stringify({ error: "Sessão não encontrada" }), {
          status: 404,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // Validate session state for command
      if (command === "pause" && session.status !== "running") {
        return new Response(JSON.stringify({ error: "Sessão não está rodando" }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      if (command === "resume" && session.status !== "paused") {
        return new Response(JSON.stringify({ error: "Sessão não está pausada" }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
    }

    // Insert command into queue
    const { data: cmd, error: insertError } = await adminClient
      .from("engine_commands")
      .insert({
        user_id: user.id,
        session_id: session_id || null,
        strategy_id: strategy_id || null,
        command_type: command,
        payload: params || {},
        status: "pending",
      })
      .select()
      .single();

    if (insertError) {
      console.error("Insert error:", insertError);
      return new Response(JSON.stringify({ error: "Erro ao criar comando" }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    return new Response(JSON.stringify({
      success: true,
      command_id: cmd.id,
      command_type: command,
      status: "pending",
    }), {
      status: 201,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });

  } catch (err) {
    console.error("Unexpected error:", err);
    return new Response(JSON.stringify({ error: "Erro interno" }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
