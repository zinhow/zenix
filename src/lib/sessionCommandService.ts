import { supabase } from "@/lib/supabaseClient";
import type { TablesInsert, Enums } from "@/integrations/supabase/types";
import { getUnimplementedFilters } from "./implementedFilters";
import { filterRegistry } from "./filterRegistry";
import { sanitizeAllFilterConfigs } from "./sanitizeFilterConfig";

export interface CommandResponse {
  success: boolean;
  command_id?: string;
  command_type?: string;
  status?: string;
  error?: string;
  existing_session?: boolean;
}

/**
 * Send a "start" command to the backend worker.
 * Validates that all active filters are implemented before sending.
 */
export async function sendStartCommand(strategyId: string): Promise<CommandResponse> {
  // Pre-check: does the user already have an active session?
  const activeSession = await getActiveSession();
  if (activeSession) {
    return {
      success: false,
      existing_session: true,
      error: "Já existe uma sessão ativa. Redirecionando para o monitor.",
    };
  }

  // Get current user
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    return { success: false, error: "Usuário não autenticado." };
  }

  // Load strategy to validate filters
  const { data: strategy, error: loadErr } = await supabase
    .from("strategies")
    .select("id, user_id, filtros_entrada, filtros_recuperacao, filtros_entrada_config, filtros_recuperacao_config, status")
    .eq("id", strategyId)
    .single();

  if (loadErr || !strategy) {
    return { success: false, error: "Não foi possível carregar a estratégia." };
  }

  // Validate strategy status
  if (strategy.status !== "ativa") {
    return { success: false, error: `Estratégia com status '${strategy.status}' não pode ser iniciada. Altere para 'Ativa' primeiro.` };
  }

  // Validate all active filters are implemented
  const allFilters = [
    ...(strategy.filtros_entrada || []),
    ...(strategy.filtros_recuperacao || []),
  ];
  const unimplemented = getUnimplementedFilters(allFilters);

  if (unimplemented.length > 0) {
    const names = unimplemented.map((id) => {
      const def = filterRegistry.find((f) => f.id === id);
      return def ? `${def.code} (${def.name})` : id;
    });
    return {
      success: false,
      error: `Os seguintes filtros ainda não estão implementados no motor e precisam ser removidos antes de iniciar: ${names.join(", ")}`,
    };
  }

  // Sanitize filter configs (client-side blindagem)
  const entradaFilters = (strategy.filtros_entrada as string[]) || [];
  const recuperacaoFilters = (strategy.filtros_recuperacao as string[]) || [];
  const entradaConfig = (strategy.filtros_entrada_config as Record<string, any>) || {};
  const recuperacaoConfig = (strategy.filtros_recuperacao_config as Record<string, any>) || {};

  const sanitizedEntrada = sanitizeAllFilterConfigs(entradaConfig, entradaFilters);
  const sanitizedRecuperacao = sanitizeAllFilterConfigs(recuperacaoConfig, recuperacaoFilters);

  // Persist sanitized configs if changed
  const entradaChanged = JSON.stringify(sanitizedEntrada) !== JSON.stringify(entradaConfig);
  const recuperacaoChanged = JSON.stringify(sanitizedRecuperacao) !== JSON.stringify(recuperacaoConfig);
  if (entradaChanged || recuperacaoChanged) {
    await supabase
      .from("strategies")
      .update({
        filtros_entrada_config: sanitizedEntrada,
        filtros_recuperacao_config: sanitizedRecuperacao,
      })
      .eq("id", strategyId);
  }

  // Check for existing active session
  const { data: runningSession } = await supabase
    .from("trading_sessions")
    .select("id")
    .in("status", ["running", "starting", "paused"])
    .limit(1)
    .maybeSingle();

  if (runningSession) {
    return { success: false, error: "Já existe uma sessão em execução" };
  }

  // Check for pending/processing start command
  // Only "processing" commands (worker actively handling) block new starts.
  // "pending" commands older than 90s are orphans and are ignored.
  const ninetySecondsAgo = new Date(Date.now() - 90 * 1000).toISOString();
  const { data: processingStart } = await supabase
    .from("engine_commands")
    .select("id, status, created_at")
    .eq("command_type", "start")
    .eq("user_id", user.id)
    .eq("status", "processing")
    .limit(1)
    .maybeSingle();

  if (processingStart) {
    return { success: false, error: "Comando de start em processamento pelo worker" };
  }

  // Block only very recent pending commands (< 90s) to prevent rapid double-clicks
  const { data: recentPending } = await supabase
    .from("engine_commands")
    .select("id, status, created_at")
    .eq("command_type", "start")
    .eq("user_id", user.id)
    .eq("status", "pending")
    .gte("created_at", ninetySecondsAgo)
    .limit(1)
    .maybeSingle();

  if (recentPending) {
    return { success: false, error: "Comando de start já pendente. Aguarde até 90 segundos." };
  }

  // Check active deriv account
  const { data: activeAccount } = await supabase
    .from("deriv_accounts")
    .select("id")
    .eq("user_id", user.id)
    .eq("is_active", true)
    .limit(1)
    .maybeSingle();

  if (!activeAccount) {
    return { success: false, error: "Nenhuma conta Deriv ativa" };
  }

  return sendCommand({
    command: "start",
    strategy_id: strategyId,
  });
}

/**
 * Send a "pause" command to the backend worker
 */
export async function sendPauseCommand(sessionId: string): Promise<CommandResponse> {
  return sendCommand({
    command: "pause",
    session_id: sessionId,
  });
}

/**
 * Send a "resume" command to the backend worker
 */
export async function sendResumeCommand(sessionId: string): Promise<CommandResponse> {
  return sendCommand({
    command: "resume",
    session_id: sessionId,
  });
}

/**
 * Send a "stop" command to the backend worker.
 * Deduplicates: if a pending/processing stop already exists for this session, skip.
 */
export async function sendStopCommand(sessionId: string): Promise<CommandResponse> {
  const { data: existing } = await supabase
    .from("engine_commands")
    .select("id")
    .eq("session_id", sessionId)
    .eq("command_type", "stop")
    .in("status", ["pending", "processing"])
    .limit(1)
    .maybeSingle();

  if (existing) {
    return { success: true, command_id: existing.id, status: "already_pending" };
  }

  return sendCommand({
    command: "stop",
    session_id: sessionId,
  });
}

/**
 * Internal: insert command directly into engine_commands table
 */
async function sendCommand(payload: {
  command: Enums<"engine_command_type">;
  strategy_id?: string;
  session_id?: string;
  params?: Record<string, unknown>;
}): Promise<CommandResponse> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    return { success: false, error: "Usuário não autenticado" };
  }

  const commandInsert: TablesInsert<"engine_commands"> = {
    user_id: user.id,
    session_id: payload.session_id || null,
    strategy_id: payload.strategy_id || null,
    command_type: payload.command,
    payload: (payload.params || {}) as unknown as import("@/integrations/supabase/types").Json,
    status: "pending",
  };

  const { data: cmd, error } = await supabase
    .from("engine_commands")
    .insert(commandInsert)
    .select()
    .single();

  if (error) {
    console.error("Insert command error:", error);
    return {
      success: false,
      error: error.message || "Erro ao enviar comando",
    };
  }

  return {
    success: true,
    command_id: cmd.id,
    command_type: payload.command,
    status: "pending",
  };
}

/**
 * Check the status of a command
 */
export async function getCommandStatus(commandId: string): Promise<{
  status: string;
  error_message: string | null;
  processed_at: string | null;
} | null> {
  const { data, error } = await supabase
    .from("engine_commands")
    .select("status, error_message, processed_at")
    .eq("id", commandId)
    .single();

  if (error) return null;
  return data;
}

/**
 * Get active session for current user (if any)
 */
export async function getActiveSession(userId?: string) {
  const { data } = await supabase
    .from("trading_sessions")
    .select("*")
    .in("status", ["running", "starting", "paused"])
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  // Extra safety: if userId provided, confirm ownership
  if (data && userId && data.user_id !== userId) {
    return null;
  }

  return data;
}
