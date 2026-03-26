import {
  Hash, EyeOff, RefreshCw, Shuffle, RotateCcw,
  BarChart3, Percent, TrendingUp, Activity, Gauge,
  Zap, Timer, Target, Layers, Sparkles, Bot,
  ArrowUpDown, GitBranch, Repeat, Clock, Binary,
  ListOrdered, PieChart, Sigma, Calculator, ShoppingBag,
  TrendingDown, LineChart, CandlestickChart, Waves, Mountain,
  AlertTriangle, Shield, Crosshair, Orbit, Flame,
  Trophy, Swords, Eye, Brain, Dices, BarChart2
} from "lucide-react";
import type React from "react";

// ---- Types ----
export type FilterFieldType = "digitoAlvo" | "janelaAnalise" | "operador" | "frequencia" | "decisaoCompra" | "limiar" | "periodo" | "nivelRSI" | "desvio" | "multiplicador" | "sequenciaMin" | "grupoDigitos";

export interface FilterHoverInfo {
  oqueFaz: string;
  quandoUsar: string;
  recomendadoPara: string[];
  compatibilidade: "digits" | "price" | "volatility" | "universal";
}

export interface FilterFieldConfig {
  field: FilterFieldType;
  label: string;
  placeholder: string;
  type: "text" | "number" | "select";
  options?: { value: string; label: string }[];
  tooltip: string;
  /** Minimum allowed value (for number fields) */
  min?: number;
}

export interface FilterSpeedImpact {
  veloz: string;
  normal: string;
  preciso: string;
}

export interface FilterDef {
  id: string;
  code: string;
  name: string;
  icon: React.ElementType;
  category: string;
  hover: FilterHoverInfo;
  fields: FilterFieldConfig[];
  explanation: { bullets: string[] };
  speedImpact: FilterSpeedImpact;
  /** Minimum ticks required in buffer for this filter to evaluate. 0 = no history needed. */
  requiredTicks: number;
  /** If true, filter auto-passes in VELOZ mode without evaluation (e.g. Win/Loss Virtual). */
  velozBypass?: boolean;
}

// ---- Shared field builders ----
const digitoAlvoField: FilterFieldConfig = {
  field: "digitoAlvo", label: "Dígitos Analisados", placeholder: "Ex: 0, 3, 7", type: "text",
  tooltip: "Define quais dígitos (0-9) a IA deve monitorar. Separe por vírgula. A IA só avaliará esses dígitos ao decidir a entrada. Quanto menos dígitos, mais precisa mas menos frequente a análise."
};
const janelaField: FilterFieldConfig = {
  field: "janelaAnalise", label: "Janela de Análise", placeholder: "20", type: "number",
  tooltip: "Número de ticks/resultados recentes que a IA analisa para tomar a decisão. Valores menores (5-10) tornam a IA mais rápida e reativa, mas menos precisa. Valores maiores (20-50) dão mais confiança estatística, mas a IA demora mais para reagir a mudanças.",
  min: 2,
};
const operadorField: FilterFieldConfig = {
  field: "operador", label: "Operador", placeholder: "Selecione", type: "select",
  tooltip: "Define a condição matemática que a IA usa para comparar o valor observado com o limite configurado. Exemplo: '>= 3' significa que a IA só libera a entrada se o valor for 3 ou mais.",
  options: [
    { value: ">=", label: ">= Maior ou igual" }, { value: "<=", label: "<= Menor ou igual" },
    { value: "==", label: "== Igual a" }, { value: ">", label: "> Maior que" },
    { value: "<", label: "< Menor que" }, { value: "!=", label: "!= Diferente de" },
  ],
};
const frequenciaField: FilterFieldConfig = {
  field: "frequencia", label: "Frequência", placeholder: "3", type: "number",
  tooltip: "Quantidade de ocorrências que a IA precisa detectar dentro da janela de análise para considerar o filtro válido. Valores altos exigem mais confirmações (mais preciso, menos entradas). Valores baixos liberam entradas mais rápido."
};
const decisaoField: FilterFieldConfig = {
  field: "decisaoCompra", label: "Decisão de Compra", placeholder: "", type: "select",
  tooltip: "Direção da operação quando o filtro é ativado. 'Herdar' usa a direção configurada na análise principal. 'Ambos' opera a favor do sinal detectado pelo filtro. No filtro Loss Virtual, 'Ambos' inverte a direção do padrão perdedor."
};
const periodoField: FilterFieldConfig = {
  field: "periodo", label: "Período", placeholder: "14", type: "number",
  tooltip: "Número de períodos usados no cálculo do indicador técnico. Períodos curtos (5-9) reagem rápido mas geram mais sinais falsos. Períodos longos (14-21) são mais confiáveis mas atrasam a reação."
};
const limiarField: FilterFieldConfig = {
  field: "limiar", label: "Limiar", placeholder: "50", type: "number",
  tooltip: "Valor de referência para a comparação. A IA compara o resultado da análise com este valor usando o operador configurado. Ajuste conforme a sensibilidade desejada — valores extremos filtram mais entradas."
};
const sequenciaMinField: FilterFieldConfig = {
  field: "sequenciaMin", label: "Sequência Mínima", placeholder: "3", type: "number",
  tooltip: "Número mínimo de ocorrências consecutivas necessárias para que a IA considere o padrão válido. Sequências maiores (4-5) são mais raras mas mais confiáveis. Sequências menores (2-3) geram mais entradas."
};
const grupoDigitosField: FilterFieldConfig = {
  field: "grupoDigitos", label: "Grupo de Dígitos", placeholder: "Ex: 0,1,2", type: "text",
  tooltip: "Lista customizada de dígitos que a IA trata como um grupo único. Separe por vírgula. A IA avaliará o comportamento coletivo desse grupo (frequência, dominância) para decidir a entrada."
};
const desvioField: FilterFieldConfig = {
  field: "desvio", label: "Desvio Padrão", placeholder: "2", type: "number",
  tooltip: "Multiplicador do desvio padrão usado para calcular a largura das bandas. Valores menores (1-1.5) criam bandas mais estreitas e geram mais sinais. Valores maiores (2-3) criam bandas mais largas e filtram apenas movimentos extremos."
};
const multiplicadorField: FilterFieldConfig = {
  field: "multiplicador", label: "Multiplicador", placeholder: "1.5", type: "number",
  tooltip: "Fator multiplicador aplicado sobre a medida base (ex: volatilidade média). A IA compara o valor atual com a média × multiplicador. Valores altos (2-3) exigem movimentos mais extremos para ativar o filtro."
};

// ---- Digit recommendation sets ----
const digitRec = ["Digit Over/Under", "Digit Even/Odd", "Digit Matches/Differs"];
const priceRec = ["Rise/Fall", "Higher/Lower"];
const volatilityRec = ["Crash/Boom (Mercados Sintéticos)"];

// ---- Complete Filter Registry ----
export const filterRegistry: FilterDef[] = [
  // ===== ANÁLISE DE DÍGITOS =====
  {
    id: "dg01", code: "DG-01", name: "Frequência de Dígito", icon: Hash, category: "Análise de Dígitos",
    hover: { oqueFaz: "Conta quantas vezes um dígito aparece nos últimos N resultados.", quandoUsar: "Quando um dígito está aparecendo muito ou pouco.", recomendadoPara: digitRec, compatibilidade: "digits" },
    fields: [digitoAlvoField, janelaField, operadorField, frequenciaField, decisaoField],
    explanation: { bullets: ["O que observa: Conta quantas vezes um dígito aparece.", "Quando é válido: A frequência atende à condição definida.", "O que acontece: Libera a entrada se o dígito estiver raro ou frequente."] },
    speedImpact: { veloz: "Janela pequena (5-10) e frequência baixa (1-2) — a IA opera em quase todos os ticks.", normal: "Janela média (15-20) e frequência moderada (3-4) — equilíbrio entre velocidade e precisão.", preciso: "Janela grande (30-50) e frequência alta (5+) — a IA espera padrões muito claros antes de operar." },
    requiredTicks: 5,
  },
  {
    id: "dg02", code: "DG-02", name: "Sequência de Dígitos", icon: ListOrdered, category: "Análise de Dígitos",
    hover: { oqueFaz: "Detecta padrões sequenciais nos últimos dígitos.", quandoUsar: "Quando há um padrão repetitivo nos resultados.", recomendadoPara: digitRec, compatibilidade: "digits" },
    fields: [janelaField, sequenciaMinField, decisaoField],
    explanation: { bullets: ["O que observa: Identifica padrões sequenciais nos dígitos.", "Quando é válido: Um padrão é detectado na janela.", "O que acontece: Sinaliza oportunidade baseada no padrão."] },
    speedImpact: { veloz: "Sequência mínima de 2 — detecta padrões curtos frequentemente.", normal: "Sequência de 3-4 — padrões moderados com boa confiabilidade.", preciso: "Sequência de 5+ — apenas padrões muito claros são considerados." },
    requiredTicks: 5,
  },
  {
    id: "dg03", code: "DG-03", name: "Sequência de Dígitos Iguais", icon: RefreshCw, category: "Análise de Dígitos",
    hover: { oqueFaz: "Identifica quando o mesmo dígito aparece consecutivamente.", quandoUsar: "Quando há repetição alta de um dígito.", recomendadoPara: digitRec, compatibilidade: "digits" },
    fields: [digitoAlvoField, sequenciaMinField, decisaoField],
    explanation: { bullets: ["O que observa: Identifica sequências de dígitos iguais consecutivos.", "Quando é válido: A sequência atinge o tamanho definido.", "O que acontece: Sinaliza possível mudança ou continuação."] },
    speedImpact: { veloz: "Sequência de 2 — captura repetições simples, muito frequente.", normal: "Sequência de 3 — repetição tripla, evento moderadamente raro.", preciso: "Sequência de 4+ — evento raro, alta confiança quando ocorre." },
    requiredTicks: 2,
  },
  {
    id: "dg04", code: "DG-04", name: "Sequência de Dígitos Diferentes", icon: Shuffle, category: "Análise de Dígitos",
    hover: { oqueFaz: "Detecta quando dígitos diferentes aparecem sem repetição.", quandoUsar: "Quando a variação de dígitos está muito alta.", recomendadoPara: digitRec, compatibilidade: "digits" },
    fields: [sequenciaMinField, janelaField, decisaoField],
    explanation: { bullets: ["O que observa: Identifica sequências de dígitos diferentes consecutivos.", "Quando é válido: Não há repetição nos últimos X resultados.", "O que acontece: Sinaliza alta variação de dígitos."] },
    speedImpact: { veloz: "Sequência de 3-4 — variação normal, ocorre com frequência.", normal: "Sequência de 5-6 — variação significativa, moderadamente raro.", preciso: "Sequência de 7+ — altíssima variação, evento muito raro." },
    requiredTicks: 3,
  },
  {
    id: "dg05", code: "DG-05", name: "Alternância de Paridade", icon: ArrowUpDown, category: "Análise de Dígitos",
    hover: { oqueFaz: "Analisa alternância entre par e ímpar nos resultados.", quandoUsar: "Quando par/ímpar está alternando consistentemente.", recomendadoPara: digitRec, compatibilidade: "digits" },
    fields: [janelaField, sequenciaMinField, decisaoField],
    explanation: { bullets: ["O que observa: Detecta padrões de alternância par/ímpar.", "Quando é válido: A alternância atinge o limiar configurado.", "O que acontece: Libera entrada baseada na tendência de alternância."] },
    speedImpact: { veloz: "Sequência de 2-3 — alternâncias curtas, frequente.", normal: "Sequência de 4-5 — alternância consistente, moderado.", preciso: "Sequência de 6+ — padrão forte de alternância, raro." },
    requiredTicks: 2,
  },
  {
    id: "dg06", code: "DG-06", name: "Sequência de Paridade", icon: Layers, category: "Análise de Dígitos",
    hover: { oqueFaz: "Identifica sequências de pares ou ímpares consecutivos.", quandoUsar: "Quando par ou ímpar domina os resultados.", recomendadoPara: digitRec, compatibilidade: "digits" },
    fields: [sequenciaMinField, janelaField, decisaoField],
    explanation: { bullets: ["O que observa: Identifica sequências de paridade (ex: par, par, par).", "Quando é válido: A sequência atinge o tamanho definido.", "O que acontece: Sinaliza possível inversão de paridade."] },
    speedImpact: { veloz: "Sequência de 2-3 — dominância simples, muito frequente.", normal: "Sequência de 4-5 — dominância clara, moderado.", preciso: "Sequência de 6+ — dominância extrema, muito raro." },
    requiredTicks: 2,
  },
  {
    id: "dg07", code: "DG-07", name: "Frequência de Paridade", icon: Percent, category: "Análise de Dígitos",
    hover: { oqueFaz: "Conta a proporção de pares vs ímpares na janela.", quandoUsar: "Quando a distribuição par/ímpar está desbalanceada.", recomendadoPara: digitRec, compatibilidade: "digits" },
    fields: [janelaField, operadorField, frequenciaField, decisaoField],
    explanation: { bullets: ["O que observa: Proporção de pares vs ímpares.", "Quando é válido: O desbalanceamento atende à condição.", "O que acontece: Libera entrada favorecendo o lado menos frequente."] },
    speedImpact: { veloz: "Janela pequena e frequência baixa — desbalanceamentos são comuns.", normal: "Janela média com frequência moderada — filtra ruído.", preciso: "Janela grande e frequência alta — apenas desbalanceamentos extremos." },
    requiredTicks: 5,
  },
  {
    id: "dg08", code: "DG-08", name: "Maioria de Paridade", icon: PieChart, category: "Análise de Dígitos",
    hover: { oqueFaz: "Determina se par ou ímpar é maioria nos últimos resultados.", quandoUsar: "Para confirmar tendência de paridade.", recomendadoPara: digitRec, compatibilidade: "digits" },
    fields: [janelaField, limiarField, decisaoField],
    explanation: { bullets: ["O que observa: Qual paridade domina a janela.", "Quando é válido: Uma paridade excede o limiar definido.", "O que acontece: Confirma ou nega tendência de paridade."] },
    speedImpact: { veloz: "Limiar baixo (55-60%) — qualquer leve dominância ativa o filtro.", normal: "Limiar médio (65-70%) — dominância clara necessária.", preciso: "Limiar alto (75%+) — apenas dominância extrema de paridade." },
    requiredTicks: 5,
  },
  {
    id: "dg09", code: "DG-09", name: "Sequência Over/Under", icon: ArrowUpDown, category: "Análise de Dígitos",
    hover: { oqueFaz: "Detecta sequências de dígitos acima ou abaixo de um limite.", quandoUsar: "Quando dígitos altos ou baixos dominam.", recomendadoPara: digitRec, compatibilidade: "digits" },
    fields: [limiarField, sequenciaMinField, janelaField, decisaoField],
    explanation: { bullets: ["O que observa: Sequências de dígitos over/under.", "Quando é válido: A sequência atinge o tamanho definido.", "O que acontece: Sinaliza oportunidade de reversão."] },
    speedImpact: { veloz: "Sequência de 2 com limiar 5 — ocorre frequentemente.", normal: "Sequência de 3-4 — padrão moderado de dominância.", preciso: "Sequência de 5+ — dominância sustentada, muito raro." },
    requiredTicks: 2,
  },
  {
    id: "dg10", code: "DG-10", name: "Frequência Over/Under", icon: BarChart2, category: "Análise de Dígitos",
    hover: { oqueFaz: "Conta proporção de dígitos acima/abaixo do limiar na janela.", quandoUsar: "Quando over ou under está desbalanceado.", recomendadoPara: digitRec, compatibilidade: "digits" },
    fields: [limiarField, janelaField, operadorField, frequenciaField, decisaoField],
    explanation: { bullets: ["O que observa: Proporção de over vs under.", "Quando é válido: O desbalanceamento atende à condição.", "O que acontece: Libera entrada no lado menos frequente."] },
    speedImpact: { veloz: "Frequência baixa e janela curta — desbalanceamentos comuns.", normal: "Parâmetros médios — equilíbrio entre sinais e precisão.", preciso: "Frequência alta e janela longa — apenas desvios extremos." },
    requiredTicks: 5,
  },
  {
    id: "dg11", code: "DG-11", name: "Ausência de Dígito", icon: EyeOff, category: "Análise de Dígitos",
    hover: { oqueFaz: "Detecta quando um dígito não aparece há X ticks.", quandoUsar: "Quando um dígito está ausente por muito tempo.", recomendadoPara: digitRec, compatibilidade: "digits" },
    fields: [digitoAlvoField, janelaField, operadorField, frequenciaField, decisaoField],
    explanation: { bullets: ["O que observa: Detecta quando um dígito não aparece há X ticks.", "Quando é válido: O dígito está ausente pelo tempo definido.", "O que acontece: Libera a entrada apostando no retorno do dígito."] },
    speedImpact: { veloz: "Janela curta (10-15) — ausências curtas, eventos frequentes.", normal: "Janela média (20-30) — ausência significativa.", preciso: "Janela grande (40+) — apenas ausências muito longas ativam." },
    requiredTicks: 10,
  },
  {
    id: "dg12", code: "DG-12", name: "Dígito Retorna", icon: RotateCcw, category: "Análise de Dígitos",
    hover: { oqueFaz: "Detecta quando um dígito ausente reaparece.", quandoUsar: "Para capturar o momento exato do retorno.", recomendadoPara: digitRec, compatibilidade: "digits" },
    fields: [digitoAlvoField, janelaField, decisaoField],
    explanation: { bullets: ["O que observa: Detecta quando um dígito retorna após ausência.", "Quando é válido: O dígito reaparece após X ticks.", "O que acontece: Libera a entrada no momento do retorno."] },
    speedImpact: { veloz: "Janela curta — retornos rápidos são capturados, mais sinais.", normal: "Janela média — retornos após ausência moderada.", preciso: "Janela grande — apenas retornos após longas ausências." },
    requiredTicks: 5,
  },
  {
    id: "dg13", code: "DG-13", name: "Dígito Retorna à Posição", icon: Crosshair, category: "Análise de Dígitos",
    hover: { oqueFaz: "Verifica se o dígito reaparece na mesma posição.", quandoUsar: "Para padrões posicionais de dígitos.", recomendadoPara: digitRec, compatibilidade: "digits" },
    fields: [digitoAlvoField, janelaField, decisaoField],
    explanation: { bullets: ["O que observa: Posição do dígito nos resultados.", "Quando é válido: O dígito retorna à posição esperada.", "O que acontece: Confirma padrão posicional."] },
    speedImpact: { veloz: "Janela curta — padrões posicionais curtos, frequente.", normal: "Janela média — padrões posicionais moderados.", preciso: "Janela grande — apenas padrões posicionais muito claros." },
    requiredTicks: 5,
  },
  {
    id: "dg14", code: "DG-14", name: "Dígito Atrasado", icon: Clock, category: "Análise de Dígitos",
    hover: { oqueFaz: "Identifica dígitos estatisticamente 'atrasados' na distribuição.", quandoUsar: "Quando um dígito deveria aparecer mas não apareceu.", recomendadoPara: digitRec, compatibilidade: "digits" },
    fields: [digitoAlvoField, janelaField, limiarField, decisaoField],
    explanation: { bullets: ["O que observa: Atraso estatístico de um dígito.", "Quando é válido: O atraso excede o limiar.", "O que acontece: Sinaliza que o dígito é esperado."] },
    speedImpact: { veloz: "Limiar baixo — considera atrasado rapidamente, mais entradas.", normal: "Limiar médio — atraso significativo necessário.", preciso: "Limiar alto — apenas atrasos estatisticamente extremos." },
    requiredTicks: 10,
  },
  {
    id: "dg15", code: "DG-15", name: "Dígito Esperado", icon: Target, category: "Análise de Dígitos",
    hover: { oqueFaz: "Calcula qual dígito tem maior probabilidade de aparecer.", quandoUsar: "Para entrada com base probabilística.", recomendadoPara: digitRec, compatibilidade: "digits" },
    fields: [janelaField, limiarField, decisaoField],
    explanation: { bullets: ["O que observa: Probabilidade de cada dígito.", "Quando é válido: Um dígito está significativamente sub-representado (gap >= limiar).", "O que acontece: Sugere entrada no dígito mais esperado."] },
    speedImpact: { veloz: "Limiar baixo (1) — qualquer sub-representação ativa, muitos sinais.", normal: "Limiar médio (2) — sub-representação clara necessária.", preciso: "Limiar alto (3+) — apenas dígitos muito atrasados ativam o filtro." },
    requiredTicks: 10,
  },
  {
    id: "dg16", code: "DG-16", name: "Repetição de Dígito", icon: Repeat, category: "Análise de Dígitos",
    hover: { oqueFaz: "Detecta quando o mesmo dígito repete imediatamente.", quandoUsar: "Para capturar repetições consecutivas.", recomendadoPara: digitRec, compatibilidade: "digits" },
    fields: [digitoAlvoField, sequenciaMinField, decisaoField],
    explanation: { bullets: ["O que observa: Repetição imediata do mesmo dígito.", "Quando é válido: O dígito se repete X vezes.", "O que acontece: Sinaliza padrão de repetição."] },
    speedImpact: { veloz: "Sequência de 2 — repetição simples, relativamente comum.", normal: "Sequência de 3 — repetição tripla, moderado.", preciso: "Sequência de 4+ — repetição longa, muito raro." },
    requiredTicks: 2,
  },
  {
    id: "dg17", code: "DG-17", name: "Distribuição de Dígitos", icon: BarChart3, category: "Análise de Dígitos",
    hover: { oqueFaz: "Analisa a distribuição completa dos dígitos 0-9.", quandoUsar: "Para visão geral do comportamento dos dígitos.", recomendadoPara: digitRec, compatibilidade: "digits" },
    fields: [janelaField, limiarField, decisaoField],
    explanation: { bullets: ["O que observa: Distribuição de todos os dígitos na janela via chi-quadrado.", "Quando é válido: O desvio da distribuição uniforme excede o limiar.", "O que acontece: Identifica dígitos sub ou sobre-representados."] },
    speedImpact: { veloz: "Limiar baixo (5-10) — desvios leves ativam, mais sinais.", normal: "Limiar médio (15) — desvios significativos.", preciso: "Limiar alto (20+) — apenas desvios estatisticamente extremos." },
    requiredTicks: 10,
  },
  {
    id: "dg18", code: "DG-18", name: "Ranking de Dígitos", icon: Trophy, category: "Análise de Dígitos",
    hover: { oqueFaz: "Classifica os dígitos por frequência de aparição.", quandoUsar: "Para identificar os dígitos mais e menos frequentes.", recomendadoPara: digitRec, compatibilidade: "digits" },
    fields: [janelaField, limiarField, decisaoField],
    explanation: { bullets: ["O que observa: Ranking de frequência dos dígitos.", "Quando é válido: O dígito líder tem vantagem >= limiar sobre o segundo.", "O que acontece: Sugere entrada baseada no dígito dominante."] },
    speedImpact: { veloz: "Limiar baixo (1) — qualquer liderança ativa, mais sinais.", normal: "Limiar médio (2) — liderança clara necessária.", preciso: "Limiar alto (3+) — apenas dominância forte do dígito líder." },
    requiredTicks: 10,
  },
  {
    id: "dg19", code: "DG-19", name: "Entropia dos Dígitos", icon: Brain, category: "Análise de Dígitos",
    hover: { oqueFaz: "Mede a aleatoriedade/previsibilidade dos dígitos.", quandoUsar: "Para saber se os dígitos estão previsíveis ou caóticos.", recomendadoPara: digitRec, compatibilidade: "digits" },
    fields: [janelaField, limiarField, decisaoField],
    explanation: { bullets: ["O que observa: Nível de entropia (aleatoriedade) dos dígitos.", "Quando é válido: A entropia está abaixo do limiar (previsível).", "O que acontece: Libera entrada quando há padrão detectável."] },
    speedImpact: { veloz: "Limiar alto de entropia — aceita mais aleatoriedade, mais sinais.", normal: "Limiar médio — exige previsibilidade moderada.", preciso: "Limiar baixo — só opera quando os dígitos estão muito previsíveis." },
    requiredTicks: 15,
  },
  {
    id: "dg20", code: "DG-20", name: "Média dos Últimos Dígitos", icon: Calculator, category: "Análise de Dígitos",
    hover: { oqueFaz: "Calcula a média aritmética dos últimos N dígitos.", quandoUsar: "Para detectar tendências de dígitos altos ou baixos.", recomendadoPara: digitRec, compatibilidade: "digits" },
    fields: [janelaField, operadorField, limiarField, decisaoField],
    explanation: { bullets: ["O que observa: Média dos últimos dígitos.", "Quando é válido: A média atende à condição definida.", "O que acontece: Sinaliza tendência de dígitos altos ou baixos."] },
    speedImpact: { veloz: "Janela curta e limiar próximo de 4.5 — quase sempre ativa.", normal: "Janela média e limiar moderado — equilíbrio.", preciso: "Janela grande e limiar extremo — apenas tendências fortes." },
    requiredTicks: 5,
  },
  {
    id: "dg21", code: "DG-21", name: "Catálogo de Dígitos", icon: ShoppingBag, category: "Análise de Dígitos",
    hover: { oqueFaz: "Permite selecionar um conjunto customizado de dígitos.", quandoUsar: "Para criar filtros com grupos personalizados.", recomendadoPara: digitRec, compatibilidade: "digits" },
    fields: [grupoDigitosField, janelaField, decisaoField],
    explanation: { bullets: ["O que observa: Ocorrência de um grupo específico de dígitos.", "Quando é válido: O grupo aparece conforme configurado.", "O que acontece: Libera entrada para o grupo selecionado."] },
    speedImpact: { veloz: "Grupo grande (5+ dígitos) — muitas ocorrências possíveis.", normal: "Grupo médio (3-4 dígitos) — moderado.", preciso: "Grupo pequeno (1-2 dígitos) — ocorrências muito específicas." },
    requiredTicks: 5,
  },

  // ===== ANÁLISE DE PREÇO (INDICADORES) =====
  {
    id: "in01", code: "IN-01", name: "Momentum de Preço", icon: TrendingUp, category: "Análise de Preço",
    hover: { oqueFaz: "Mede a velocidade de mudança do preço.", quandoUsar: "Para detectar aceleração ou desaceleração do preço.", recomendadoPara: priceRec, compatibilidade: "price" },
    fields: [periodoField, operadorField, limiarField, decisaoField],
    explanation: { bullets: ["O que observa: Velocidade de variação do preço.", "Quando é válido: O momentum atende à condição.", "O que acontece: Sinaliza tendência forte ou fraca."] },
    speedImpact: { veloz: "Período curto (5) e limiar baixo — detecta micro-movimentos.", normal: "Período médio (10-14) — momentum confiável.", preciso: "Período longo (20+) e limiar alto — apenas tendências fortes." },
    requiredTicks: 10,
  },
  {
    id: "in02", code: "IN-02", name: "Preço vs Média Móvel", icon: LineChart, category: "Análise de Preço",
    hover: { oqueFaz: "Compara o preço atual com a média móvel.", quandoUsar: "Para identificar se o preço está acima ou abaixo da média.", recomendadoPara: priceRec, compatibilidade: "price" },
    fields: [periodoField, decisaoField],
    explanation: { bullets: ["O que observa: Posição do preço em relação à média.", "Quando é válido: O preço cruza ou se afasta da média.", "O que acontece: Sinaliza oportunidade de compra/venda."] },
    speedImpact: { veloz: "Período curto (5-9) — cruza frequentemente, muitos sinais.", normal: "Período médio (14-20) — cruzamentos significativos.", preciso: "Período longo (30+) — apenas tendências de longo prazo." },
    requiredTicks: 10,
  },
  {
    id: "in03", code: "IN-03", name: "Cruzamento de Médias", icon: GitBranch, category: "Análise de Preço",
    hover: { oqueFaz: "Detecta quando uma média móvel curta cruza a longa.", quandoUsar: "Para sinais de reversão de tendência.", recomendadoPara: priceRec, compatibilidade: "price" },
    fields: [
      { field: "periodo", label: "Período Curto", placeholder: "9", type: "number", tooltip: "Número de ticks para a média móvel rápida. Valores menores (5-9) reagem mais rápido a mudanças de tendência." },
      { field: "limiar", label: "Período Longo", placeholder: "21", type: "number", tooltip: "Número de ticks para a média móvel lenta. Quando a média curta cruza a longa, a IA detecta uma reversão de tendência." },
      decisaoField,
    ],
    explanation: { bullets: ["O que observa: Cruzamento entre duas médias móveis.", "Quando é válido: A média curta cruza a longa.", "O que acontece: Sinaliza mudança de tendência."] },
    speedImpact: { veloz: "Períodos curtos (5/12) — cruzamentos frequentes.", normal: "Períodos médios (9/21) — sinais de reversão confiáveis.", preciso: "Períodos longos (14/50) — apenas grandes reversões de tendência." },
    requiredTicks: 21,
  },
  {
    id: "in04", code: "IN-04", name: "Inclinação da Média Móvel", icon: TrendingDown, category: "Análise de Preço",
    hover: { oqueFaz: "Mede a inclinação (ângulo) da média móvel.", quandoUsar: "Para confirmar força da tendência.", recomendadoPara: priceRec, compatibilidade: "price" },
    fields: [periodoField, operadorField, limiarField, decisaoField],
    explanation: { bullets: ["O que observa: Ângulo da média móvel.", "Quando é válido: A inclinação atende à condição.", "O que acontece: Confirma ou nega tendência."] },
    speedImpact: { veloz: "Período curto e limiar baixo — qualquer inclinação ativa.", normal: "Parâmetros médios — inclinação significativa.", preciso: "Período longo e limiar alto — apenas tendências muito fortes." },
    requiredTicks: 14,
  },
  {
    id: "in05", code: "IN-05", name: "RSI (Força Relativa)", icon: Activity, category: "Análise de Preço",
    hover: { oqueFaz: "Mede sobrecompra/sobrevenda do ativo (0-100).", quandoUsar: "Quando o RSI está em extremos (<30 ou >70).", recomendadoPara: priceRec, compatibilidade: "price" },
    fields: [periodoField, operadorField, { field: "limiar", label: "Nível RSI", placeholder: "30 ou 70", type: "number", tooltip: "Nível do RSI que ativa o filtro. Valores abaixo de 30 indicam sobrevenda (possível alta). Acima de 70 indicam sobrecompra (possível queda). A IA só libera a entrada quando o RSI atinge este nível." }, decisaoField],
    explanation: { bullets: ["O que observa: Índice de Força Relativa (RSI).", "Quando é válido: O RSI atinge níveis extremos.", "O que acontece: Sinaliza reversão por sobrecompra/sobrevenda."] },
    speedImpact: { veloz: "RSI 40/60 — ativa em condições leves, muitas entradas.", normal: "RSI 30/70 — extremos padrão, equilíbrio.", preciso: "RSI 20/80 — apenas extremos raros ativam o filtro." },
    requiredTicks: 14,
  },
  {
    id: "in06", code: "IN-06", name: "MACD", icon: BarChart3, category: "Análise de Preço",
    hover: { oqueFaz: "Detecta convergência/divergência de médias móveis.", quandoUsar: "Para confirmar tendência e detectar reversões.", recomendadoPara: priceRec, compatibilidade: "price" },
    fields: [decisaoField],
    explanation: { bullets: ["O que observa: Cruzamento da linha MACD com a linha de sinal.", "Quando é válido: Há cruzamento ou divergência.", "O que acontece: Sinaliza continuação ou reversão de tendência."] },
    speedImpact: { veloz: "Configuração padrão — cruzamentos naturais do MACD.", normal: "Frequência média — filtro sólido de tendência.", preciso: "Combinado com outros filtros — confirma apenas tendências fortes." },
    requiredTicks: 26,
  },
  {
    id: "in07", code: "IN-07", name: "Estocástico", icon: Gauge, category: "Análise de Preço",
    hover: { oqueFaz: "Compara o preço de fechamento com o range do período.", quandoUsar: "Para detectar condições de sobrecompra/sobrevenda.", recomendadoPara: priceRec, compatibilidade: "price" },
    fields: [periodoField, operadorField, limiarField, decisaoField],
    explanation: { bullets: ["O que observa: Posição do preço no range do período.", "Quando é válido: O estocástico atinge extremos.", "O que acontece: Sinaliza possível reversão."] },
    speedImpact: { veloz: "Período curto e limiar 40/60 — sinais frequentes.", normal: "Período médio e limiar 20/80 — extremos padrão.", preciso: "Período longo e limiar 10/90 — apenas extremos raros." },
    requiredTicks: 14,
  },
  {
    id: "in08", code: "IN-08", name: "Bandas de Bollinger", icon: Waves, category: "Análise de Preço",
    hover: { oqueFaz: "Mostra volatilidade através de bandas ao redor da média.", quandoUsar: "Quando o preço toca ou rompe as bandas.", recomendadoPara: priceRec, compatibilidade: "price" },
    fields: [periodoField, desvioField, decisaoField],
    explanation: { bullets: ["O que observa: Posição do preço em relação às bandas.", "Quando é válido: O preço toca ou rompe uma banda.", "O que acontece: Sinaliza reversão ou rompimento."] },
    speedImpact: { veloz: "Desvio 1.0-1.5 — bandas estreitas, toques frequentes.", normal: "Desvio 2.0 — configuração padrão, equilíbrio.", preciso: "Desvio 2.5-3.0 — bandas largas, apenas movimentos extremos." },
    requiredTicks: 20,
  },
  {
    id: "in09", code: "IN-09", name: "Largura das Bandas de Bollinger", icon: Waves, category: "Análise de Preço",
    hover: { oqueFaz: "Mede a distância entre as bandas superior e inferior.", quandoUsar: "Para detectar squeeze (compressão) de volatilidade.", recomendadoPara: priceRec, compatibilidade: "price" },
    fields: [periodoField, operadorField, limiarField, decisaoField],
    explanation: { bullets: ["O que observa: Largura entre as bandas de Bollinger.", "Quando é válido: A largura atende à condição (squeeze).", "O que acontece: Sinaliza possível explosão de volatilidade."] },
    speedImpact: { veloz: "Limiar alto — detecta squeeze leve, mais sinais.", normal: "Limiar médio — squeeze significativo.", preciso: "Limiar baixo — apenas compressão extrema de volatilidade." },
    requiredTicks: 20,
  },
  {
    id: "in10", code: "IN-10", name: "Expansão de Volatilidade", icon: Zap, category: "Análise de Preço",
    hover: { oqueFaz: "Detecta quando a volatilidade expande rapidamente.", quandoUsar: "Antes de movimentos explosivos do preço.", recomendadoPara: priceRec, compatibilidade: "price" },
    fields: [janelaField, multiplicadorField, decisaoField],
    explanation: { bullets: ["O que observa: Expansão súbita da volatilidade.", "Quando é válido: A volatilidade expande acima do multiplicador.", "O que acontece: Alerta para movimento forte iminente."] },
    speedImpact: { veloz: "Multiplicador 1.0-1.2 — qualquer expansão leve ativa.", normal: "Multiplicador 1.5-2.0 — expansão significativa.", preciso: "Multiplicador 2.5+ — apenas explosões extremas de volatilidade." },
    requiredTicks: 20,
  },
  {
    id: "in11", code: "IN-11", name: "Volatilidade Instantânea", icon: Gauge, category: "Análise de Preço",
    hover: { oqueFaz: "Mede a volatilidade no momento atual em relação à média.", quandoUsar: "Para filtrar entradas em alta/baixa volatilidade.", recomendadoPara: [...priceRec, ...volatilityRec], compatibilidade: "price" },
    fields: [janelaField, operadorField, limiarField, decisaoField],
    explanation: { bullets: ["O que observa: Nível atual de volatilidade.", "Quando é válido: A volatilidade atende à condição.", "O que acontece: Filtra entradas por nível de volatilidade."] },
    speedImpact: { veloz: "Limiar permissivo — aceita maioria dos níveis de volatilidade.", normal: "Limiar médio — filtra volatilidade indesejada.", preciso: "Limiar rigoroso — opera apenas em faixa estreita de volatilidade." },
    requiredTicks: 10,
  },
  {
    id: "in12", code: "IN-12", name: "Sequência de Ticks (Price Action)", icon: CandlestickChart, category: "Análise de Preço",
    hover: { oqueFaz: "Analisa padrões nos últimos ticks de preço.", quandoUsar: "Para detectar padrões de price action em ticks.", recomendadoPara: priceRec, compatibilidade: "price" },
    fields: [janelaField, sequenciaMinField, decisaoField],
    explanation: { bullets: ["O que observa: Padrões nos movimentos de tick.", "Quando é válido: Um padrão reconhecível é detectado.", "O que acontece: Sinaliza oportunidade baseada em price action."] },
    speedImpact: { veloz: "Sequência curta (2-3) — padrões simples, frequente.", normal: "Sequência média (4-5) — padrões mais complexos.", preciso: "Sequência longa (6+) — apenas padrões muito claros." },
    requiredTicks: 5,
  },

  // ===== MERCADOS ESPECÍFICOS =====
  {
    id: "mk01", code: "MK-01", name: "Detecção de Spike", icon: AlertTriangle, category: "Mercados Específicos",
    hover: { oqueFaz: "Detecta spikes nos mercados Crash/Boom da Deriv.", quandoUsar: "Antes de entrar em mercados Crash/Boom.", recomendadoPara: volatilityRec, compatibilidade: "volatility" },
    fields: [janelaField, multiplicadorField, decisaoField],
    explanation: { bullets: ["O que observa: Movimentos bruscos (spikes) no preço.", "Quando é válido: Um spike é detectado.", "O que acontece: Alerta ou libera entrada pós-spike."] },
    speedImpact: { veloz: "Multiplicador baixo (1.0-1.5) — detecta micro-spikes frequentes.", normal: "Multiplicador médio (2.0) — spikes claros.", preciso: "Multiplicador alto (3.0+) — apenas mega-spikes." },
    requiredTicks: 10,
  },
  {
    id: "mk02", code: "MK-02", name: "Pós-Spike (Correção)", icon: Shield, category: "Mercados Específicos",
    hover: { oqueFaz: "Identifica o período de correção após um spike.", quandoUsar: "Para entrar na correção após spike em Crash/Boom.", recomendadoPara: volatilityRec, compatibilidade: "volatility" },
    fields: [janelaField, limiarField, decisaoField],
    explanation: { bullets: ["O que observa: Comportamento do preço após um spike.", "Quando é válido: A correção atinge o limiar.", "O que acontece: Libera entrada na correção."] },
    speedImpact: { veloz: "Limiar baixo — entra cedo na correção, mais oportunidades.", normal: "Limiar médio — espera correção moderada.", preciso: "Limiar alto — aguarda correção completa antes de entrar." },
    requiredTicks: 15,
  },
  {
    id: "mk03", code: "MK-03", name: "Região de Spike", icon: Mountain, category: "Mercados Específicos",
    hover: { oqueFaz: "Detecta se o preço atual está próximo de uma zona de spike recente.", quandoUsar: "Para entrar ou evitar zonas onde spikes ocorreram recentemente.", recomendadoPara: volatilityRec, compatibilidade: "volatility" },
    fields: [janelaField, multiplicadorField, limiarField, decisaoField],
    explanation: { bullets: ["O que observa: Zonas de spike recentes dentro da janela.", "Quando é válido: O preço atual está próximo de uma zona de spike.", "O que acontece: Sinaliza risco ou oportunidade na zona."] },
    speedImpact: { veloz: "Janela curta e limiar alto — detecta proximidade facilmente.", normal: "Janela média e limiar moderado — zonas significativas.", preciso: "Janela grande e limiar baixo — apenas proximidade extrema a spikes." },
    requiredTicks: 20,
  },
  {
    id: "mk04", code: "MK-04", name: "Micro Tendência", icon: TrendingUp, category: "Mercados Específicos",
    hover: { oqueFaz: "Detecta tendências de curto prazo em ticks.", quandoUsar: "Para scalping em mercados sintéticos.", recomendadoPara: [...priceRec, ...volatilityRec], compatibilidade: "universal" },
    fields: [janelaField, sequenciaMinField, decisaoField],
    explanation: { bullets: ["O que observa: Tendência nos últimos ticks.", "Quando é válido: A micro tendência é confirmada.", "O que acontece: Libera entrada na direção da tendência."] },
    speedImpact: { veloz: "Sequência de 2-3 — micro tendências curtas, muito frequente.", normal: "Sequência de 4-5 — tendência moderada confirmada.", preciso: "Sequência de 6+ — apenas tendências muito claras." },
    requiredTicks: 3,
  },
  {
    id: "mk05", code: "MK-05", name: "Reversão Curta", icon: RotateCcw, category: "Mercados Específicos",
    hover: { oqueFaz: "Detecta reversões de curto prazo no preço.", quandoUsar: "Para capturar reversões rápidas em sintéticos.", recomendadoPara: priceRec, compatibilidade: "universal" },
    fields: [janelaField, limiarField, decisaoField],
    explanation: { bullets: ["O que observa: Sinais de reversão no curto prazo.", "Quando é válido: A reversão é confirmada.", "O que acontece: Libera entrada contra a tendência anterior."] },
    speedImpact: { veloz: "Janela curta e limiar baixo — reversões mínimas ativam.", normal: "Parâmetros médios — reversões claras.", preciso: "Janela grande e limiar alto — apenas reversões fortes e confirmadas." },
    requiredTicks: 5,
  },

  // ===== FILTROS AVANÇADOS =====
  {
    id: "av01", code: "AV-01", name: "Win Virtual", icon: Eye, category: "Filtros Avançados",
    hover: { oqueFaz: "Simula entradas virtuais e conta vitórias.", quandoUsar: "Para validar estratégia antes de entrar com dinheiro real.", recomendadoPara: [...digitRec, ...priceRec], compatibilidade: "universal" },
    fields: [janelaField, operadorField, frequenciaField, decisaoField],
    explanation: { bullets: ["O que observa: Resultados de operações virtuais.", "Quando é válido: O número de wins virtuais atende à condição.", "O que acontece: Libera entrada real após confirmação virtual.", "⚡ Modo Veloz: Opera imediatamente sem confirmação virtual."] },
    speedImpact: { veloz: "Bypass automático — opera em todos os ticks sem confirmação virtual.", normal: "Frequência de 3-4 wins — validação moderada antes de operar.", preciso: "Frequência de 5+ wins — exige muitas vitórias virtuais antes de arriscar." },
    requiredTicks: 0,
    velozBypass: true,
  },
  {
    id: "av02", code: "AV-02", name: "Loss Virtual", icon: Eye, category: "Filtros Avançados",
    hover: { oqueFaz: "Simula entradas virtuais e conta derrotas.", quandoUsar: "Para esperar losses se acumularem antes de entrar.", recomendadoPara: [...digitRec, ...priceRec], compatibilidade: "universal" },
    fields: [janelaField, operadorField, frequenciaField, decisaoField],
    explanation: { bullets: ["O que observa: Resultados de losses virtuais.", "Quando é válido: O número de losses atende à condição.", "O que acontece: Libera entrada após ciclo de losses.", "⚡ Modo Veloz: Opera imediatamente sem confirmação virtual."] },
    speedImpact: { veloz: "Bypass automático — opera em todos os ticks sem confirmação virtual.", normal: "Frequência de 3-5 losses — aguarda um número moderado de losses virtuais.", preciso: "Frequência de 6+ losses — aguarda muitos losses virtuais, entradas raras mas com alta confiança." },
    requiredTicks: 0,
    velozBypass: true,
  },
  {
    id: "av03", code: "AV-03", name: "Ciclos de Vitória/Derrota", icon: Orbit, category: "Filtros Avançados",
    hover: { oqueFaz: "Analisa ciclos alternados de vitórias e derrotas.", quandoUsar: "Para identificar padrões cíclicos nos resultados.", recomendadoPara: [...digitRec, ...priceRec], compatibilidade: "universal" },
    fields: [janelaField, sequenciaMinField, decisaoField],
    explanation: { bullets: ["O que observa: Padrões cíclicos de win/loss.", "Quando é válido: Um ciclo é identificado.", "O que acontece: Libera entrada no ponto ideal do ciclo."] },
    speedImpact: { veloz: "Sequência de 2 — ciclos curtos, sinais frequentes.", normal: "Sequência de 3-4 — ciclos claros, moderado.", preciso: "Sequência de 5+ — apenas ciclos muito definidos." },
    requiredTicks: 0,
  },
  {
    id: "av04", code: "AV-04", name: "Condição de Grupo de Dígitos", icon: Dices, category: "Filtros Avançados",
    hover: { oqueFaz: "Avalia condições para um grupo customizado de dígitos.", quandoUsar: "Para estratégias com múltiplos dígitos alvo.", recomendadoPara: digitRec, compatibilidade: "digits" },
    fields: [grupoDigitosField, janelaField, operadorField, frequenciaField, decisaoField],
    explanation: { bullets: ["O que observa: Comportamento de um grupo de dígitos.", "Quando é válido: A condição do grupo é atendida.", "O que acontece: Libera entrada baseada no grupo."] },
    speedImpact: { veloz: "Grupo grande e frequência baixa — condições fáceis de atingir.", normal: "Grupo médio e frequência moderada — equilíbrio.", preciso: "Grupo pequeno e frequência alta — condições muito específicas." },
    requiredTicks: 5,
  },
  {
    id: "av05", code: "AV-05", name: "Validação por Grupo Vencedor/Perdedor", icon: Swords, category: "Filtros Avançados",
    hover: { oqueFaz: "Valida entrada comparando grupos vencedores vs perdedores.", quandoUsar: "Para confirmar que o grupo alvo está vencendo.", recomendadoPara: digitRec, compatibilidade: "digits" },
    fields: [grupoDigitosField, janelaField, limiarField, decisaoField],
    explanation: { bullets: ["O que observa: Performance de grupos de dígitos.", "Quando é válido: O grupo vencedor atende ao limiar.", "O que acontece: Libera entrada no grupo com melhor performance."] },
    speedImpact: { veloz: "Limiar baixo (55%) — qualquer vantagem mínima libera entrada.", normal: "Limiar médio (65-70%) — vantagem clara necessária.", preciso: "Limiar alto (80%+) — apenas dominância absoluta do grupo." },
    requiredTicks: 10,
  },
];

// ---- Helpers ----
export const getFilterById = (id: string): FilterDef | undefined => filterRegistry.find((f) => f.id === id);

/**
 * Calculate the minimum ticks needed for a set of active filters.
 * Returns the maximum requiredTicks among all filters.
 * If no filters, returns 0 (immediate operation).
 */
export function calculateMinRequiredTicks(filterIds: string[]): number {
  if (filterIds.length === 0) return 0;
  return Math.max(
    ...filterIds.map((id) => {
      const filter = getFilterById(id);
      return filter?.requiredTicks ?? 0;
    })
  );
}

export const filterCategories = [
  "Todos",
  "Análise de Dígitos",
  "Análise de Preço",
  "Mercados Específicos",
  "Filtros Avançados",
];

export const categoryIconMap: Record<string, React.ElementType> = {
  "Análise de Dígitos": Hash,
  "Análise de Preço": TrendingUp,
  "Mercados Específicos": AlertTriangle,
  "Filtros Avançados": Brain,
};

export const compatibilityLabel = (compat: FilterHoverInfo["compatibilidade"]): string => {
  switch (compat) {
    case "digits": return "✅ Compatível com Digit Over/Under, Even/Odd, Matches/Differs";
    case "price": return "✅ Compatível com Rise/Fall, Higher/Lower";
    case "volatility": return "✅ Compatível com Crash/Boom (Sintéticos)";
    case "universal": return "✅ Compatível com todos os tipos de negociação";
  }
};

// Trade type → compatible filter types mapping
const digitTradeTypes = [
  "Over / Under", "Matches / Differs", "Even / Odd",
];
const priceTradeTypes = [
  "Rise/Fall Equal", "Rise / Fall", "Reset Call / Put",
  "High / Low Ticks", "High / Low", "Touch / No Touch",
  "Ends In / Ends Out", "Ends In / Ends Out (Expiry)",
];
const volatilityTradeTypes = [
  "Multipliers", "Accumulators",
];

// Top recommended filter IDs per compatibility type (curated best picks)
const aiPicksByType: Record<string, string[]> = {
  digits: ["dg01", "dg11", "dg14", "dg15", "dg03", "dg07", "dg09", "av01"],
  price: ["in01", "in05", "in02", "in08", "in03", "in12", "mk04", "av01"],
  volatility: ["mk01", "mk02", "mk03", "in10", "in11", "mk04", "mk05", "av01"],
};

export interface AIRecommendation {
  filterIds: string[];
  reason: string;
  type: "digits" | "price" | "volatility" | "unknown";
}

export function getAIRecommendedFilters(tradeType: string): AIRecommendation {
  if (digitTradeTypes.includes(tradeType)) {
    return {
      filterIds: aiPicksByType.digits,
      reason: `Filtros otimizados para negociação de dígitos (${tradeType}). Foco em frequência, ausência e previsão de dígitos.`,
      type: "digits",
    };
  }
  if (priceTradeTypes.includes(tradeType)) {
    return {
      filterIds: aiPicksByType.price,
      reason: `Filtros otimizados para ${tradeType}. Foco em indicadores de preço, tendência e price action.`,
      type: "price",
    };
  }
  if (volatilityTradeTypes.includes(tradeType)) {
    return {
      filterIds: aiPicksByType.volatility,
      reason: `Filtros otimizados para ${tradeType}. Foco em detecção de spike, volatilidade e micro tendências.`,
      type: "volatility",
    };
  }
  // Universal fallback
  return {
    filterIds: ["dg01", "in05", "mk04", "av01"],
    reason: "Selecione um tipo de negociação para recomendações mais precisas.",
    type: "unknown",
  };
}

// ---- Compatibility check based on Deriv API trade types ----
export function getTradeTypeCategory(tradeType: string): "digits" | "price" | "volatility" | "unknown" {
  if (digitTradeTypes.includes(tradeType)) return "digits";
  if (priceTradeTypes.includes(tradeType)) return "price";
  if (volatilityTradeTypes.includes(tradeType)) return "volatility";
  return "unknown";
}

export function isFilterCompatible(filter: FilterDef, tradeType: string): boolean {
  if (!tradeType) return true; // No trade type selected = all enabled
  if (filter.hover.compatibilidade === "universal") return true;
  const category = getTradeTypeCategory(tradeType);
  if (category === "unknown") return true; // Unknown trade type = all enabled
  return filter.hover.compatibilidade === category;
}
