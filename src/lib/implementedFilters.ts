/**
 * List of filter IDs that have real implementations in the worker.
 * Used by the frontend to validate before starting a strategy.
 *
 * IMPORTANT: Keep this in sync with the actual filter implementations
 * in worker/src/filters/impl/. When a new filter is implemented,
 * add its ID here AND register it via registerFilter().
 */
export const IMPLEMENTED_FILTER_IDS: ReadonlySet<string> = new Set([
  "av01", // Win Virtual
  "av02", // Loss Virtual
  "av03", // Ciclos de Vitória/Derrota
  "av04", // Condição de Grupo de Dígitos
  "av05", // Validação por Grupo Vencedor/Perdedor
  "dg01", // Frequência de Dígito
  "dg02", // Sequência de Dígitos
  "dg03", // Sequência de Dígitos Iguais
  "dg04", // Sequência de Dígitos Diferentes
  "dg05", // Alternância de Paridade
  "dg06", // Sequência de Paridade
  "dg07", // Frequência de Paridade
  "dg08", // Maioria de Paridade
  "dg09", // Sequência Over/Under
  "dg10", // Frequência Over/Under
  "dg11", // Ausência de Dígito
  "dg12", // Dígito Retorna
  "dg14", // Dígito Atrasado
  "dg15", // Dígito Esperado
  "dg16", // Repetição de Dígito (Frequência em Janela)
  "dg17", // Distribuição de Dígitos
  "dg18", // Ranking de Dígitos
  "dg19", // Entropia dos Dígitos
  "dg20", // Média dos Últimos Dígitos
  "dg21", // Catálogo de Dígitos
  "in01", // Momentum de Preço
  "in02", // Preço vs Média Móvel
  "in03", // Cruzamento de Médias
  "in04", // Inclinação da Média Móvel
  "in05", // RSI
  "in06", // MACD
  "in07", // Estocástico
  "in08", // Bandas de Bollinger
  "in09", // Largura das Bandas de Bollinger
  "in10", // Expansão de Volatilidade
  "in11", // Volatilidade Instantânea
  "in12", // Sequência de Ticks / Price Action
  "mk01", // Detecção de Spike
  "mk02", // Pós-Spike (Correção)
  "mk04", // Micro Tendência
  "mk03", // Região de Spike
  "mk05", // Reversão Curta
  "dg13", // Dígito Retorna à Posição (modular)
]);

/**
 * Check if a filter has a real implementation in the worker.
 */
export function isFilterImplemented(filterId: string): boolean {
  return IMPLEMENTED_FILTER_IDS.has(filterId);
}

/**
 * Given a list of active filter IDs, return those that are NOT implemented.
 */
export function getUnimplementedFilters(filterIds: string[]): string[] {
  return filterIds.filter((id) => !IMPLEMENTED_FILTER_IDS.has(id));
}
