import { supabase } from "@/lib/supabaseClient";
import { sanitizeAllFilterConfigs } from "./sanitizeFilterConfig";

export interface StrategyFormData {
  nome: string;
  descricao: string;
  icon_index: number;
  status: "ativa" | "rascunho" | "desativada";
  precisao_min?: number | null;
  precisao_max?: number | null;
  retorno_min?: number | null;
  retorno_max?: number | null;
  mercado_entrada?: string;
  tipo_entrada?: string;
  direcao_entrada?: string;
  digit_prediction_entrada?: string;
  duration_entrada?: number | null;
  duration_unit_entrada?: "ticks" | "segundos" | "minutos";
  soros_level?: number;
  delay_win?: number;
  filtros_entrada?: string[];
  recuperacao_ativa?: boolean;
  copiar_params?: boolean;
  mercado_recuperacao?: string;
  tipo_recuperacao?: string;
  direcao_recuperacao?: string;
  digit_prediction_recuperacao?: string;
  duration_recuperacao?: number | null;
  duration_unit_recuperacao?: "ticks" | "segundos" | "minutos" | null;
  filtros_recuperacao?: string[];
  
  pausa_tecnica?: boolean;
  pausa_losses?: number | null;
  pausa_duracao?: number | null;
  delay_loss?: boolean;
  delay_segundos?: number | null;
  stop_blindado?: boolean;
  stop_ativar_pct?: number | null;
  stop_proteger_pct?: number | null;
  valor_entrada?: number | null;
  alvo_lucro?: number | null;
  modo_negociacao?: "veloz" | "normal" | "preciso";
  perfil_risco?: "fixo" | "conservador" | "moderado" | "agressivo";
  limite_perda?: number | null;
  stop_loss_blindado?: boolean;
  filtros_entrada_config?: Record<string, any>;
  filtros_recuperacao_config?: Record<string, any>;
  filtros_entrada_pct?: number;
  filtros_recuperacao_pct?: number;
  perfis_recuperacao?: Record<string, any>;
}

function parseNum(val: string): number | null {
  if (!val || val.trim() === "") return null;
  const n = Number(val);
  return isNaN(n) ? null : n;
}

export function formToStrategy(form: Record<string, any>): Omit<StrategyFormData, "status"> & { status: string } {
  return {
    nome: form.nome || "Sem nome",
    descricao: form.descricao || "",
    icon_index: form.selectedIcon ?? 0,
    status: form.saveStatus || "rascunho",
    precisao_min: parseNum(form.precMin),
    precisao_max: parseNum(form.precMax),
    retorno_min: parseNum(form.retMin),
    retorno_max: parseNum(form.retMax),
    mercado_entrada: form.mercadoEntrada || null,
    tipo_entrada: form.tipoEntrada || null,
    direcao_entrada: form.direcao || null,
    digit_prediction_entrada: form.digitPredictionEntrada || null,
    digit_prediction_recuperacao: form.digitPredictionRecuperacao || null,
    duration_unit_entrada: form.durationUnitEntrada || "ticks",
    duration_entrada: parseNum(form.durationEntrada),
    soros_level: parseNum(form.sorosLevel) ?? 0,
    delay_win: parseNum(form.delayWin) ?? 0,
    filtros_entrada: form.filtrosEntrada || [],
    recuperacao_ativa: form.recuperacaoAtiva ?? false,
    copiar_params: form.copiarParams ?? false,
    mercado_recuperacao: form.mercadoRecuperacao || null,
    tipo_recuperacao: form.tipoRecuperacao || null,
    direcao_recuperacao: form.direcaoRec || null,
    duration_recuperacao: parseNum(form.durationRecuperacao),
    duration_unit_recuperacao: form.durationUnitRecuperacao || null,
    filtros_recuperacao: form.filtrosRecuperacao || [],
    
    pausa_tecnica: form.pausaTecnica ?? false,
    pausa_losses: parseNum(form.pausaLosses),
    pausa_duracao: parseNum(form.pausaDuracao),
    delay_loss: form.delayLoss ?? false,
    delay_segundos: parseNum(form.delaySegundos),
    stop_blindado: form.stopBlindado ?? false,
    stop_ativar_pct: parseNum(form.stopAtivarPct),
    stop_proteger_pct: parseNum(form.stopProtegerPct),
    valor_entrada: parseNum(form.valorEntrada),
    alvo_lucro: parseNum(form.alvoLucro),
    modo_negociacao: form.modoNegociacao || "normal",
    perfil_risco: form.perfilRisco || "fixo",
    limite_perda: parseNum(form.limitePerda),
    stop_loss_blindado: form.stopLossBlindado ?? false,
    filtros_entrada_config: sanitizeAllFilterConfigs(form.filtrosEntradaConfig || {}, form.filtrosEntrada || []),
    filtros_recuperacao_config: sanitizeAllFilterConfigs(form.filtrosRecuperacaoConfig || {}, form.filtrosRecuperacao || []),
    filtros_entrada_pct: parseNum(form.filtrosEntradaPct) ?? 100,
    filtros_recuperacao_pct: parseNum(form.filtrosRecuperacaoPct) ?? 100,
    perfis_recuperacao: form.perfisRecuperacao || {},
  };
}

export async function saveStrategy(userId: string, data: StrategyFormData) {
  const { data: result, error } = await supabase
    .from("strategies")
    .insert({ ...data, user_id: userId } as any)
    .select()
    .single();

  if (error) throw error;
  return result;
}

export async function updateStrategy(id: string, data: Partial<StrategyFormData>) {
  const { data: result, error } = await supabase
    .from("strategies")
    .update(data as any)
    .eq("id", id)
    .select()
    .single();

  if (error) throw error;
  return result;
}

export async function deleteStrategy(id: string) {
  const { error } = await supabase.from("strategies").delete().eq("id", id);
  if (error) throw error;
}

export async function fetchStrategies(userId: string) {
  const { data, error } = await supabase
    .from("strategies")
    .select("*")
    .eq("user_id", userId)
    .order("updated_at", { ascending: false });

  if (error) throw error;
  return data;
}
