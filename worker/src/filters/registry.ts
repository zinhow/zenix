/**
 * Worker-side filter registry.
 * Maps filter IDs to tick requirements and special behaviors.
 * Must stay in sync with the frontend filterRegistry.
 */

interface FilterMeta {
  requiredTicks: number;
  /** Default velozBypass if not overridden by per-filter config. Only av01/av02 default to true. */
  defaultVelozBypass: boolean;
  /** Human-readable filter name for logs/audit */
  name: string;
}

const filterMeta: Record<string, FilterMeta> = {
  // Análise de Dígitos
  dg01: { requiredTicks: 5, defaultVelozBypass: false, name: "Frequência de Dígito" },
  dg02: { requiredTicks: 5, defaultVelozBypass: false, name: "Sequência de Dígitos" },
  dg03: { requiredTicks: 2, defaultVelozBypass: false, name: "Sequência de Dígitos Iguais" },
  dg04: { requiredTicks: 3, defaultVelozBypass: false, name: "Sequência de Dígitos Diferentes" },
  dg05: { requiredTicks: 2, defaultVelozBypass: false, name: "Alternância de Paridade" },
  dg06: { requiredTicks: 2, defaultVelozBypass: false, name: "Sequência de Paridade" },
  dg07: { requiredTicks: 5, defaultVelozBypass: false, name: "Frequência de Paridade" },
  dg08: { requiredTicks: 5, defaultVelozBypass: false, name: "Maioria de Paridade" },
  dg09: { requiredTicks: 2, defaultVelozBypass: false, name: "Sequência Over/Under" },
  dg10: { requiredTicks: 5, defaultVelozBypass: false, name: "Frequência Over/Under" },
  dg11: { requiredTicks: 10, defaultVelozBypass: false, name: "Ausência de Dígito" },
  dg12: { requiredTicks: 5, defaultVelozBypass: false, name: "Dígito Retorna" },
  dg13: { requiredTicks: 5, defaultVelozBypass: false, name: "Dígito Retorna à Posição" },
  dg14: { requiredTicks: 10, defaultVelozBypass: false, name: "Dígito Atrasado" },
  dg15: { requiredTicks: 10, defaultVelozBypass: false, name: "Dígito Esperado" },
  dg16: { requiredTicks: 5, defaultVelozBypass: false, name: "Repetição de Dígito" },
  dg17: { requiredTicks: 10, defaultVelozBypass: false, name: "Distribuição de Dígitos" },
  dg18: { requiredTicks: 10, defaultVelozBypass: false, name: "Ranking de Dígitos" },
  dg19: { requiredTicks: 15, defaultVelozBypass: false, name: "Entropia dos Dígitos" },
  dg20: { requiredTicks: 5, defaultVelozBypass: false, name: "Média dos Últimos Dígitos" },
  dg21: { requiredTicks: 5, defaultVelozBypass: false, name: "Catálogo de Dígitos" },

  // Análise de Preço
  in01: { requiredTicks: 10, defaultVelozBypass: false, name: "Momentum de Preço" },
  in02: { requiredTicks: 10, defaultVelozBypass: false, name: "Preço vs Média Móvel" },
  in03: { requiredTicks: 21, defaultVelozBypass: false, name: "Cruzamento de Médias" },
  in04: { requiredTicks: 14, defaultVelozBypass: false, name: "Inclinação da Média Móvel" },
  in05: { requiredTicks: 14, defaultVelozBypass: false, name: "RSI (Força Relativa)" },
  in06: { requiredTicks: 26, defaultVelozBypass: false, name: "MACD" },
  in07: { requiredTicks: 14, defaultVelozBypass: false, name: "Estocástico" },
  in08: { requiredTicks: 20, defaultVelozBypass: false, name: "Bandas de Bollinger" },
  in09: { requiredTicks: 20, defaultVelozBypass: false, name: "Largura das Bandas de Bollinger" },
  in10: { requiredTicks: 20, defaultVelozBypass: false, name: "Expansão de Volatilidade" },
  in11: { requiredTicks: 10, defaultVelozBypass: false, name: "Volatilidade Instantânea" },
  in12: { requiredTicks: 5, defaultVelozBypass: false, name: "Sequência de Ticks (Price Action)" },

  // Mercados Específicos
  mk01: { requiredTicks: 10, defaultVelozBypass: false, name: "Detecção de Spike" },
  mk02: { requiredTicks: 15, defaultVelozBypass: false, name: "Pós-Spike (Correção)" },
  mk03: { requiredTicks: 20, defaultVelozBypass: false, name: "Região de Spike" },
  mk04: { requiredTicks: 3, defaultVelozBypass: false, name: "Micro Tendência" },
  mk05: { requiredTicks: 5, defaultVelozBypass: false, name: "Reversão Curta" },

  // Filtros Avançados
  av01: { requiredTicks: 0, defaultVelozBypass: true, name: "Win Virtual" },
  av02: { requiredTicks: 0, defaultVelozBypass: true, name: "Loss Virtual" },
  av03: { requiredTicks: 0, defaultVelozBypass: false, name: "Ciclos de Vitória/Derrota" },
  av04: { requiredTicks: 5, defaultVelozBypass: false, name: "Condição de Grupo de Dígitos" },
  av05: { requiredTicks: 10, defaultVelozBypass: false, name: "Validação por Grupo Vencedor/Perdedor" },
};

/**
 * Get the required ticks for a filter by ID.
 * Returns 0 if filter is not found (safe default).
 */
export function getFilterRequiredTicks(filterId: string): number {
  return filterMeta[filterId]?.requiredTicks ?? 0;
}

/**
 * Check if a filter should auto-pass (bypass) in VELOZ mode.
 * Uses per-filter config from strategy if available, otherwise falls back to registry default.
 *
 * @param filterId - The filter ID
 * @param filterConfig - Optional per-filter config from strategy (filtros_*_config[filterId])
 */
export function isVelozBypassFilter(
  filterId: string,
  filterConfig?: Record<string, unknown>,
): boolean {
  // Per-filter user config takes priority
  if (filterConfig && typeof filterConfig.bypassVeloz === "boolean") {
    return filterConfig.bypassVeloz;
  }
  // Fall back to registry default
  return filterMeta[filterId]?.defaultVelozBypass ?? false;
}

/**
 * Get all registered filter IDs.
 */
export function getRegisteredFilterIds(): string[] {
  return Object.keys(filterMeta);
}

/**
 * Get the human-readable name for a filter by ID.
 * Returns the uppercased ID if not found.
 */
export function getFilterName(filterId: string): string {
  return filterMeta[filterId]?.name ?? filterId.toUpperCase();
}
