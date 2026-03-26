import { useState, useMemo } from "react";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { getConfigForTradeType, contractFamilyLabel, durationUnitLabel, type TradeTypeConfig, type ContractFamily } from "@/lib/derivConfig";
import { getFilterById, isFilterCompatible, type FilterFieldConfig } from "@/lib/filterRegistry";
import { validateFilterConfig, hasFilterSchema } from "@/lib/filterSchema";
import { ArrowLeft, X, Info, CheckCircle2, Sparkles, AlertTriangle, Zap, ShieldOff } from "lucide-react";

// Bilingual labels for directions
const directionLabels: Record<string, string> = {
  "Over": "Over / Superior", "Under": "Under / Inferior", "Ambos": "Ambos / Both",
  "Rise": "Rise / Subida", "Fall": "Fall / Queda", "Call": "Call / Compra", "Put": "Put / Venda",
  "Higher": "Higher / Acima", "Lower": "Lower / Abaixo",
  "Touch": "Touch / Toque", "No Touch": "No Touch / Sem Toque",
  "Ends In": "Ends In / Termina Dentro", "Ends Out": "Ends Out / Termina Fora",
  "Up": "Up / Subida", "Down": "Down / Descida",
  "Reset Call": "Reset Call / Reinício Compra", "Reset Put": "Reset Put / Reinício Venda",
  "High Tick": "High Tick / Tick Alto", "Low Tick": "Low Tick / Tick Baixo",
  "Even": "Even / Par", "Odd": "Odd / Ímpar",
  "Matches": "Matches / Combina", "Differs": "Differs / Difere",
  "Accumulator": "Accumulator / Acumulador",
};

type ConfigMode = "veloz" | "normal" | "preciso";

export interface FilterConfigData {
  digitoAlvo: string;
  janelaAnalise: string;
  operador: string;
  frequencia: string;
  decisaoCompra: string;
  mode: ConfigMode;
  /** When true, this filter auto-passes in VELOZ mode without evaluation */
  bypassVeloz?: boolean;
  // Per-mode independent configs
  modeConfigs?: Record<ConfigMode, Record<string, string>>;
  [key: string]: any;
}

interface FilterConfigModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  filterId: string;
  filterName: string;
  filterIcon: React.ElementType;
  tradeType: string;
  config: FilterConfigData;
  onSave: (config: FilterConfigData) => void;
}

// --- Tooltip intelligence ---
const fieldTooltips: Record<string, { desc: string; impact: string }> = {
  digitoAlvo: { desc: "Define quais dígitos serão analisados pelo filtro (0-9). Separe por vírgula para múltiplos.", impact: "Impacta diretamente quais dígitos a IA monitora na janela de análise." },
  janelaAnalise: { desc: "Define quantos ticks serão analisados.", impact: "Quanto maior, mais conservador." },
  operador: { desc: "Define a condição lógica da análise (maior, menor, igual).", impact: "Impacta diretamente a sensibilidade do filtro." },
  frequencia: { desc: "Define quantas ocorrências são necessárias para validar.", impact: "Impacta a precisão da entrada." },
  decisaoCompra: { desc: "Define a direção da operação.", impact: "Impacta diretamente o tipo de contrato executado." },
  limiar: { desc: "Define o limite numérico para ativar a condição.", impact: "Impacta o ponto de disparo do filtro." },
  periodo: { desc: "Define o número de períodos para o cálculo do indicador.", impact: "Quanto maior, mais suavizado o resultado." },
  nivelRSI: { desc: "Define o nível do RSI para ativar a condição.", impact: "Impacta a sensibilidade a sobrecompra/sobrevenda." },
  desvio: { desc: "Define o desvio padrão utilizado no cálculo.", impact: "Impacta a largura das bandas ou limites." },
  multiplicador: { desc: "Define o fator multiplicador do indicador.", impact: "Impacta a amplitude do sinal." },
  sequenciaMin: { desc: "Define a sequência mínima exigida.", impact: "Quanto maior, mais raro o sinal." },
  grupoDigitos: { desc: "Define um grupo customizado de dígitos para análise.", impact: "Impacta quais dígitos serão monitorados." },
  // Extra contract fields
  barreira: { desc: "Obrigatória para este contrato. Define o nível alvo usado pela Deriv.", impact: "Impacta o ponto de referência da operação." },
  barreiraSuperior: { desc: "Delimita o topo do corredor. Necessário para contratos de duas barreiras.", impact: "Impacta o limite superior do range." },
  barreiraInferior: { desc: "Delimita a base do corredor. Necessário para contratos de duas barreiras.", impact: "Impacta o limite inferior do range." },
  unidadeDuracao: { desc: "Define a unidade de expiração permitida pelo contrato.", impact: "Impacta como a duração é calculada." },
};

function getSmartTooltip(field: string, label: string, tradeType: string, filterCompatibility?: string): string {
  const known = fieldTooltips[field];
  const base = known
    ? `${known.desc} ${known.impact}`
    : `Define ${label.toLowerCase()} dentro da estratégia. Impacta diretamente a análise.`;

  const derivCfg = getConfigForTradeType(tradeType);
  if (derivCfg) {
    return `${base} Contrato: ${contractFamilyLabel[derivCfg.contractFamily]}.`;
  }
  return base;
}

const FieldLabelWithTooltip = ({ children, tooltip }: { children: React.ReactNode; tooltip: string }) => (
  <div className="flex items-center gap-1.5">
    <Label className="text-[11px] text-muted-foreground font-semibold tracking-wider uppercase">{children}</Label>
    <Tooltip delayDuration={200}>
      <TooltipTrigger asChild>
        <span className="cursor-help">
          <Info className="h-3 w-3 text-muted-foreground hover:text-primary transition-colors" />
        </span>
      </TooltipTrigger>
      <TooltipContent
        side="top"
        className="max-w-[280px] bg-[#0E0E0E] border-[#1C1C1C] text-[#DFDFDF] text-xs leading-relaxed shadow-lg"
      >
        <p>{tooltip}</p>
      </TooltipContent>
    </Tooltip>
  </div>
);

const operadores = [
  { value: ">=", label: ">= Maior ou igual" }, { value: "<=", label: "<= Menor ou igual" },
  { value: "==", label: "== Igual a" }, { value: ">", label: "> Maior que" },
  { value: "<", label: "< Menor que" }, { value: "!=", label: "!= Diferente de" },
];

const operadorText: Record<string, string> = {
  ">=": "aparece pelo menos", "<=": "aparece no máximo", "==": "aparece exatamente",
  ">": "aparece mais de", "<": "aparece menos de", "!=": "não aparece exatamente",
};

const decisaoExplainWithDigit = (decisao: string, digito?: string, tradeType?: string): string => {
  // "Ambos" = a favor do sinal detectado
  if (decisao === "Ambos") {
    const cfg = tradeType ? getConfigForTradeType(tradeType) : null;
    if (cfg?.contractFamily === "digits") {
      if (tradeType?.includes("Even") || tradeType?.includes("Odd")) {
        return "compra A FAVOR do sinal detectado — se a sequência perdedora for de pares, compra ÍMPAR; se for de ímpares, compra PAR";
      }
      if (tradeType?.includes("Over") || tradeType?.includes("Under")) {
        return digito
          ? `compra A FAVOR do sinal detectado — se a análise indicar OVER, compra Over (maior que ${digito}); se indicar UNDER, compra Under (menor que ${digito})`
          : "compra A FAVOR do sinal detectado — se a análise indicar OVER, compra Over; se indicar UNDER, compra Under";
      }
      if (tradeType?.includes("Matches") || tradeType?.includes("Differs")) {
        return "compra A FAVOR do sinal detectado — se a análise indicar MATCHES, compra Matches; se indicar DIFFERS, compra Differs";
      }
      return "compra A FAVOR do sinal detectado pela análise";
    }
    if (cfg?.contractFamily === "directional") {
      return "compra A FAVOR do sinal detectado — se indicar alta, compra CALL/RISE; se indicar queda, compra PUT/FALL";
    }
    return "compra A FAVOR do sinal detectado pela análise";
  }

  switch (decisao) {
    case "Over":
      return digito ? `aposta que o próximo dígito será MAIOR que ${digito}` : "aposta que o próximo dígito será ALTO (5-9)";
    case "Under":
      return digito ? `aposta que o próximo dígito será MENOR que ${digito}` : "aposta que o próximo dígito será BAIXO (0-4)";
    case "Even": return "aposta que o próximo dígito será PAR (0, 2, 4, 6, 8)";
    case "Odd": return "aposta que o próximo dígito será ÍMPAR (1, 3, 5, 7, 9)";
    case "Matches":
      return digito ? `aposta que o último dígito será IGUAL a ${digito}` : "aposta que o dígito vai COMBINAR com o previsto";
    case "Differs":
      return digito ? `aposta que o último dígito será DIFERENTE de ${digito}` : "aposta que o dígito vai ser DIFERENTE do previsto";
    case "Rise": case "Call": return "aposta que o preço vai SUBIR";
    case "Fall": case "Put": return "aposta que o preço vai CAIR";
    case "Higher": return "aposta que o preço ficará ACIMA";
    case "Lower": return "aposta que o preço ficará ABAIXO";
    case "Touch": return "aposta que o preço vai TOCAR o alvo";
    case "No Touch": return "aposta que o preço NÃO vai tocar o alvo";
    default: return `compra "${decisao}"`;
  }
};

function generateStrategySummary(
  filterName: string,
  cfg: FilterConfigData,
  tradeType: string,
): string {
  const janela = cfg.janelaAnalise;
  const digito = cfg.digitoAlvo;
  const freq = cfg.frequencia;
  const op = cfg.operador;
  const decisao = cfg.decisaoCompra;
  const periodo = cfg.periodo;
  const limiar = cfg.limiar;
  const seqMin = cfg.sequenciaMin;
  const grupo = cfg.grupoDigitos;
  const barreira = cfg.barreira;
  const barreiraSup = cfg.barreiraSuperior;
  const barreiraInf = cfg.barreiraInferior;

  const hasAnything = janela || digito || freq || decisao || periodo || limiar || seqMin || grupo || barreira || barreiraSup;
  if (!hasAnything) {
    return `⏳ Preencha os campos acima para ver o resumo. A IA vai explicar exatamente o que ela faz com este filtro "${filterName}".`;
  }

  const isLossVirtual = filterName.toLowerCase().includes("loss virtual");
  const derivConfig = getConfigForTradeType(tradeType);

  // Special summary for Loss Virtual
  if (isLossVirtual) {
    let sentence = "🤖 A IA ";
    if (janela) {
      sentence += `analisa uma janela de ${janela} ticks`;
    } else {
      sentence += `analisa os resultados recentes`;
    }
    if (freq) {
      sentence += ` e espera ${freq} resultado(s) perdedor(es) consecutivo(s)`;
    } else if (seqMin) {
      sentence += ` e espera ${seqMin} resultado(s) perdedor(es) consecutivo(s)`;
    }
    if (decisao) {
      if (decisao === "Ambos" && derivConfig?.contractFamily === "digits") {
        if (tradeType?.includes("Even") || tradeType?.includes("Odd")) {
          sentence += `. Após completar a sequência, compra na direção oposta — se foram ${freq || seqMin || "X"} pares perdedores, compra ÍMPAR; se foram ${freq || seqMin || "X"} ímpares perdedores, compra PAR`;
        } else if (tradeType?.includes("Over") || tradeType?.includes("Under")) {
          sentence += `. Após completar a sequência, compra na direção oposta ao padrão perdedor`;
        } else {
          sentence += `. Após completar a sequência, compra na direção oposta ao padrão perdedor`;
        }
      } else {
        sentence += `, ele ${decisaoExplainWithDigit(decisao, digito || undefined, tradeType)}`;
      }
    }
    sentence += ".";
    return sentence;
  }

  // Generic summary
  let sentence = "🤖 A IA ";

  if (janela) {
    sentence += `olha os últimos ${janela} resultados`;
  } else if (periodo) {
    sentence += `analisa os últimos ${periodo} períodos`;
  } else {
    sentence += `analisa os resultados recentes`;
  }

  if (digito) {
    const digits = digito.split(",").map(d => d.trim()).filter(Boolean);
    sentence += digits.length > 1
      ? ` e monitora os dígitos ${digits.join(", ")}`
      : ` e monitora o dígito ${digits[0]}`;
  } else if (grupo) {
    sentence += ` e monitora o grupo de dígitos [${grupo}]`;
  }

  if (freq && op) {
    sentence += digito
      ? `. Quando esse dígito ${operadorText[op] || op} ${freq} vez(es)`
      : `. Quando a condição ${operadorText[op] || op} ${freq} vez(es)`;
  } else if (freq) {
    sentence += `. Quando encontra ${freq} vez(es)`;
  } else if (seqMin) {
    sentence += `. Quando detecta ${seqMin} repetições seguidas`;
  } else if (limiar && op) {
    sentence += `. Quando o valor ${operadorText[op] || op} ${limiar}`;
  } else if (limiar) {
    sentence += `. Quando o valor passa de ${limiar}`;
  }

  // Barrier context
  if (barreira) {
    sentence += `. Barreira definida em ${barreira}`;
  }
  if (barreiraSup && barreiraInf) {
    sentence += `. Corredor entre ${barreiraInf} e ${barreiraSup}`;
  }

  if (decisao) {
    sentence += `, ele ${decisaoExplainWithDigit(decisao, digito || undefined, tradeType)}`;
  }

  sentence += ".";

  return sentence;
}

function getDecisaoOptions(tradeType: string): { label: string; display: string }[] {
  const config = getConfigForTradeType(tradeType);
  if (!config) return [];
  return config.directions.map((d) => ({
    label: d.label,
    display: directionLabels[d.label] || d.label,
  }));
}

// Generate extra fields based on contract requirements from Deriv API
function getExtraContractFields(derivCfg: TradeTypeConfig | null): FilterFieldConfig[] {
  if (!derivCfg) return [];
  const extras: FilterFieldConfig[] = [];

  // Single barrier
  if (derivCfg.requiresBarrier) {
     extras.push({
       field: "barreira" as any,
       label: "Barreira",
       placeholder: "Ex: 1234.56",
       type: "number",
       tooltip: "Valor de preço que define o limite do contrato. A IA usará este valor como referência para a condição de entrada (toque, fim dentro/fora, etc.).",
     });
  }

  // Double barrier
  if (derivCfg.requiresDoubleBarrier) {
    extras.push(
      {
        field: "barreiraSuperior" as any,
        label: "Barreira Superior",
        placeholder: "Ex: 1250.00",
        type: "number",
        tooltip: "Limite superior do intervalo de preço. A IA usa este valor como teto para condições de Ends In/Out.",
      },
      {
        field: "barreiraInferior" as any,
        label: "Barreira Inferior",
        placeholder: "Ex: 1200.00",
        type: "number",
        tooltip: "Limite inferior do intervalo de preço. A IA usa este valor como piso para condições de Ends In/Out.",
      },
    );
  }

  // Duration unit (when contract supports multiple)
  if (derivCfg.supportedDurationUnits.length > 1) {
    extras.push({
      field: "unidadeDuracao" as any,
      label: "Unidade de Duração",
      placeholder: "Selecione",
      type: "select",
      tooltip: "Define a unidade de tempo da duração do contrato (ticks, segundos ou minutos). Afeta diretamente a velocidade e o risco da operação.",
      options: derivCfg.supportedDurationUnits.map(u => ({
        value: u,
        label: durationUnitLabel[u],
      })),
    });
  }

  return extras;
}

const FilterConfigModal = ({
  open, onOpenChange, filterId, filterName, filterIcon: FilterIcon, tradeType, config: initialConfig, onSave,
}: FilterConfigModalProps) => {
  const emptyFields: Record<string, string> = {
    digitoAlvo: "", janelaAnalise: "", operador: "", frequencia: "", decisaoCompra: "",
  };

  // Initialize per-mode configs from saved data or empty
  const initModeConfigs = (): Record<ConfigMode, Record<string, string>> => {
    if (initialConfig.modeConfigs) return initialConfig.modeConfigs as Record<ConfigMode, Record<string, string>>;
    // Migrate legacy: put existing flat values into the current mode
    const currentMode = (initialConfig.mode as ConfigMode) || "normal";
    const flatValues: Record<string, string> = {};
    for (const key of Object.keys(emptyFields)) {
      flatValues[key] = (initialConfig[key] as string) || "";
    }
    return {
      veloz: currentMode === "veloz" ? { ...flatValues } : { ...emptyFields },
      normal: currentMode === "normal" ? { ...flatValues } : { ...emptyFields },
      preciso: currentMode === "preciso" ? { ...flatValues } : { ...emptyFields },
    };
  };

  const [mode, setMode] = useState<ConfigMode>(initialConfig.mode || "normal");
  const [modeConfigs, setModeConfigs] = useState<Record<ConfigMode, Record<string, string>>>(initModeConfigs);
  const [bypassVeloz, setBypassVeloz] = useState<boolean>(initialConfig.bypassVeloz ?? false);

  // Current mode's config as FilterConfigData for rendering/summary
  const cfg: FilterConfigData = {
    ...modeConfigs[mode],
    mode,
    modeConfigs,
  } as any;

  const filterDef = getFilterById(filterId);
  const explanation = filterDef?.explanation || {
    bullets: ["O que observa: Analisa o comportamento do indicador.", "Quando é válido: A condição configurada é atendida.", "O que acontece: Libera a entrada quando os critérios são satisfeitos."],
  };
  const fields = filterDef?.fields || [];
  const filterCompatibility = filterDef?.hover?.compatibilidade;

  // Deriv contract config
  const derivCfg = getConfigForTradeType(tradeType);
  const compatible = filterDef ? isFilterCompatible(filterDef, tradeType) : true;

  // Extra fields injected by contract type
  const extraFields = useMemo(() => getExtraContractFields(derivCfg), [derivCfg]);

  const update = (field: string, value: string) => {
    setModeConfigs((prev) => ({
      ...prev,
      [mode]: { ...prev[mode], [field]: value },
    }));
  };

  const decisaoOptions = getDecisaoOptions(tradeType);

  // Validation: check per-filter minimum constraints across all modes
  const getValidationErrors = (): string[] => {
    const errors: string[] = [];
    
    // Schema-driven validation (Phase 2)
    if (hasFilterSchema(filterId)) {
      for (const modeKey of ["veloz", "normal", "preciso"] as ConfigMode[]) {
        const modeCfg = modeConfigs[modeKey];
        const schemaErrors = validateFilterConfig(filterId, modeCfg);
        for (const err of schemaErrors) {
          errors.push(`[${modeKey.toUpperCase()}] ${err}`);
        }
      }
    } else {
      // Legacy fallback for filters without schema
      const filterFields = filterDef?.fields || [];
      for (const modeKey of ["veloz", "normal", "preciso"] as ConfigMode[]) {
        const modeCfg = modeConfigs[modeKey];
        for (const fieldDef of filterFields) {
          if (fieldDef.min !== undefined && modeCfg[fieldDef.field]) {
            const val = Number(modeCfg[fieldDef.field]);
            if (!isNaN(val) && val < fieldDef.min) {
              errors.push(`${fieldDef.label} no modo ${modeKey.toUpperCase()} deve ser no mínimo ${fieldDef.min} (atual: ${val})`);
            }
          }
        }
      }
    }
    return errors;
  };

  const validationErrors = getValidationErrors();

  const handleSave = () => {
    if (validationErrors.length > 0) return;
    
    // Normalize: enforce min values defensively across all modes
    const normalizedModeConfigs = { ...modeConfigs };
    const filterFields = filterDef?.fields || [];
    for (const modeKey of ["veloz", "normal", "preciso"] as ConfigMode[]) {
      const modeCfg = { ...normalizedModeConfigs[modeKey] };
      for (const fieldDef of filterFields) {
        if (fieldDef.min !== undefined && modeCfg[fieldDef.field]) {
          const val = Number(modeCfg[fieldDef.field]);
          if (!isNaN(val) && val < fieldDef.min) {
            modeCfg[fieldDef.field] = String(fieldDef.min);
          }
        }
      }
      normalizedModeConfigs[modeKey] = modeCfg;
    }

    const activeValues = normalizedModeConfigs[mode];
    onSave({ ...activeValues, mode, modeConfigs: normalizedModeConfigs, bypassVeloz } as FilterConfigData);
    onOpenChange(false);
  };

  const modes: { key: ConfigMode; label: string }[] = [
    { key: "veloz", label: "VELOZ" }, { key: "normal", label: "NORMAL" }, { key: "preciso", label: "PRECISO" },
  ];

  const renderField = (fieldCfg: FilterFieldConfig) => {
    const tooltip = fieldCfg.tooltip || getSmartTooltip(fieldCfg.field, fieldCfg.label, tradeType, filterCompatibility);

    if (fieldCfg.field === "decisaoCompra") {
      return (
        <div key={fieldCfg.field} className="space-y-1.5">
          <FieldLabelWithTooltip tooltip={tooltip}>Decisão de Compra</FieldLabelWithTooltip>
          {decisaoOptions.length > 0 ? (
            <div className="flex gap-1.5 flex-wrap">
              {decisaoOptions.map((opt) => (
                <button
                  key={opt.label}
                  onClick={() => update("decisaoCompra", opt.label)}
                  className={`flex-1 min-w-0 px-2 py-1.5 text-[11px] font-semibold rounded-md border transition-all ${
                    cfg.decisaoCompra === opt.label
                      ? "bg-primary text-primary-foreground border-primary shadow-[0_0_12px_hsl(var(--primary)/0.3)]"
                      : "bg-card border-border text-muted-foreground hover:text-foreground hover:border-muted-foreground"
                  }`}
                >
                  {opt.display}
                </button>
              ))}
            </div>
          ) : (
            <div className="border border-dashed border-border rounded-lg px-4 py-2.5">
              <p className="text-xs text-muted-foreground italic">Selecione um tipo de negociação na análise.</p>
            </div>
          )}
        </div>
      );
    }

    if (fieldCfg.field === "operador" || fieldCfg.type === "select") {
      const options = fieldCfg.options || operadores;
      return (
        <div key={fieldCfg.field} className="space-y-1.5">
          <FieldLabelWithTooltip tooltip={tooltip}>{fieldCfg.label}</FieldLabelWithTooltip>
          <Select value={cfg[fieldCfg.field] || ""} onValueChange={(v) => update(fieldCfg.field, v)}>
            <SelectTrigger className="bg-card border-border text-foreground h-9 text-xs [&>span]:truncate [&>span]:block [&>span]:w-full [&>span]:text-left">
              <SelectValue placeholder={fieldCfg.placeholder} />
            </SelectTrigger>
            <SelectContent className="min-w-[220px]">
              {options.map((op) => (
                <SelectItem key={op.value} value={op.value}>{op.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      );
    }

    const fieldMin = fieldCfg.min ?? (fieldCfg.type === "number" ? 0 : undefined);
    const currentVal = cfg[fieldCfg.field] || "";
    const hasMinError = fieldCfg.min !== undefined && currentVal !== "" && Number(currentVal) < fieldCfg.min;

    return (
      <div key={fieldCfg.field} className="space-y-1.5">
        <FieldLabelWithTooltip tooltip={tooltip}>{fieldCfg.label}</FieldLabelWithTooltip>
        <Input
          type={fieldCfg.type}
          value={currentVal}
          onChange={(e) => update(fieldCfg.field, e.target.value)}
          className={`bg-card border-border text-foreground h-9 text-xs ${hasMinError ? "border-red-500 focus-visible:ring-red-500" : ""}`}
          placeholder={fieldCfg.placeholder}
          min={fieldMin}
        />
        {hasMinError && (
          <p className="text-[10px] text-red-400 mt-0.5">Mínimo: {fieldCfg.min}</p>
        )}
      </div>
    );
  };

  // Logical field ordering
  const fieldOrder: string[] = [
    "janelaAnalise", "digitoAlvo", "grupoDigitos",
    "periodo", "limiar", "desvio", "multiplicador", "nivelRSI",
    "sequenciaMin",
    "operador", "frequencia",
    "decisaoCompra",
    // Extra contract fields at the end
    "barreira", "barreiraSuperior", "barreiraInferior", "unidadeDuracao",
  ];

  // Merge filter fields + extra contract fields + auto-inject digit field for digit filters
  const allFields = useMemo(() => {
    const merged = [...fields];

    // Auto-inject "Dígitos Analisados" for digit-category filters AND advanced filters when trade type is digits
    // EXCLUDE av01/av02 — they use strategyDigitPrediction from the strategy, not digitoAlvo
    const filtersWithoutDigitoAlvo = ["av01", "av02"];
    const isDigitCategory = filterDef?.category === "Análise de Dígitos";
    const tradeIsDigits = derivCfg?.contractFamily === "digits";
    const isAdvancedDigitCompatible = filterDef?.category === "Filtros Avançados" && tradeIsDigits &&
      (filterDef?.hover?.compatibilidade === "universal" || filterDef?.hover?.compatibilidade === "digits");
    const alreadyHasDigitField = merged.some(f => f.field === "digitoAlvo" || f.field === "grupoDigitos");
    const shouldExcludeDigitoAlvo = filtersWithoutDigitoAlvo.includes(filterId);
    if ((isDigitCategory || isAdvancedDigitCompatible) && !alreadyHasDigitField && !shouldExcludeDigitoAlvo) {
      merged.push({
        field: "digitoAlvo" as any,
        label: "Dígitos Analisados",
        placeholder: "Ex: 0, 3, 7",
        type: "text",
        tooltip: "Define quais dígitos (0-9) a IA deve monitorar. Separe por vírgula. Quanto menos dígitos, mais precisa mas menos frequente a análise.",
      });
    }

    // Add extra fields that don't already exist
    for (const ef of extraFields) {
      if (!merged.some(f => f.field === ef.field)) {
        merged.push(ef);
      }
    }
    return merged.sort((a, b) => {
      const ai = fieldOrder.indexOf(a.field);
      const bi = fieldOrder.indexOf(b.field);
      return (ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi);
    });
  }, [fields, extraFields, filterDef]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="bg-[hsl(var(--background))] border-border max-w-4xl max-h-[85vh] p-0 flex flex-col gap-0 [&>button]:hidden mx-6 sm:mx-10 overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-border">
          <div className="flex items-center gap-3">
            <button onClick={() => onOpenChange(false)} className="text-muted-foreground hover:text-foreground transition-colors">
              <ArrowLeft className="h-4 w-4" />
            </button>
            <h2 className="text-sm font-semibold text-foreground">Configurar Filtros</h2>
            {derivCfg && (
              <Badge variant="outline" className="text-[9px] border-primary/40 text-primary px-2 py-0.5">
                {contractFamilyLabel[derivCfg.contractFamily]}
              </Badge>
            )}
          </div>
          <button onClick={() => onOpenChange(false)} className="text-muted-foreground hover:text-foreground transition-colors">
            <X className="h-4 w-4" />
          </button>
        </div>

        <TooltipProvider delayDuration={200}>
          <div className="flex-1 min-h-0 overflow-y-auto">
            <div className="px-8 py-6 space-y-5">
              {/* Compatibility warning */}
              {!compatible && (
                <div className="flex items-start gap-2 bg-yellow-500/10 border border-yellow-500/30 rounded-lg px-4 py-3">
                  <AlertTriangle className="h-4 w-4 text-yellow-500 mt-0.5 shrink-0" />
                  <div>
                    <p className="text-xs font-semibold text-yellow-500">⚠️ Possível incompatibilidade</p>
                    <p className="text-[11px] text-muted-foreground mt-0.5">
                      Este filtro ({filterCompatibility}) pode não ser ideal para o tipo de negociação selecionado ({tradeType}).
                      Verifique a compatibilidade antes de ativar.
                    </p>
                  </div>
                </div>
              )}

              {/* Mode tabs */}
              <div className="flex items-center rounded-lg border border-border overflow-hidden">
                {modes.map((m) => (
                  <button
                    key={m.key}
                    onClick={() => { setMode(m.key); update("mode", m.key); }}
                    className={`flex-1 py-2.5 text-xs font-semibold tracking-wider transition-colors ${
                      mode === m.key
                        ? "bg-primary text-primary-foreground"
                        : "bg-background text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>

              {/* Mode info box */}
              <div className="flex items-start gap-2 bg-primary/10 border border-primary/20 rounded-lg px-4 py-3">
                <Info className="h-4 w-4 text-primary mt-0.5 shrink-0" />
                <p className="text-xs text-foreground">
                  Configurando modo: <span className="font-semibold">{modes.find((m) => m.key === mode)?.label}</span>. A IA usará estes valores quando estiver operando neste modo.
                </p>
              </div>


              {/* Filter name */}
              <div className="flex items-center gap-2">
                <FilterIcon className="h-4 w-4 text-primary" />
                <h4 className="text-sm font-semibold text-foreground">{filterName}</h4>
              </div>

              {/* Blue explanation box */}
              <div className="bg-sky-500/10 border border-sky-500/20 rounded-lg p-4 space-y-1.5">
                <div className="flex items-center gap-2 mb-2">
                  <Info className="h-4 w-4 text-sky-400" />
                  <span className="text-xs font-semibold text-sky-400">{filterName}</span>
                </div>
                {explanation.bullets.map((bullet, i) => (
                  <p key={i} className="text-xs text-muted-foreground pl-1">• {bullet}</p>
                ))}
              </div>

              {/* Speed impact box */}
              {filterDef?.speedImpact && (
                <div className="bg-amber-500/10 border border-amber-500/20 rounded-lg p-4 space-y-1.5">
                  <div className="flex items-center gap-2 mb-2">
                    <Zap className="h-4 w-4 text-amber-400" />
                    <span className="text-xs font-semibold text-amber-400">Impacto na velocidade da estratégia</span>
                  </div>
                  <p className="text-xs text-muted-foreground pl-1">
                    ⚡ <strong>Veloz:</strong>{" "}
                    {bypassVeloz
                      ? "Bypass ativo — filtro ignorado, entrada liberada imediatamente sem análise."
                      : filterDef.speedImpact.veloz}
                  </p>
                  <p className="text-xs text-muted-foreground pl-1">⏱️ <strong>Normal:</strong> {filterDef.speedImpact.normal}</p>
                  <p className="text-xs text-muted-foreground pl-1">🎯 <strong>Preciso:</strong> {filterDef.speedImpact.preciso}</p>
                </div>
              )}

              {/* Dynamic configuration grid — filter fields + contract extra fields + bypass toggle */}
              {allFields.length > 0 && (
                <>
                  <div className="grid gap-3 grid-cols-1 sm:grid-cols-3">
                    {allFields.map(renderField)}

                    {/* VELOZ bypass as inline grid cell — only on VELOZ tab */}
                    {mode === "veloz" && (
                      <div className="flex items-center gap-2.5 bg-amber-500/10 border border-amber-500/30 rounded-md px-3 py-2.5 sm:col-span-1">
                        <ShieldOff className="h-3.5 w-3.5 text-amber-400 shrink-0" />
                        <div className="flex-1 min-w-0">
                          <p className="text-[11px] font-semibold text-foreground leading-tight">Ignorar análise no modo VELOZ</p>
                          <p className="text-[10px] text-muted-foreground mt-0.5 leading-tight">PASS imediato sem validação</p>
                        </div>
                        <Switch
                          checked={bypassVeloz}
                          onCheckedChange={setBypassVeloz}
                          className="shrink-0"
                        />
                      </div>
                    )}
                  </div>

                  {/* Extra fields section label */}
                  {extraFields.length > 0 && (
                    <div className="flex items-start gap-2 bg-muted/30 border border-border rounded-lg px-4 py-2.5">
                      <Info className="h-3.5 w-3.5 text-muted-foreground mt-0.5 shrink-0" />
                      <p className="text-[11px] text-muted-foreground">
                        Campos extras ({extraFields.map(f => f.label).join(", ")}) adicionados automaticamente pelo contrato <span className="font-semibold text-foreground">{tradeType}</span> da Deriv.
                      </p>
                    </div>
                  )}
                </>
              )}

              {/* Bypass active indicator on other tabs */}
              {mode !== "veloz" && bypassVeloz && (
                <div className="flex items-start gap-2 bg-amber-500/5 border border-amber-500/20 rounded-lg px-4 py-2.5">
                  <ShieldOff className="h-3.5 w-3.5 text-amber-400 mt-0.5 shrink-0" />
                  <p className="text-[11px] text-muted-foreground">
                    <span className="font-semibold text-amber-400">Bypass VELOZ ativo</span> — no modo VELOZ, este filtro será ignorado e retornará PASS imediato.
                  </p>
                </div>
              )}

              <div className="bg-primary/5 border border-primary/20 rounded-lg p-4 space-y-1.5">
                <div className="flex items-center gap-2 mb-1">
                  <Sparkles className="h-3.5 w-3.5 text-primary" />
                  <span className="text-[10px] font-semibold text-primary tracking-wider uppercase">Resumo da Estratégia</span>
                </div>
                <p className="text-xs text-foreground leading-relaxed">
                  {generateStrategySummary(filterName, cfg, tradeType)}
                </p>
              </div>

              {validationErrors.length > 0 && (
                <div className="bg-destructive/10 border border-destructive/30 rounded-md p-2.5 space-y-1">
                  {validationErrors.map((err, i) => (
                    <p key={i} className="text-[11px] text-destructive flex items-center gap-1.5">
                      <AlertTriangle className="h-3 w-3 shrink-0" />
                      {err}
                    </p>
                  ))}
                </div>
              )}

              <Button
                onClick={handleSave}
                disabled={validationErrors.length > 0}
                className="w-full bg-primary text-primary-foreground hover:bg-primary/90 h-11 text-sm font-semibold disabled:opacity-50"
              >
                <CheckCircle2 className="h-4 w-4 mr-2" />
                Salvar Configuração
              </Button>
            </div>
          </div>
        </TooltipProvider>
      </DialogContent>
    </Dialog>
  );
};

export default FilterConfigModal;
