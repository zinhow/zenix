import { useState, useEffect, useCallback } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useAuth } from "@/hooks/useAuth";
import { useDerivAccountsShared } from "@/hooks/useDerivAccountsContext";
import { useDerivPayout } from "@/hooks/useDerivPayout";
import { formToStrategy, saveStrategy, updateStrategy, fetchStrategies, deleteStrategy } from "@/lib/strategyService";
import { sendStartCommand } from "@/lib/sessionCommandService";
import { useWorkerStatus } from "@/hooks/useWorkerStatus";
import { getWorkerStartBlockMessage } from "@/lib/workerStartDiagnostics";
import { toast } from "sonner";
import DerivConnectModal from "@/components/DerivConnectModal";
import {
  Smile,
  Zap,
  Target,
  TrendingUp,
  Shield,
  Brain,
  Star,
  Flame,
  Gem,
  Crown,
  Rocket,
  Heart,
  Eye,
  Lock,
  Cpu,
  Activity,
  BarChart3,
  Crosshair,
  Gauge,
  Lightbulb,
  Radar,
  Sparkles,
  Swords,
  Trophy,
  Waypoints,
  Workflow,
  Info,
  Download,
  Upload,
  Trash2,
  FileText,
  Play,
  Pause,
  Archive,
  ChevronDown,
  Save,
  Pencil,
  X as XIcon,
} from "lucide-react";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import { ScrollArea, ScrollBar } from "@/components/ui/scroll-area";
import { Tooltip, TooltipTrigger, TooltipContent, TooltipProvider } from "@/components/ui/tooltip";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import MarketSelector from "@/components/MarketSelector";
import TradeTypeSelector from "@/components/TradeTypeSelector";
import { getConfigForTradeType } from "@/lib/derivConfig";
import FilterLibrary from "@/components/FilterLibrary";
import { filterRegistry, calculateMinRequiredTicks } from "@/lib/filterRegistry";

const icons = [
  Smile,
  Zap,
  Target,
  TrendingUp,
  Shield,
  Brain,
  Star,
  Flame,
  Gem,
  Crown,
  Rocket,
  Heart,
  Eye,
  Lock,
  Cpu,
  Activity,
  BarChart3,
  Crosshair,
  Gauge,
  Lightbulb,
  Radar,
  Sparkles,
  Swords,
  Trophy,
  Waypoints,
  Workflow,
];

const digits = ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9"];

const SectionTitle = ({ children }: { children: React.ReactNode }) => (
  <div className="bg-primary/20 -mx-4 -mt-4 px-4 py-2.5 rounded-t-lg mb-4">
    <h2 className="text-sm font-medium text-foreground">{children}</h2>
  </div>
);

const SectionCard = ({ children, className = "" }: { children: React.ReactNode; className?: string }) => (
  <Card className={`bg-card border-border p-4 ${className}`}>{children}</Card>
);

const FieldLabel = ({ children, tooltip }: { children: React.ReactNode; tooltip?: string }) => {
  if (!tooltip) {
    return <Label className="text-xs text-muted-foreground">{children}</Label>;
  }
  return (
    <div className="flex items-center gap-1.5">
      <Label className="text-xs text-muted-foreground">{children}</Label>
      <Tooltip delayDuration={200}>
        <TooltipTrigger asChild>
          <Info className="h-3 w-3 text-muted-foreground/60 hover:text-primary cursor-help transition-colors shrink-0" />
        </TooltipTrigger>
        <TooltipContent side="top" className="max-w-[260px] bg-card border-border text-foreground shadow-lg">
          <p className="text-[11px] leading-relaxed">{tooltip}</p>
        </TooltipContent>
      </Tooltip>
    </div>
  );
};

const directionPt: Record<string, string> = {
  Over: "Acima",
  Under: "Abaixo",
  Ambos: "Ambos",
  Rise: "Sobe",
  Fall: "Desce",
  Call: "Compra",
  Put: "Venda",
  Higher: "Acima",
  Lower: "Abaixo",
  Touch: "Toca",
  "No Touch": "Não Toca",
  "Ends In": "Dentro",
  "Ends Out": "Fora",
  Up: "Sobe",
  Down: "Desce",
  "Reset Call": "Reinício Compra",
  "Reset Put": "Reinício Venda",
  "High Tick": "Tick Alto",
  "Low Tick": "Tick Baixo",
  Even: "Par",
  Odd: "Ímpar",
  Matches: "Combina",
  Differs: "Difere",
  Accumulator: "Acumulador",
};

const DynamicDirectionButtons = ({
  value,
  onChange,
  options,
}: {
  value: string;
  onChange: (v: string) => void;
  options: { label: string }[];
}) => (
  <div className="flex gap-1.5 flex-wrap">
    {options.map((opt) => (
      <Button
        key={opt.label}
        variant={value === opt.label ? "default" : "outline"}
        onClick={() => onChange(opt.label)}
        className={`flex-col h-auto py-1.5 px-3 ${value === opt.label ? "bg-primary text-primary-foreground" : "border-border text-muted-foreground"}`}
        size="sm"
      >
        <span className="text-xs leading-tight">{opt.label}</span>
        {directionPt[opt.label] && directionPt[opt.label] !== opt.label && (
          <span className="text-[9px] leading-tight opacity-60">{directionPt[opt.label]}</span>
        )}
      </Button>
    ))}
  </div>
);

const Index = () => {
  const { user, profile, refreshProfile } = useAuth();
  const { reload: reloadAccounts, accounts } = useDerivAccountsShared();
  const activeAccount = accounts.find((a) => a.is_active);
  const { status: workerStatus } = useWorkerStatus();
  const derivToken = activeAccount?.token || null;
  const derivCurrency = activeAccount?.currency || "USD";
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [showDerivConnect, setShowDerivConnect] = useState(false);
  const [selectedIcon, setSelectedIcon] = useState(0);
  const [nome, setNome] = useState("");
  const [descricao, setDescricao] = useState("");
  const [precMin, setPrecMin] = useState("");
  const [precMax, setPrecMax] = useState("");
  const [retMin, setRetMin] = useState("");
  const [retMax, setRetMax] = useState("");
  const [direcao, setDirecao] = useState("");
  const [direcaoRec, setDirecaoRec] = useState("");
  const [recuperacaoAtiva, setRecuperacaoAtiva] = useState(false);
  const [copiarParams, setCopiarParams] = useState(false);
  
  const [pausaTecnica, setPausaTecnica] = useState(false);
  const [stopBlindado, setStopBlindado] = useState(false);
  const [stopLossBlindado, setStopLossBlindado] = useState(false);
  const [perfisRecuperacao, setPerfisRecuperacao] = useState<Record<string, any>>({
    fixo: {},
    conservador: { martingale_parcelas: 3 },
    moderado: {
      percentual_lucro_recuperacao: 15,
      ativar_recuperacao_parcelada: false,
      parcelamento_apos_perda_numero: 4,
      quantidade_parcelas_recuperacao: 2,
      quantidade_max_parcelas: 0,
    },
    agressivo: {
      percentual_lucro_recuperacao: 30,
      ativar_recuperacao_parcelada: false,
      parcelamento_apos_perda_numero: 3,
      quantidade_parcelas_recuperacao: 4,
      quantidade_max_parcelas: 0,
    },
  });
  const [perfilTabAtivo, setPerfilTabAtivo] = useState("fixo");
  const [protecaoLucro, setProtecaoLucro] = useState([50]);
  const [stopAtivarPct, setStopAtivarPct] = useState("");
  const [stopProtegerPct, setStopProtegerPct] = useState("");
  const [delayLoss, setDelayLoss] = useState(false);
  const [pausaLosses, setPausaLosses] = useState("");
  const [pausaDuracao, setPausaDuracao] = useState("");
  const [delaySegundos, setDelaySegundos] = useState("");
  const [mercadoEntrada, setMercadoEntrada] = useState("");
  const [saveDialogOpen, setSaveDialogOpen] = useState(false);
  const [saveStatus, setSaveStatus] = useState<"ativa" | "rascunho" | "desativada">("ativa");
  const [savedStrategies, setSavedStrategies] = useState<
    Array<{ id: string; nome: string; descricao: string; status: "ativa" | "rascunho" | "desativada" }>
  >([]);
  const [estrategiasOpen, setEstrategiasOpen] = useState(false);
  const [mercadoRecuperacao, setMercadoRecuperacao] = useState("");
  const [marketModalEntrada, setMarketModalEntrada] = useState(false);
  const [marketModalRecuperacao, setMarketModalRecuperacao] = useState(false);
  const [tipoEntrada, setTipoEntrada] = useState("");
  const [tipoRecuperacao, setTipoRecuperacao] = useState("");
  const [tradeTypeModalEntrada, setTradeTypeModalEntrada] = useState(false);
  const [perfilRisco, setPerfilRisco] = useState("");
  const [tradeTypeModalRecuperacao, setTradeTypeModalRecuperacao] = useState(false);
  const [filterModalEntrada, setFilterModalEntrada] = useState(false);
  const [filterModalRecuperacao, setFilterModalRecuperacao] = useState(false);
  const [filtrosEntrada, setFiltrosEntrada] = useState<string[]>([]);
  const [filtrosRecuperacao, setFiltrosRecuperacao] = useState<string[]>([]);
  const [filtrosEntradaPct, setFiltrosEntradaPct] = useState("100");
  const [filtrosRecuperacaoPct, setFiltrosRecuperacaoPct] = useState("100");
  const [filtrosEntradaConfig, setFiltrosEntradaConfig] = useState<Record<string, any>>({});
  const [filtrosRecuperacaoConfig, setFiltrosRecuperacaoConfig] = useState<Record<string, any>>({});
  const [editFilterEntrada, setEditFilterEntrada] = useState<string | null>(null);
  const [editFilterRecuperacao, setEditFilterRecuperacao] = useState<string | null>(null);
  const [currentStrategyId, setCurrentStrategyId] = useState<string | null>(null);
  const [savingStrategy, setSavingStrategy] = useState(false);
  const [startingAI, setStartingAI] = useState(false);
  const [digitPredictionEntrada, setDigitPredictionEntrada] = useState("");
  const [digitPredictionRecuperacao, setDigitPredictionRecuperacao] = useState("");
  const [durationEntrada, setDurationEntrada] = useState("");
  const [durationUnitEntrada, setDurationUnitEntrada] = useState("ticks");
  const [sorosLevel, setSorosLevel] = useState("");
  const [delayWin, setDelayWin] = useState("");
  const [durationRecuperacao, setDurationRecuperacao] = useState("");
  const [durationUnitRecuperacao, setDurationUnitRecuperacao] = useState("");
  const [valorEntrada, setValorEntrada] = useState("");
  const [alvoLucro, setAlvoLucro] = useState("");
  const [modoNegociacao, setModoNegociacao] = useState("");
  const [limitePerda, setLimitePerda] = useState("");

  // Auto-fetch payout from Deriv API for main analysis
  const payoutEntrada = useDerivPayout(
    derivToken,
    mercadoEntrada,
    tipoEntrada,
    direcao,
    durationEntrada,
    durationUnitEntrada,
    valorEntrada,
    derivCurrency,
    digitPredictionEntrada,
  );

  // Auto-fetch payout from Deriv API for recovery analysis
  const payoutRecuperacao = useDerivPayout(
    derivToken,
    recuperacaoAtiva && !copiarParams ? mercadoRecuperacao : mercadoEntrada,
    recuperacaoAtiva && !copiarParams ? tipoRecuperacao : tipoEntrada,
    recuperacaoAtiva && !copiarParams ? direcaoRec : direcao,
    recuperacaoAtiva ? durationRecuperacao || durationEntrada : durationEntrada,
    recuperacaoAtiva ? durationUnitRecuperacao || durationUnitEntrada : durationUnitEntrada,
    valorEntrada,
    derivCurrency,
    recuperacaoAtiva && !copiarParams ? digitPredictionRecuperacao : digitPredictionEntrada,
  );

  // Auto-fill retMin from entry payout, retMax from recovery payout
  useEffect(() => {
    if (payoutEntrada.payoutPct !== null) {
      setRetMin(payoutEntrada.payoutPct.toFixed(2));
    }
  }, [payoutEntrada.payoutPct]);

  useEffect(() => {
    if (payoutRecuperacao.payoutPct !== null) {
      setRetMax(payoutRecuperacao.payoutPct.toFixed(2));
    } else if (payoutEntrada.payoutPct !== null) {
      // Fallback: if no recovery payout, use entry payout
      setRetMax(payoutEntrada.payoutPct.toFixed(2));
    }
  }, [payoutRecuperacao.payoutPct, payoutEntrada.payoutPct]);

  // Sync recovery fields when copiarParams is active and entry fields change
  useEffect(() => {
    if (!copiarParams) return;
    setMercadoRecuperacao(mercadoEntrada);
    setTipoRecuperacao(tipoEntrada);
    setDirecaoRec(direcao);
    setDigitPredictionRecuperacao(digitPredictionEntrada);
    setDurationRecuperacao(durationEntrada);
    setDurationUnitRecuperacao(durationUnitEntrada);
    setFiltrosRecuperacao([...filtrosEntrada]);
    setFiltrosRecuperacaoPct(filtrosEntradaPct);
    setFiltrosRecuperacaoConfig({ ...filtrosEntradaConfig });
  }, [copiarParams, mercadoEntrada, tipoEntrada, direcao, digitPredictionEntrada, durationEntrada, durationUnitEntrada, filtrosEntrada, filtrosEntradaPct, filtrosEntradaConfig]);

  // Load strategies from database
  useEffect(() => {
    if (!user) return;
    fetchStrategies(user.id).then((data) => {
      setSavedStrategies(
        data.map((s: any) => ({ id: s.id, nome: s.nome, descricao: s.descricao || "", status: s.status }))
      );

      // Auto-load strategy from URL param (?strategy=<id>)
      const strategyParam = searchParams.get("strategy");
      if (strategyParam) {
        const match = data.find((s: any) => s.id === strategyParam);
        if (match) {
          loadStrategy({ id: match.id });
          toast.success(`Estratégia "${match.nome}" carregada para reconfiguração`);
        }
        // Clean URL param
        setSearchParams({}, { replace: true });
      }
    }).catch((err) => {
      console.error("Error loading strategies:", err);
    });
  }, [user]);

  const loadStrategy = (strategy: any) => {
    // Find full strategy from DB
    if (!user) return;
    fetchStrategies(user.id).then((all) => {
      const s = all.find((x: any) => x.id === strategy.id);
      if (!s) return;
      setCurrentStrategyId(s.id);
      setNome(s.nome || "");
      setDescricao(s.descricao || "");
      setSelectedIcon(s.icon_index || 0);
      setPrecMin(s.precisao_min?.toString() || "");
      setPrecMax(s.precisao_max?.toString() || "");
      setRetMin(s.retorno_min?.toString() || "");
      setRetMax(s.retorno_max?.toString() || "");
      setMercadoEntrada(s.mercado_entrada || "");
      setTipoEntrada(s.tipo_entrada || "");
      setDirecao(s.direcao_entrada || "");
      setDurationEntrada(s.duration_entrada?.toString() || "");
      setDurationUnitEntrada(s.duration_unit_entrada || "ticks");
      setSorosLevel(s.soros_level?.toString() || "0");
      setDelayWin(s.delay_win?.toString() || "0");
      setFiltrosEntrada(s.filtros_entrada || []);
      setFiltrosEntradaPct((s as any).filtros_entrada_pct?.toString() || "100");
      setFiltrosEntradaConfig((s as any).filtros_entrada_config || {});
      setRecuperacaoAtiva(s.recuperacao_ativa || false);
      setCopiarParams(s.copiar_params || false);
      setMercadoRecuperacao(s.mercado_recuperacao || "");
      setTipoRecuperacao(s.tipo_recuperacao || "");
      setDirecaoRec(s.direcao_recuperacao || "");
      setDurationRecuperacao(s.duration_recuperacao?.toString() || "");
      setDurationUnitRecuperacao(s.duration_unit_recuperacao || "");
      setFiltrosRecuperacao(s.filtros_recuperacao || []);
      setFiltrosRecuperacaoPct((s as any).filtros_recuperacao_pct?.toString() || "100");
      setFiltrosRecuperacaoConfig((s as any).filtros_recuperacao_config || {});
      
      const defaultPerfis = {
        fixo: {},
        conservador: { martingale_parcelas: 3 },
        moderado: { percentual_lucro_recuperacao: 15, ativar_recuperacao_parcelada: false, parcelamento_apos_perda_numero: 4, quantidade_parcelas_recuperacao: 2, quantidade_max_parcelas: 0 },
        agressivo: { percentual_lucro_recuperacao: 30, ativar_recuperacao_parcelada: false, parcelamento_apos_perda_numero: 3, quantidade_parcelas_recuperacao: 4, quantidade_max_parcelas: 0 },
      };
      setPerfisRecuperacao((s as any).perfis_recuperacao && Object.keys((s as any).perfis_recuperacao).length > 0 ? (s as any).perfis_recuperacao : defaultPerfis);
      setPausaTecnica(s.pausa_tecnica || false);
      setPausaLosses(s.pausa_losses?.toString() || "");
      setPausaDuracao(s.pausa_duracao?.toString() || "");
      setDelayLoss(s.delay_loss || false);
      setDelaySegundos(s.delay_segundos?.toString() || "");
      setStopBlindado(s.stop_blindado || false);
      setStopAtivarPct(s.stop_ativar_pct?.toString() || "");
      setStopProtegerPct(s.stop_proteger_pct?.toString() || "");
      setValorEntrada(s.valor_entrada?.toString() || "");
      setAlvoLucro(s.alvo_lucro?.toString() || "");
      setModoNegociacao(s.modo_negociacao || "");
      setPerfilRisco(s.perfil_risco || "");
      setLimitePerda(s.limite_perda?.toString() || "");
      setStopLossBlindado(s.stop_loss_blindado || false);
      setDigitPredictionEntrada(s.digit_prediction_entrada || "");
      setDigitPredictionRecuperacao(s.digit_prediction_recuperacao || "");
      setEstrategiasOpen(false);
      toast.success(`Estratégia "${s.nome}" carregada`);
    });
  };

  const buildFormData = (statusOverride?: string) => {
    return formToStrategy({
      nome, descricao, selectedIcon, saveStatus: statusOverride || saveStatus,
      precMin, precMax, retMin, retMax,
      mercadoEntrada, tipoEntrada, direcao,
      digitPredictionEntrada, digitPredictionRecuperacao,
      durationEntrada, durationUnitEntrada, sorosLevel, delayWin,
      filtrosEntrada, recuperacaoAtiva, copiarParams,
      mercadoRecuperacao, tipoRecuperacao, direcaoRec,
      durationRecuperacao, durationUnitRecuperacao, filtrosRecuperacao,
      pausaTecnica, pausaLosses, pausaDuracao,
      delayLoss, delaySegundos,
      stopBlindado, stopAtivarPct, stopProtegerPct,
      valorEntrada, alvoLucro, modoNegociacao,
      perfilRisco, limitePerda, stopLossBlindado,
      filtrosEntradaPct, filtrosRecuperacaoPct,
      perfisRecuperacao,
      filtrosEntradaConfig, filtrosRecuperacaoConfig,
    });
  };

  const saveOrUpdate = async (formData: any): Promise<any> => {
    if (currentStrategyId) {
      return updateStrategy(currentStrategyId, formData);
    } else {
      return saveStrategy(user!.id, formData);
    }
  };

  const handleSaveStrategy = async () => {
    if (!user) return;
    setSavingStrategy(true);
    try {
      const formData = buildFormData();
      const result = await saveOrUpdate(formData);
      setCurrentStrategyId(result.id);
      setSavedStrategies((prev) => {
        const exists = prev.findIndex((s) => s.id === result.id);
        const entry = { id: result.id, nome: result.nome, descricao: result.descricao || "", status: result.status as any };
        if (exists >= 0) {
          const copy = [...prev];
          copy[exists] = entry;
          return copy;
        }
        return [...prev, entry];
      });
      setSaveDialogOpen(false);
      toast.success("Estratégia salva com sucesso!");
    } catch (err: any) {
      toast.error(err.message || "Erro ao salvar estratégia");
    } finally {
      setSavingStrategy(false);
    }
  };

  const handleStartAI = async () => {
    if (!user || startingAI) return;

    const workerBlockMessage = getWorkerStartBlockMessage(workerStatus);
    if (workerBlockMessage) {
      toast.error(workerBlockMessage);
      return;
    }

    // Validate required fields
    const missing: string[] = [];
    if (!mercadoEntrada) missing.push("Mercado de entrada");
    if (!tipoEntrada) missing.push("Tipo de negociação");
    if (!direcao) missing.push("Direção de entrada");
    if (!valorEntrada) missing.push("Valor de entrada");
    if (!durationEntrada) missing.push("Duração da operação");
    if (!durationUnitEntrada) missing.push("Unidade de duração");
    if (!alvoLucro) missing.push("Alvo de lucro");
    if (!limitePerda) missing.push("Limite de perda");

    if (missing.length > 0) {
      toast.error(`Preencha os campos obrigatórios: ${missing.join(", ")}`);
      return;
    }

    setStartingAI(true);
    try {
      // Save/update strategy with status "ativa"
      const formData = buildFormData("ativa");
      const result = await saveOrUpdate(formData);
      setCurrentStrategyId(result.id);

      // Update local list
      setSavedStrategies((prev) => {
        const exists = prev.findIndex((s) => s.id === result.id);
        const entry = { id: result.id, nome: result.nome, descricao: result.descricao || "", status: "ativa" as const };
        if (exists >= 0) {
          const copy = [...prev];
          copy[exists] = entry;
          return copy;
        }
        return [...prev, entry];
      });

      // Send start command
      const res = await sendStartCommand(result.id);
      if (!res.success) {
        // If there's already an active session, redirect to monitor
        if (res.existing_session) {
          toast.info("Sessão já ativa. Abrindo o monitor...");
          navigate("/monitor");
          return;
        }
        if (res.error?.includes("conta Deriv")) {
          toast.error("Conecte sua conta Deriv antes de iniciar a IA.");
          setShowDerivConnect(true);
        } else {
          toast.error(res.error || "Erro ao iniciar a IA");
        }
        return;
      }

      // Clear ended session cache so monitor doesn't show old session
      try {
        sessionStorage.removeItem("zenix_last_ended_session_id");
      } catch { /* ignore */ }

      toast.success("IA iniciada com sucesso!");
      navigate("/monitor");
    } catch (err: any) {
      toast.error(err.message || "Erro ao iniciar a IA");
    } finally {
      setStartingAI(false);
    }
  };

  const toggleFiltroEntrada = (id: string) => {
    setFiltrosEntrada((prev) => (prev.includes(id) ? prev.filter((f) => f !== id) : [...prev, id]));
  };
  const toggleFiltroRecuperacao = (id: string) => {
    setFiltrosRecuperacao((prev) => (prev.includes(id) ? prev.filter((f) => f !== id) : [...prev, id]));
  };

  return (
    <>
      <TooltipProvider delayDuration={200}>
        <div className="min-h-full bg-background">
          {/* Fixed top bar */}
          <div className="sticky top-0 z-30 bg-background/95 backdrop-blur-sm border-b border-border px-4 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <h1 className="text-lg font-semibold text-foreground">
                Criador de Estratégias{" "}
                <Badge variant="outline" className="ml-2 text-primary border-primary text-xs">
                  BETA
                </Badge>
              </h1>
              <p className="text-xs text-muted-foreground mt-0.5">Apollo v1.14</p>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              {/* Minhas Estratégias - Collapsible */}
              <Popover open={estrategiasOpen} onOpenChange={setEstrategiasOpen}>
                <PopoverTrigger asChild>
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-8 px-3 border-border text-foreground hover:bg-muted/50 gap-1.5"
                  >
                    <FileText className="h-3.5 w-3.5 text-primary" />
                    <span className="text-[11px] font-semibold">Minhas Estratégias</span>
                    <ChevronDown className="h-3 w-3 text-muted-foreground" />
                  </Button>
                </PopoverTrigger>
                <PopoverContent align="start" className="w-72 p-3 space-y-3 bg-card border-border shadow-lg">
                  {/* Ativas */}
                  <div>
                    <div className="flex items-center gap-1.5 mb-1.5">
                      <Play className="h-3 w-3 text-green-400" />
                      <span className="text-[11px] font-semibold text-foreground">Ativas</span>
                      <Badge variant="secondary" className="text-[9px] px-1.5 py-0 h-4 ml-auto">
                        {savedStrategies.filter((s) => s.status === "ativa").length}
                      </Badge>
                    </div>
                    {savedStrategies.filter((s) => s.status === "ativa").length > 0 ? (
                      <div className="space-y-1">
                        {savedStrategies
                          .filter((s) => s.status === "ativa")
                          .map((s, i) => (
                            <div
                              key={s.id}
                              className="rounded-md border border-border px-3 py-2 bg-muted/30 hover:bg-muted/50 cursor-pointer transition-colors"
                              onClick={() => loadStrategy(s)}
                            >
                              <p className="text-[11px] font-medium text-foreground">{s.nome}</p>
                              {s.descricao && (
                                <p className="text-[10px] text-muted-foreground truncate">{s.descricao}</p>
                              )}
                            </div>
                          ))}
                      </div>
                    ) : (
                      <div className="rounded-md border border-dashed border-border px-3 py-2">
                        <p className="text-[10px] text-muted-foreground italic text-center">Nenhuma estratégia ativa</p>
                      </div>
                    )}
                  </div>
                  {/* Rascunhos */}
                  <div>
                    <div className="flex items-center gap-1.5 mb-1.5">
                      <Archive className="h-3 w-3 text-yellow-400" />
                      <span className="text-[11px] font-semibold text-foreground">Rascunhos</span>
                      <Badge variant="secondary" className="text-[9px] px-1.5 py-0 h-4 ml-auto">
                        {savedStrategies.filter((s) => s.status === "rascunho").length}
                      </Badge>
                    </div>
                    {savedStrategies.filter((s) => s.status === "rascunho").length > 0 ? (
                      <div className="space-y-1">
                        {savedStrategies
                          .filter((s) => s.status === "rascunho")
                          .map((s, i) => (
                            <div
                              key={s.id}
                              className="rounded-md border border-border px-3 py-2 bg-muted/30 hover:bg-muted/50 cursor-pointer transition-colors"
                              onClick={() => loadStrategy(s)}
                            >
                              <p className="text-[11px] font-medium text-foreground">{s.nome}</p>
                              {s.descricao && (
                                <p className="text-[10px] text-muted-foreground truncate">{s.descricao}</p>
                              )}
                            </div>
                          ))}
                      </div>
                    ) : (
                      <div className="rounded-md border border-dashed border-border px-3 py-2">
                        <p className="text-[10px] text-muted-foreground italic text-center">Nenhum rascunho salvo</p>
                      </div>
                    )}
                  </div>
                  {/* Desativadas */}
                  <div>
                    <div className="flex items-center gap-1.5 mb-1.5">
                      <Pause className="h-3 w-3 text-red-400" />
                      <span className="text-[11px] font-semibold text-foreground">Desativadas</span>
                      <Badge variant="secondary" className="text-[9px] px-1.5 py-0 h-4 ml-auto">
                        {savedStrategies.filter((s) => s.status === "desativada").length}
                      </Badge>
                    </div>
                    {savedStrategies.filter((s) => s.status === "desativada").length > 0 ? (
                      <div className="space-y-1">
                        {savedStrategies
                          .filter((s) => s.status === "desativada")
                          .map((s, i) => (
                            <div
                              key={s.id}
                              className="rounded-md border border-border px-3 py-2 bg-muted/30 hover:bg-muted/50 cursor-pointer transition-colors"
                              onClick={() => loadStrategy(s)}
                            >
                              <p className="text-[11px] font-medium text-foreground">{s.nome}</p>
                              {s.descricao && (
                                <p className="text-[10px] text-muted-foreground truncate">{s.descricao}</p>
                              )}
                            </div>
                          ))}
                      </div>
                    ) : (
                      <div className="rounded-md border border-dashed border-border px-3 py-2">
                        <p className="text-[10px] text-muted-foreground italic text-center">
                          Nenhuma estratégia desativada
                        </p>
                      </div>
                    )}
                  </div>
                </PopoverContent>
              </Popover>

              {/* Separator */}
              <div className="h-6 w-px bg-border hidden sm:block" />

              {/* Action buttons */}
              <div className="flex items-center gap-1.5">
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-8 px-2.5 border-border text-muted-foreground hover:text-foreground"
                    >
                      <Upload className="h-3.5 w-3.5 mr-1" />
                      <span className="text-[11px]">Importar</span>
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent side="bottom" className="text-xs">
                    Importar estratégia de arquivo
                  </TooltipContent>
                </Tooltip>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-8 px-2.5 border-border text-muted-foreground hover:text-foreground"
                    >
                      <Download className="h-3.5 w-3.5 mr-1" />
                      <span className="text-[11px]">Exportar</span>
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent side="bottom" className="text-xs">
                    Exportar estratégia atual
                  </TooltipContent>
                </Tooltip>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-8 px-2.5 border-destructive/50 text-destructive hover:bg-destructive/10"
                    >
                      <Trash2 className="h-3.5 w-3.5 mr-1" />
                      <span className="text-[11px]">Excluir</span>
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent side="bottom" className="text-xs">
                    Excluir estratégia selecionada
                  </TooltipContent>
                </Tooltip>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      size="sm"
                      className="h-8 px-3 bg-primary text-primary-foreground hover:bg-primary/90"
                      onClick={() => setSaveDialogOpen(true)}
                    >
                      <Save className="h-3.5 w-3.5 mr-1" />
                      <span className="text-[11px]">Salvar</span>
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent side="bottom" className="text-xs">
                    Salvar estratégia atual
                  </TooltipContent>
                </Tooltip>
              </div>
            </div>
          </div>

          {/* Content */}
          <div className="p-4 space-y-4">
            {/* SEÇÃO 1 — IDENTIDADE */}
            <SectionCard>
              <SectionTitle>Identidade da Estratégia</SectionTitle>

              {/* Icon selector */}
              <ScrollArea className="w-full mb-3">
                <div className="flex gap-1.5 pb-2">
                  {icons.map((Icon, i) => (
                    <button
                      key={i}
                      onClick={() => setSelectedIcon(i)}
                      className={`p-2 rounded-lg border transition-colors shrink-0 ${
                        selectedIcon === i
                          ? "border-primary bg-primary/10 text-primary"
                          : "border-border text-muted-foreground hover:text-foreground hover:border-muted-foreground"
                      }`}
                    >
                      <Icon className="h-4 w-4" />
                    </button>
                  ))}
                </div>
                <ScrollBar orientation="horizontal" />
              </ScrollArea>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <FieldLabel tooltip="Nome interno da estratégia. Use algo que identifique a lógica utilizada.">
                    Nome da estratégia
                  </FieldLabel>
                  <Input
                    value={nome}
                    onChange={(e) => setNome(e.target.value)}
                    placeholder="Ex: Scalper Gold"
                    className="bg-background border-border text-foreground h-9 text-sm"
                  />
                </div>
                <div className="space-y-1.5">
                  <FieldLabel tooltip="Define se a estratégia está ativa, pausada ou em rascunho.">Status</FieldLabel>
                  <Select defaultValue="ativo">
                    <SelectTrigger className="bg-background border-border text-foreground h-9 text-sm">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="ativo">Ativo</SelectItem>
                      <SelectItem value="inativo">Inativo</SelectItem>
                      <SelectItem value="rascunho">Rascunho</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="space-y-1.5 mt-3">
                <FieldLabel tooltip="Resumo rápido do objetivo da estratégia.">Descrição</FieldLabel>
                <Textarea
                  value={descricao}
                  onChange={(e) => setDescricao(e.target.value)}
                  placeholder="Descreva a estratégia..."
                  className="bg-background border-border text-foreground resize-none text-sm"
                  rows={2}
                />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mt-3">
                <div className="space-y-1.5">
                  <FieldLabel tooltip="Taxa estimada de acerto da estratégia.">Precisão (%)</FieldLabel>
                  <div className="flex gap-2">
                    <Input
                      placeholder="Mín"
                      value={precMin}
                      onChange={(e) => setPrecMin(e.target.value)}
                      className="bg-background border-border text-foreground h-9 text-sm"
                    />
                    <Input
                      placeholder="Máx"
                      value={precMax}
                      onChange={(e) => setPrecMax(e.target.value)}
                      className="bg-background border-border text-foreground h-9 text-sm"
                    />
                  </div>
                </div>
                <div className="space-y-1.5">
                  <FieldLabel tooltip="Retorno médio esperado por operação. Preenchido automaticamente pelo payout da análise principal.">Retorno (%)</FieldLabel>
                  <div className="flex gap-2">
                    <Input
                      placeholder="Mín"
                      value={retMin}
                      onChange={(e) => setRetMin(e.target.value)}
                      className="bg-background border-border text-foreground h-9 text-sm"
                    />
                    <Input
                      placeholder="Máx"
                      value={retMax}
                      onChange={(e) => setRetMax(e.target.value)}
                      className="bg-background border-border text-foreground h-9 text-sm"
                    />
                  </div>
                  {payoutEntrada.payoutPct !== null && (
                    <p className="text-[10px] text-muted-foreground">
                      ⚡ Preenchido automaticamente via Deriv ({payoutEntrada.payoutPct}%)
                    </p>
                  )}
                </div>
              </div>
            </SectionCard>

            {/* SEÇÃO 2 — PREVIEW */}
            <SectionCard>
              <SectionTitle>Preview</SectionTitle>
              <div className="bg-background border border-border rounded-lg p-3 space-y-1.5">
                <div className="flex items-center gap-3">
                  {(() => {
                    const Icon = icons[selectedIcon];
                    return <Icon className="h-5 w-5 text-primary" />;
                  })()}
                  <div>
                    <p className="font-medium text-foreground text-sm">{nome || "Nome da IA"}</p>
                    <p className="text-xs text-muted-foreground">{descricao || "Descrição"}</p>
                  </div>
                </div>
                <div className="flex gap-4">
                  <p className="text-xs text-muted-foreground">
                    Precisão:{" "}
                    <span className="text-foreground">
                      {precMin || "X"}% a {precMax || "X"}%
                    </span>
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Retorno:{" "}
                    <span className="text-foreground">
                      {retMin || "X"}% a {retMax || "X"}%
                    </span>
                  </p>
                </div>
              </div>
            </SectionCard>

            {/* SEÇÃO 3 — ANÁLISE DE ENTRADA */}
            <SectionCard>
              <SectionTitle>Análise de Entrada</SectionTitle>

              <div className="grid grid-cols-2 gap-3 mb-3">
                <div className="space-y-1.5">
                  <FieldLabel tooltip="Ativo da Deriv onde a estratégia será executada.">Mercado</FieldLabel>
                  <Button
                    variant="outline"
                    onClick={() => setMarketModalEntrada(true)}
                    className="w-full justify-start bg-background border-border text-foreground h-9 text-sm font-normal"
                  >
                    {mercadoEntrada || "Selecione o mercado"}
                  </Button>
                </div>
                <div className="space-y-1.5">
                  <FieldLabel tooltip="Define o tipo de contrato: dígitos, alta/baixa, etc.">
                    Tipo de negociação
                  </FieldLabel>
                  <Button
                    variant="outline"
                    onClick={() => setTradeTypeModalEntrada(true)}
                    className="w-full justify-start bg-background border-border text-foreground h-9 text-sm font-normal"
                  >
                    {tipoEntrada || "Selecione o tipo"}
                  </Button>
                </div>
              </div>

              {(() => {
                const config = getConfigForTradeType(tipoEntrada);
                if (!config)
                  return (
                    <p className="text-xs text-muted-foreground mb-3 italic">
                      Selecione um tipo de negociação para ver as opções de direção
                    </p>
                  );
                return (
                  <div className="grid grid-cols-3 gap-3 mb-3">
                    <div className="space-y-1.5">
                      <FieldLabel tooltip="Define se a IA compra para cima, para baixo ou ambos.">
                        Direção de entrada
                      </FieldLabel>
                      <DynamicDirectionButtons value={direcao} onChange={setDirecao} options={config.directions} />
                    </div>
                    {config.needsDigitPrediction && (
                      <div className="space-y-1.5">
                        <FieldLabel tooltip="Dígito que a IA vai prever no resultado.">
                          {config.digitLabel || "Previsão"}
                        </FieldLabel>
                        <Select value={digitPredictionEntrada} onValueChange={setDigitPredictionEntrada}>
                          <SelectTrigger className="bg-background border-border text-foreground h-9 text-sm">
                            <SelectValue placeholder="Dígito" />
                          </SelectTrigger>
                          <SelectContent>
                            {digits.map((d) => (
                              <SelectItem key={d} value={d}>
                                {d}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                    )}
                    <div className="space-y-1.5">
                      <FieldLabel tooltip="Percentual de retorno por operação. Consultado automaticamente na API Deriv.">
                        Retorno (%)
                      </FieldLabel>
                      <div className="relative">
                        <Input
                          className="bg-background border-border text-foreground h-9 text-sm"
                          value={payoutEntrada.payoutPct !== null ? `${payoutEntrada.payoutPct}%` : ""}
                          placeholder={payoutEntrada.loading ? "Consultando..." : derivToken ? "Selecione mercado, tipo e direção" : "Conecte a Deriv"}
                          disabled
                        />
                        {payoutEntrada.loading && (
                          <div className="absolute right-2 top-1/2 -translate-y-1/2">
                            <div className="h-4 w-4 border-2 border-primary border-t-transparent rounded-full animate-spin" />
                          </div>
                        )}
                      </div>
                      {payoutEntrada.payoutPct !== null && (
                        <p className="text-[10px] text-emerald-400">
                          Payout: ${payoutEntrada.payoutAmount?.toFixed(2)} ({payoutEntrada.payoutPct}%)
                        </p>
                      )}
                      {payoutEntrada.error && (
                        <p className="text-[10px] text-destructive">{payoutEntrada.error}</p>
                      )}
                      {!derivToken && !payoutEntrada.error && (
                        <p className="text-[10px] text-muted-foreground">Conecte uma conta Deriv para ver o retorno</p>
                      )}
                    </div>
                  </div>
                );
              })()}

              <div className="grid grid-cols-4 gap-3">
                <div className="space-y-1.5">
                  <FieldLabel tooltip="Tempo que a operação ficará aberta.">Duração da operação</FieldLabel>
                  <Input className="bg-background border-border text-foreground h-9 text-sm" placeholder="5" value={durationEntrada} onChange={(e) => setDurationEntrada(e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <FieldLabel tooltip="Define se o tempo será em ticks, segundos ou minutos.">Unidade</FieldLabel>
                  <Select value={durationUnitEntrada} onValueChange={setDurationUnitEntrada}>
                    <SelectTrigger className="bg-background border-border text-foreground h-9 text-sm">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="ticks">Ticks</SelectItem>
                      <SelectItem value="segundos">Segundos</SelectItem>
                      <SelectItem value="minutos">Minutos</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <FieldLabel tooltip="Reaplica lucro após vitória para potencializar ganhos.">
                    Nível de soros
                  </FieldLabel>
                  <Input className="bg-background border-border text-foreground h-9 text-sm" placeholder="0" value={sorosLevel} onChange={(e) => setSorosLevel(e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <FieldLabel tooltip="Tempo de espera (em segundos) após uma operação vencedora.">
                    Delay win
                  </FieldLabel>
                  <Input className="bg-background border-border text-foreground h-9 text-sm" placeholder="0" value={delayWin} onChange={(e) => setDelayWin(e.target.value)} />
                </div>
              </div>

              {/* Filtros */}
              <div className="mt-3 pt-3 border-t border-border">
                {filtrosEntrada.length > 0 && (
                  <div className="space-y-1.5 mb-4">
                    {filtrosEntrada.map((id) => {
                      const f = filterRegistry.find((x) => x.id === id);
                      if (!f) return null;
                      return (
                        <div
                          key={id}
                          className="flex items-center gap-2 px-3 py-2 rounded-md bg-primary/5 border border-primary/20 group"
                        >
                          <f.icon className="h-3.5 w-3.5 text-primary" />
                          <span className="text-xs font-medium text-foreground">{f.name}</span>
                          <Badge
                            variant="outline"
                            className="text-[9px] border-border text-muted-foreground px-1.5 py-0 ml-auto"
                          >
                            {f.code}
                          </Badge>
                          <button
                            onClick={() => {
                              setEditFilterEntrada(id);
                              setFilterModalEntrada(true);
                            }}
                            className="p-1 rounded hover:bg-primary/10 text-muted-foreground hover:text-primary transition-colors"
                            title="Editar filtro"
                          >
                            <Pencil className="h-3 w-3" />
                          </button>
                          <button
                            onClick={() => toggleFiltroEntrada(id)}
                            className="p-1 rounded hover:bg-destructive/10 text-muted-foreground hover:text-destructive transition-colors"
                            title="Remover filtro"
                          >
                            <XIcon className="h-3 w-3" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
                <div className="flex flex-col items-center justify-center py-4 gap-3">
                  <p className="text-sm text-muted-foreground">
                    {filtrosEntrada.length === 0
                      ? "Nenhum filtro de entrada configurado"
                      : `${filtrosEntrada.length} filtro${filtrosEntrada.length !== 1 ? "s" : ""} configurado${filtrosEntrada.length !== 1 ? "s" : ""}`}
                  </p>
                  {filtrosEntrada.length > 0 && (() => {
                    const minTicks = calculateMinRequiredTicks(filtrosEntrada);
                    const label = minTicks === 0 ? "Operação imediata" : minTicks <= 5 ? "Análise rápida" : minTicks <= 14 ? "Análise moderada" : "Análise rigorosa";
                    return (
                      <div className="flex items-center gap-2 px-3 py-1.5 rounded-md bg-muted/40 border border-border">
                        <Activity className="h-3.5 w-3.5 text-primary" />
                        <span className="text-[11px] text-muted-foreground">
                          Mínimo de ticks: <span className="font-semibold text-foreground">{minTicks}</span>
                        </span>
                        <Badge variant="outline" className="text-[9px] px-1.5 py-0 border-primary/30 text-primary">
                          {label}
                        </Badge>
                      </div>
                    );
                  })()}
                  <Tooltip delayDuration={200}>
                    <TooltipTrigger asChild>
                      <Button
                        variant="outline"
                        size="sm"
                        className="border-primary text-primary hover:bg-primary/10 h-9 px-6 text-sm"
                        onClick={() => setFilterModalEntrada(true)}
                      >
                        + ADICIONAR FILTRO
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent side="top" className="bg-card border-border text-foreground">
                      <p className="text-[11px]">Adiciona condições que precisam ser atendidas para operar.</p>
                    </TooltipContent>
                  </Tooltip>
                </div>

                {/* Regra de Liberação de Entrada */}
                {filtrosEntrada.length > 1 && (
                  <div className="mt-4 pt-3 border-t border-border">
                    <div className="flex items-center gap-2 mb-2">
                      <Gauge className="h-4 w-4 text-primary" />
                      <span className="text-sm font-semibold text-foreground">Regra de Liberação de Entrada</span>
                    </div>
                    <p className="text-xs text-muted-foreground mb-3">
                      Define a porcentagem mínima de filtros que precisam passar para liberar a operação. 100% = todos os filtros devem passar. Valores menores permitem estratégias mais agressivas.
                    </p>
                    <div className="space-y-2">
                      <div className="flex justify-between items-center">
                        <span className="text-xs text-muted-foreground">Mínimo de filtros atendidos</span>
                        <span className="text-sm font-semibold text-primary">{filtrosEntradaPct}%</span>
                      </div>
                      <Slider
                        value={[Number(filtrosEntradaPct)]}
                        onValueChange={([v]) => setFiltrosEntradaPct(String(v))}
                        min={20}
                        max={100}
                        step={10}
                        className="w-full"
                      />
                      <div className="flex justify-between text-[10px] text-muted-foreground">
                        <span>Agressivo</span>
                        <span>Moderado</span>
                        <span>Conservador</span>
                      </div>
                      <p className="text-[11px] text-muted-foreground bg-muted/30 rounded-md px-3 py-2">
                        Com {filtrosEntrada.length} filtros ativos, a IA precisa de pelo menos {Math.ceil(filtrosEntrada.length * Number(filtrosEntradaPct) / 100)} filtro{Math.ceil(filtrosEntrada.length * Number(filtrosEntradaPct) / 100) !== 1 ? "s" : ""} aprovado{Math.ceil(filtrosEntrada.length * Number(filtrosEntradaPct) / 100) !== 1 ? "s" : ""} para operar.
                      </p>
                    </div>
                  </div>
                )}
              </div>
            </SectionCard>

            {/* SEÇÃO 4 — ANÁLISE DE RECUPERAÇÃO */}
            <SectionCard>
              <SectionTitle>Análise de Recuperação</SectionTitle>

              <div className="flex flex-wrap items-center gap-x-6 gap-y-2 mb-3">
                <div className="flex items-center gap-2">
                  <Switch checked={recuperacaoAtiva} onCheckedChange={setRecuperacaoAtiva} />
                  <span className="text-xs text-foreground">Ativar análise de recuperação</span>
                  <Tooltip delayDuration={200}>
                    <TooltipTrigger asChild>
                      <Info className="h-3 w-3 text-muted-foreground/60 hover:text-primary cursor-help transition-colors" />
                    </TooltipTrigger>
                    <TooltipContent side="top" className="max-w-[260px] bg-card border-border text-foreground">
                      <p className="text-[11px]">Ativa estratégia de recuperação após perdas.</p>
                    </TooltipContent>
                  </Tooltip>
                </div>
                <div className="flex items-center gap-2">
                  <Switch checked={copiarParams} onCheckedChange={(checked) => {
                    setCopiarParams(checked);
                    if (checked) {
                      setMercadoRecuperacao(mercadoEntrada);
                      setTipoRecuperacao(tipoEntrada);
                      setDirecaoRec(direcao);
                      setDigitPredictionRecuperacao(digitPredictionEntrada);
                      setDurationRecuperacao(durationEntrada);
                      setDurationUnitRecuperacao(durationUnitEntrada);
                      setFiltrosRecuperacao([...filtrosEntrada]);
                      setFiltrosRecuperacaoPct(filtrosEntradaPct);
                    }
                  }} />
                  <span className="text-xs text-foreground">Copiar parâmetros da análise principal</span>
                  <Tooltip delayDuration={200}>
                    <TooltipTrigger asChild>
                      <Info className="h-3 w-3 text-muted-foreground/60 hover:text-primary cursor-help transition-colors" />
                    </TooltipTrigger>
                    <TooltipContent side="top" className="max-w-[260px] bg-card border-border text-foreground">
                      <p className="text-[11px]">Replica as configurações da análise principal.</p>
                    </TooltipContent>
                  </Tooltip>
                </div>
              </div>

              {copiarParams && (
                <div className="p-2.5 rounded-md bg-muted/30 border border-border mb-3">
                  <p className="text-[10px] text-muted-foreground leading-relaxed">
                    ⚡ Todos os parâmetros estão sendo copiados da análise principal, incluindo filtros.
                  </p>
                </div>
              )}

              <div className={`grid grid-cols-2 gap-3 mb-3 ${copiarParams ? "opacity-50 pointer-events-none" : ""}`}>
                <div className="space-y-1.5">
                  <FieldLabel tooltip="Mercado usado nas operações de recuperação.">Mercado</FieldLabel>
                  <Button
                    variant="outline"
                    onClick={() => setMarketModalRecuperacao(true)}
                    className="w-full justify-start bg-background border-border text-foreground h-9 text-sm font-normal"
                    disabled={copiarParams}
                  >
                    {mercadoRecuperacao || "Selecione o mercado"}
                  </Button>
                </div>
                <div className="space-y-1.5">
                  <FieldLabel tooltip="Tipo de contrato usado na recuperação.">Tipo de negociação</FieldLabel>
                  <Button
                    variant="outline"
                    onClick={() => setTradeTypeModalRecuperacao(true)}
                    className="w-full justify-start bg-background border-border text-foreground h-9 text-sm font-normal"
                    disabled={copiarParams}
                  >
                    {tipoRecuperacao || "Selecione o tipo"}
                  </Button>
                </div>
              </div>

              {(() => {
                const config = getConfigForTradeType(tipoRecuperacao);
                if (!config)
                  return (
                    <p className="text-xs text-muted-foreground mb-3 italic">
                      Selecione um tipo de negociação para ver as opções de direção
                    </p>
                  );
                return (
                  <div className="grid grid-cols-3 gap-3 mb-3">
                    <div className="space-y-1.5">
                      <FieldLabel tooltip="Define a direção da operação de recuperação.">Direção de entrada</FieldLabel>
                      <DynamicDirectionButtons
                        value={direcaoRec}
                        onChange={setDirecaoRec}
                        options={config.directions}
                      />
                    </div>
                    {config.needsDigitPrediction && (
                      <div className="space-y-1.5">
                        <FieldLabel tooltip="Dígito previsto na recuperação.">
                          {config.digitLabel || "Previsão"}
                        </FieldLabel>
                        <Select value={digitPredictionRecuperacao} onValueChange={setDigitPredictionRecuperacao}>
                          <SelectTrigger className="bg-background border-border text-foreground h-9 text-sm">
                            <SelectValue placeholder="Dígito" />
                          </SelectTrigger>
                          <SelectContent>
                            {digits.map((d) => (
                              <SelectItem key={d} value={d}>
                                {d}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                    )}
                    <div className="space-y-1.5">
                      <FieldLabel tooltip="Retorno esperado na operação de recuperação. Consultado automaticamente na API Deriv.">Retorno (%)</FieldLabel>
                      <div className="relative">
                        <Input
                          className="bg-background border-border text-foreground h-9 text-sm"
                          value={payoutRecuperacao.payoutPct !== null ? `${payoutRecuperacao.payoutPct}%` : ""}
                          placeholder={payoutRecuperacao.loading ? "Consultando..." : derivToken ? "Selecione mercado, tipo e direção" : "Conecte a Deriv"}
                          disabled
                        />
                        {payoutRecuperacao.loading && (
                          <div className="absolute right-2 top-1/2 -translate-y-1/2">
                            <div className="h-4 w-4 border-2 border-primary border-t-transparent rounded-full animate-spin" />
                          </div>
                        )}
                      </div>
                      {payoutRecuperacao.payoutPct !== null && (
                        <p className="text-[10px] text-emerald-400">
                          Payout: ${payoutRecuperacao.payoutAmount?.toFixed(2)} ({payoutRecuperacao.payoutPct}%)
                        </p>
                      )}
                      {payoutRecuperacao.error && (
                        <p className="text-[10px] text-destructive">{payoutRecuperacao.error}</p>
                      )}
                    </div>
                  </div>
                );
              })()}

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <FieldLabel tooltip="Tempo que a operação de recuperação ficará aberta.">
                    Duração da operação
                  </FieldLabel>
                  <Input className="bg-background border-border text-foreground h-9 text-sm" placeholder="5" value={durationRecuperacao} onChange={(e) => setDurationRecuperacao(e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <FieldLabel tooltip="Unidade de tempo para a recuperação.">Unidade</FieldLabel>
                  <Select value={durationUnitRecuperacao} onValueChange={setDurationUnitRecuperacao}>
                    <SelectTrigger className="bg-background border-border text-foreground h-9 text-sm">
                      <SelectValue placeholder="Selecione" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="ticks">Ticks</SelectItem>
                      <SelectItem value="segundos">Segundos</SelectItem>
                      <SelectItem value="minutos">Minutos</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              {/* Bloco de Perfis de Recuperação */}
              <div className="mt-4 space-y-3">
                <div className="flex items-center gap-2 mb-1">
                  <Shield className="h-4 w-4 text-primary" />
                  <span className="text-sm font-semibold text-foreground">Configuração por Perfil de Gestão</span>
                </div>
                <p className="text-xs text-muted-foreground mb-2">
                  Configure os parâmetros de recuperação para cada perfil. O aluno escolhe o perfil na execução.
                </p>
                <Tabs value={perfilTabAtivo} onValueChange={setPerfilTabAtivo} className="w-full">
                  <TabsList className="w-full grid grid-cols-4 bg-muted/50">
                    <TabsTrigger value="fixo" className="text-xs">Fixa</TabsTrigger>
                    <TabsTrigger value="conservador" className="text-xs">Conservador</TabsTrigger>
                    <TabsTrigger value="moderado" className="text-xs">Moderado</TabsTrigger>
                    <TabsTrigger value="agressivo" className="text-xs">Agressivo</TabsTrigger>
                  </TabsList>

                  <TabsContent value="fixo">
                    <Card className="bg-background border-border p-4 space-y-2">
                      <div className="flex items-center gap-2">
                        <Lock className="h-4 w-4 text-muted-foreground" />
                        <h3 className="text-xs font-medium text-foreground">Perfil Fixa</h3>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        Entrada base fixa. <span className="font-semibold text-foreground">Não utiliza martingale de recuperação.</span>
                      </p>
                      <div className="p-2 rounded-md bg-muted/50 border border-border">
                        <p className="text-[10px] text-muted-foreground leading-relaxed">
                          O motor continua respeitando ajustes de meta, stop, blindado e saldo disponível. Não há configurações adicionais para este perfil.
                        </p>
                      </div>
                    </Card>
                  </TabsContent>

                  <TabsContent value="conservador">
                    <Card className="bg-background border-border p-4 space-y-3">
                      <div className="flex items-center gap-2">
                        <Shield className="h-4 w-4 text-primary" />
                        <h3 className="text-xs font-medium text-foreground">Perfil Conservador</h3>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        Martingale <span className="font-semibold text-foreground">parcelado</span> — divide a recuperação para reduzir exposição. Alvo: <span className="font-semibold text-foreground">break-even (0%)</span>.
                      </p>
                      <div className="space-y-1.5">
                        <FieldLabel tooltip="Número de parcelas em que a recuperação será dividida. Ex: 3 parcelas = stake menor por operação.">
                          Número de parcelas
                        </FieldLabel>
                        <Input
                          className="bg-card border-border text-foreground h-9 text-sm"
                          placeholder="3"
                          type="number"
                          min="1"
                          value={perfisRecuperacao.conservador?.martingale_parcelas ?? ""}
                          onChange={(e) => setPerfisRecuperacao(prev => ({
                            ...prev,
                            conservador: { ...prev.conservador, martingale_parcelas: Number(e.target.value) || null }
                          }))}
                        />
                      </div>
                      {perfisRecuperacao.conservador?.martingale_parcelas && (
                        <div className="p-2 rounded-md bg-muted/50 border border-border">
                          <p className="text-[10px] text-muted-foreground leading-relaxed">
                            A recuperação será dividida em{" "}
                            <span className="text-primary font-medium">{perfisRecuperacao.conservador.martingale_parcelas}</span> parcelas.
                            Cada operação usa stake calculado para cobrir 1/{perfisRecuperacao.conservador.martingale_parcelas} do valor a recuperar.
                          </p>
                        </div>
                      )}
                    </Card>
                  </TabsContent>

                  <TabsContent value="moderado">
                    <Card className="bg-background border-border p-4 space-y-3">
                      <div className="flex items-center gap-2">
                        <TrendingUp className="h-4 w-4 text-primary" />
                        <h3 className="text-xs font-medium text-foreground">Perfil Moderado</h3>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        Martingale <span className="font-semibold text-foreground">1-shot</span> — recuperação em uma única operação. Com parcelado opcional após X perdas.
                      </p>
                      <div className="space-y-1.5">
                        <FieldLabel tooltip="Percentual de lucro adicional sobre o valor a recuperar. Ex: 15 = recuperar perdas + 15%.">
                          Percentual de lucro da recuperação (%)
                        </FieldLabel>
                        <Input
                          className="bg-card border-border text-foreground h-9 text-sm"
                          placeholder="15"
                          type="number"
                          min="0"
                          value={perfisRecuperacao.moderado?.percentual_lucro_recuperacao ?? ""}
                          onChange={(e) => setPerfisRecuperacao(prev => ({
                            ...prev,
                            moderado: { ...prev.moderado, percentual_lucro_recuperacao: Number(e.target.value) || 0 }
                          }))}
                        />
                      </div>
                      <div className="p-2 rounded-md bg-muted/50 border border-border">
                        <p className="text-[10px] text-muted-foreground leading-relaxed">
                          Em caso de perda de $100, o alvo será{" "}
                          <span className="text-primary font-medium">
                            ${(100 * (1 + (perfisRecuperacao.moderado?.percentual_lucro_recuperacao || 0) / 100)).toFixed(2)}
                          </span>{" "}
                          (perdas + {perfisRecuperacao.moderado?.percentual_lucro_recuperacao || 0}%).
                        </p>
                      </div>

                      {/* Recuperação Parcelada */}
                      <div className="border-t border-border pt-3 space-y-3">
                        <div className="flex items-center gap-2">
                          <Switch
                            checked={perfisRecuperacao.moderado?.ativar_recuperacao_parcelada ?? false}
                            onCheckedChange={(checked) => setPerfisRecuperacao(prev => ({
                              ...prev,
                              moderado: { ...prev.moderado, ativar_recuperacao_parcelada: checked }
                            }))}
                          />
                          <span className="text-xs text-foreground">Ativar martingale parcelado</span>
                          <Tooltip delayDuration={200}>
                            <TooltipTrigger asChild>
                              <Info className="h-3 w-3 text-muted-foreground/60 hover:text-primary cursor-help transition-colors" />
                            </TooltipTrigger>
                            <TooltipContent side="top" className="max-w-[260px] bg-card border-border text-foreground">
                              <p className="text-[11px]">Após X perdas consecutivas no martingale normal, divide a recuperação em parcelas menores.</p>
                            </TooltipContent>
                          </Tooltip>
                        </div>

                        {perfisRecuperacao.moderado?.ativar_recuperacao_parcelada && (
                          <div className="space-y-3 pl-2 border-l-2 border-primary/20">
                            <div className="grid grid-cols-2 gap-2">
                              <div className="space-y-1">
                                <FieldLabel tooltip="Quantas perdas consecutivas no martingale normal antes de entrar no parcelado.">
                                  Martingales normais
                                </FieldLabel>
                                <Input
                                  className="bg-card border-border text-foreground h-8 text-xs"
                                  placeholder="4"
                                  type="number"
                                  min="1"
                                  value={perfisRecuperacao.moderado?.parcelamento_apos_perda_numero ?? ""}
                                  onChange={(e) => setPerfisRecuperacao(prev => ({
                                    ...prev,
                                    moderado: { ...prev.moderado, parcelamento_apos_perda_numero: Number(e.target.value) || 4 }
                                  }))}
                                />
                              </div>
                              <div className="space-y-1">
                                <FieldLabel tooltip="Em quantas parcelas a recuperação será dividida.">
                                  Quantidade de parcelas
                                </FieldLabel>
                                <Input
                                  className="bg-card border-border text-foreground h-8 text-xs"
                                  placeholder="2"
                                  type="number"
                                  min="1"
                                  max="100"
                                  value={perfisRecuperacao.moderado?.quantidade_parcelas_recuperacao ?? ""}
                                  onChange={(e) => {
                                    setPerfisRecuperacao(prev => ({
                                      ...prev,
                                      moderado: { ...prev.moderado, quantidade_parcelas_recuperacao: Number(e.target.value) || 2 }
                                    }));
                                  }}
                                />
                              </div>
                            </div>
                            <div className="space-y-1">
                              <FieldLabel tooltip="Limite máximo de parcelas executadas. 0 = sem limite.">
                                Limite de parcelas (0 = ilimitado)
                              </FieldLabel>
                              <Input
                                className="bg-card border-border text-foreground h-8 text-xs"
                                placeholder="0"
                                type="number"
                                min="0"
                                value={perfisRecuperacao.moderado?.quantidade_max_parcelas ?? ""}
                                onChange={(e) => setPerfisRecuperacao(prev => ({
                                  ...prev,
                                  moderado: { ...prev.moderado, quantidade_max_parcelas: Number(e.target.value) || 0 }
                                }))}
                              />
                            </div>
                            <div className="p-2 rounded-md bg-muted/50 border border-border">
                              <p className="text-[10px] text-muted-foreground leading-relaxed">
                                Após <span className="text-primary font-medium">{perfisRecuperacao.moderado?.parcelamento_apos_perda_numero || 4}</span> perdas consecutivas, a recuperação será dividida em{" "}
                                <span className="text-primary font-medium">{perfisRecuperacao.moderado?.quantidade_parcelas_recuperacao || 2}</span> parcelas.
                              </p>
                            </div>
                          </div>
                        )}
                      </div>
                    </Card>
                  </TabsContent>

                  <TabsContent value="agressivo">
                    <Card className="bg-background border-border p-4 space-y-3">
                      <div className="flex items-center gap-2">
                        <Flame className="h-4 w-4 text-destructive" />
                        <h3 className="text-xs font-medium text-foreground">Perfil Agressivo</h3>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        Martingale <span className="font-semibold text-foreground">1-shot</span> — recuperação em uma única operação. Com parcelado opcional após X perdas.
                      </p>
                      <div className="space-y-1.5">
                        <FieldLabel tooltip="Percentual de lucro adicional sobre o valor a recuperar. Ex: 30 = recuperar perdas + 30%.">
                          Percentual de lucro da recuperação (%)
                        </FieldLabel>
                        <Input
                          className="bg-card border-border text-foreground h-9 text-sm"
                          placeholder="30"
                          type="number"
                          min="0"
                          value={perfisRecuperacao.agressivo?.percentual_lucro_recuperacao ?? ""}
                          onChange={(e) => setPerfisRecuperacao(prev => ({
                            ...prev,
                            agressivo: { ...prev.agressivo, percentual_lucro_recuperacao: Number(e.target.value) || 0 }
                          }))}
                        />
                      </div>
                      <div className="p-2 rounded-md bg-muted/50 border border-border">
                        <p className="text-[10px] text-muted-foreground leading-relaxed">
                          Em caso de perda de $100, o alvo será{" "}
                          <span className="text-primary font-medium">
                            ${(100 * (1 + (perfisRecuperacao.agressivo?.percentual_lucro_recuperacao || 0) / 100)).toFixed(2)}
                          </span>{" "}
                          (perdas + {perfisRecuperacao.agressivo?.percentual_lucro_recuperacao || 0}%).
                        </p>
                      </div>

                      {/* Recuperação Parcelada */}
                      <div className="border-t border-border pt-3 space-y-3">
                        <div className="flex items-center gap-2">
                          <Switch
                            checked={perfisRecuperacao.agressivo?.ativar_recuperacao_parcelada ?? false}
                            onCheckedChange={(checked) => setPerfisRecuperacao(prev => ({
                              ...prev,
                              agressivo: { ...prev.agressivo, ativar_recuperacao_parcelada: checked }
                            }))}
                          />
                          <span className="text-xs text-foreground">Ativar martingale parcelado</span>
                          <Tooltip delayDuration={200}>
                            <TooltipTrigger asChild>
                              <Info className="h-3 w-3 text-muted-foreground/60 hover:text-primary cursor-help transition-colors" />
                            </TooltipTrigger>
                            <TooltipContent side="top" className="max-w-[260px] bg-card border-border text-foreground">
                              <p className="text-[11px]">Após X perdas consecutivas no martingale normal, divide a recuperação em parcelas menores.</p>
                            </TooltipContent>
                          </Tooltip>
                        </div>

                        {perfisRecuperacao.agressivo?.ativar_recuperacao_parcelada && (
                          <div className="space-y-3 pl-2 border-l-2 border-destructive/20">
                            <div className="grid grid-cols-2 gap-2">
                              <div className="space-y-1">
                                <FieldLabel tooltip="Quantas perdas consecutivas no martingale normal antes de entrar no parcelado.">
                                  Martingales normais
                                </FieldLabel>
                                <Input
                                  className="bg-card border-border text-foreground h-8 text-xs"
                                  placeholder="3"
                                  type="number"
                                  min="1"
                                  value={perfisRecuperacao.agressivo?.parcelamento_apos_perda_numero ?? ""}
                                  onChange={(e) => setPerfisRecuperacao(prev => ({
                                    ...prev,
                                    agressivo: { ...prev.agressivo, parcelamento_apos_perda_numero: Number(e.target.value) || 3 }
                                  }))}
                                />
                              </div>
                              <div className="space-y-1">
                                <FieldLabel tooltip="Em quantas parcelas a recuperação será dividida.">
                                  Quantidade de parcelas
                                </FieldLabel>
                                <Input
                                  className="bg-card border-border text-foreground h-8 text-xs"
                                  placeholder="4"
                                  type="number"
                                  min="1"
                                  max="100"
                                  value={perfisRecuperacao.agressivo?.quantidade_parcelas_recuperacao ?? ""}
                                  onChange={(e) => {
                                    setPerfisRecuperacao(prev => ({
                                      ...prev,
                                      agressivo: { ...prev.agressivo, quantidade_parcelas_recuperacao: Number(e.target.value) || 4 }
                                    }));
                                  }}
                                />
                              </div>
                            </div>
                            <div className="space-y-1">
                              <FieldLabel tooltip="Limite máximo de parcelas executadas. 0 = sem limite.">
                                Limite de parcelas (0 = ilimitado)
                              </FieldLabel>
                              <Input
                                className="bg-card border-border text-foreground h-8 text-xs"
                                placeholder="0"
                                type="number"
                                min="0"
                                value={perfisRecuperacao.agressivo?.quantidade_max_parcelas ?? ""}
                                onChange={(e) => setPerfisRecuperacao(prev => ({
                                  ...prev,
                                  agressivo: { ...prev.agressivo, quantidade_max_parcelas: Number(e.target.value) || 0 }
                                }))}
                              />
                            </div>
                            <div className="p-2 rounded-md bg-muted/50 border border-border">
                              <p className="text-[10px] text-muted-foreground leading-relaxed">
                                Após <span className="text-primary font-medium">{perfisRecuperacao.agressivo?.parcelamento_apos_perda_numero || 3}</span> perdas consecutivas, a recuperação será dividida em{" "}
                                <span className="text-primary font-medium">{perfisRecuperacao.agressivo?.quantidade_parcelas_recuperacao || 4}</span> parcelas.
                              </p>
                            </div>
                          </div>
                        )}
                      </div>

                    </Card>
                  </TabsContent>
                </Tabs>
              </div>

              {/* Bloco de Gestão — 2 cards lado a lado */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mt-4">
                {/* Card 1 — Pausa Técnica + Delay */}
                <Card className="bg-background border-border p-3 space-y-2">
                  <h3 className="text-xs font-medium text-foreground">Pausa Técnica</h3>
                  <div className="flex items-center gap-2">
                    <Switch checked={pausaTecnica} onCheckedChange={setPausaTecnica} />
                    <span className="text-xs text-muted-foreground">Ativar Pausa Técnica</span>
                    <Tooltip delayDuration={200}>
                      <TooltipTrigger asChild>
                        <Info className="h-3 w-3 text-muted-foreground/60 hover:text-primary cursor-help transition-colors" />
                      </TooltipTrigger>
                      <TooltipContent side="top" className="max-w-[260px] bg-card border-border text-foreground">
                        <p className="text-[11px]">Pausa a IA após sequência de perdas consecutivas.</p>
                      </TooltipContent>
                    </Tooltip>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1">
                      <FieldLabel tooltip="Define quantas perdas consecutivas ativam a pausa.">
                        Pausar após X losses
                      </FieldLabel>
                      <Input
                        className="bg-card border-border text-foreground h-8 text-xs"
                        placeholder="3"
                        disabled={!pausaTecnica}
                        value={pausaLosses}
                        onChange={(e) => setPausaLosses(e.target.value)}
                      />
                    </div>
                    <div className="space-y-1">
                      <FieldLabel tooltip="Tempo que a IA ficará parada após ativar a pausa.">
                        Duração (minutos)
                      </FieldLabel>
                      <Input
                        className="bg-card border-border text-foreground h-8 text-xs"
                        placeholder="5"
                        disabled={!pausaTecnica}
                        value={pausaDuracao}
                        onChange={(e) => setPausaDuracao(e.target.value)}
                      />
                    </div>
                  </div>
                  <div className="border-t border-border pt-2 mt-1 space-y-2">
                    <div className="flex items-center gap-2">
                      <Switch checked={delayLoss} onCheckedChange={setDelayLoss} />
                      <span className="text-xs text-muted-foreground">Delay após Loss</span>
                      <Tooltip delayDuration={200}>
                        <TooltipTrigger asChild>
                          <Info className="h-3 w-3 text-muted-foreground/60 hover:text-primary cursor-help transition-colors" />
                        </TooltipTrigger>
                        <TooltipContent side="top" className="max-w-[260px] bg-card border-border text-foreground">
                          <p className="text-[11px]">Tempo de espera após uma operação perdida.</p>
                        </TooltipContent>
                      </Tooltip>
                    </div>
                    <div className="space-y-1">
                      <FieldLabel tooltip="Segundos de espera entre operações após um loss.">Segundos</FieldLabel>
                      <Input
                        className="bg-card border-border text-foreground h-8 text-xs"
                        placeholder="0"
                        disabled={!delayLoss}
                        value={delaySegundos}
                        onChange={(e) => setDelaySegundos(e.target.value)}
                      />
                    </div>
                  </div>
                  {(pausaTecnica || delayLoss) && (
                    <div className="mt-1 p-2 rounded-md bg-muted/50 border border-border">
                      <p className="text-[10px] text-muted-foreground leading-relaxed">
                        {pausaTecnica && pausaLosses && pausaDuracao ? (
                          <>
                            A IA será pausada após <span className="text-primary font-medium">{pausaLosses}</span>{" "}
                            losses consecutivos por <span className="text-primary font-medium">{pausaDuracao}</span>{" "}
                            minutos.{" "}
                          </>
                        ) : pausaTecnica ? (
                          "Preencha os campos de pausa para visualizar o resumo. "
                        ) : (
                          ""
                        )}
                        {delayLoss && delaySegundos ? (
                          <>
                            Delay de <span className="text-primary font-medium">{delaySegundos}</span> segundos entre
                            operações após cada loss.
                          </>
                        ) : delayLoss ? (
                          "Preencha os segundos de delay para visualizar o resumo."
                        ) : (
                          ""
                        )}
                      </p>
                    </div>
                  )}
                </Card>

                {/* Card 2 — Stop Loss Blindado */}
                <Card className="bg-background border-border p-3 space-y-2">
                  <h3 className="text-xs font-medium text-foreground">Stop Loss Blindado</h3>
                  <div className="flex items-center gap-2">
                    <Switch checked={stopBlindado} onCheckedChange={setStopBlindado} />
                    <span className="text-xs text-muted-foreground">Ativar Stop Blindado?</span>
                    <Tooltip delayDuration={200}>
                      <TooltipTrigger asChild>
                        <Info className="h-3 w-3 text-muted-foreground/60 hover:text-primary cursor-help transition-colors" />
                      </TooltipTrigger>
                      <TooltipContent side="top" className="max-w-[260px] bg-card border-border text-foreground">
                        <p className="text-[11px]">Protege o lucro acumulado automaticamente.</p>
                      </TooltipContent>
                    </Tooltip>
                  </div>
                  {stopBlindado && (
                    <div className="space-y-2">
                      <div className="space-y-1">
                        <FieldLabel tooltip="Define quando a proteção de lucro começa a funcionar. Ex: 50 = ativa ao atingir 50% da meta.">
                          Ativar em X% da meta
                        </FieldLabel>
                        <Input
                          className="bg-card border-border text-foreground h-8 text-xs"
                          placeholder="50"
                          value={stopAtivarPct}
                          onChange={(e) => setStopAtivarPct(e.target.value)}
                        />
                      </div>
                      <div className="space-y-1">
                        <FieldLabel tooltip="Define quanto do lucro acumulado será protegido. Ex: 70 = protege 70% do pico de lucro.">
                          Proteger Y% do lucro
                        </FieldLabel>
                        <Input
                          className="bg-card border-border text-foreground h-8 text-xs"
                          placeholder="70"
                          value={stopProtegerPct}
                          onChange={(e) => setStopProtegerPct(e.target.value)}
                        />
                      </div>
                      <div className="mt-1 p-2 rounded-md bg-muted/50 border border-border">
                        <p className="text-[10px] text-muted-foreground leading-relaxed">
                          {stopAtivarPct && stopProtegerPct ? (
                            <>
                              O Stop Blindado será ativado ao atingir{" "}
                              <span className="text-primary font-medium">{stopAtivarPct}%</span> da meta, protegendo{" "}
                              <span className="text-primary font-medium">{stopProtegerPct}%</span> do lucro acumulado.
                            </>
                          ) : (
                            "Preencha os campos acima para visualizar o resumo da configuração."
                          )}
                        </p>
                      </div>
                    </div>
                  )}
                </Card>
              </div>

              {/* Filtros recuperação */}
              <div className="mt-3 pt-3 border-t border-border">
                {filtrosRecuperacao.length > 0 && (
                  <div className="space-y-1.5 mb-4">
                    {filtrosRecuperacao.map((id) => {
                      const f = filterRegistry.find((x) => x.id === id);
                      if (!f) return null;
                      return (
                        <div
                          key={id}
                          className="flex items-center gap-2 px-3 py-2 rounded-md bg-primary/5 border border-primary/20 group"
                        >
                          <f.icon className="h-3.5 w-3.5 text-primary" />
                          <span className="text-xs font-medium text-foreground">{f.name}</span>
                          <Badge
                            variant="outline"
                            className="text-[9px] border-border text-muted-foreground px-1.5 py-0 ml-auto"
                          >
                            {f.code}
                          </Badge>
                          <button
                            onClick={() => {
                              setEditFilterRecuperacao(id);
                              setFilterModalRecuperacao(true);
                            }}
                            className="p-1 rounded hover:bg-primary/10 text-muted-foreground hover:text-primary transition-colors"
                            title="Editar filtro"
                          >
                            <Pencil className="h-3 w-3" />
                          </button>
                          <button
                            onClick={() => toggleFiltroRecuperacao(id)}
                            className="p-1 rounded hover:bg-destructive/10 text-muted-foreground hover:text-destructive transition-colors"
                            title="Remover filtro"
                          >
                            <XIcon className="h-3 w-3" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
                <div className="flex flex-col items-center justify-center py-4 gap-3">
                  <p className="text-sm text-muted-foreground">
                    {filtrosRecuperacao.length === 0
                      ? "Nenhum filtro de recuperação configurado"
                      : `${filtrosRecuperacao.length} filtro${filtrosRecuperacao.length !== 1 ? "s" : ""} configurado${filtrosRecuperacao.length !== 1 ? "s" : ""}`}
                  </p>
                  {filtrosRecuperacao.length > 0 && (() => {
                    const minTicks = calculateMinRequiredTicks(filtrosRecuperacao);
                    const label = minTicks === 0 ? "Operação imediata" : minTicks <= 5 ? "Análise rápida" : minTicks <= 14 ? "Análise moderada" : "Análise rigorosa";
                    return (
                      <div className="flex items-center gap-2 px-3 py-1.5 rounded-md bg-muted/40 border border-border">
                        <Activity className="h-3.5 w-3.5 text-primary" />
                        <span className="text-[11px] text-muted-foreground">
                          Mínimo de ticks: <span className="font-semibold text-foreground">{minTicks}</span>
                        </span>
                        <Badge variant="outline" className="text-[9px] px-1.5 py-0 border-primary/30 text-primary">
                          {label}
                        </Badge>
                      </div>
                    );
                  })()}
                  <Tooltip delayDuration={200}>
                    <TooltipTrigger asChild>
                      <Button
                        variant="outline"
                        size="sm"
                        className="border-primary text-primary hover:bg-primary/10 h-9 px-6 text-sm"
                        onClick={() => setFilterModalRecuperacao(true)}
                      >
                        + ADICIONAR FILTRO
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent side="top" className="bg-card border-border text-foreground">
                      <p className="text-[11px]">Filtros específicos para operações de recuperação.</p>
                    </TooltipContent>
                  </Tooltip>
                </div>

                {/* Regra de Liberação de Recuperação */}
                {filtrosRecuperacao.length > 1 && (
                  <div className="mt-4 pt-3 border-t border-border">
                    <div className="flex items-center gap-2 mb-2">
                      <Gauge className="h-4 w-4 text-primary" />
                      <span className="text-sm font-semibold text-foreground">Regra de Liberação (Recuperação)</span>
                    </div>
                    <p className="text-xs text-muted-foreground mb-3">
                      Porcentagem mínima de filtros de recuperação que precisam passar para liberar a operação de recuperação.
                    </p>
                    <div className="space-y-2">
                      <div className="flex justify-between items-center">
                        <span className="text-xs text-muted-foreground">Mínimo de filtros atendidos</span>
                        <span className="text-sm font-semibold text-primary">{filtrosRecuperacaoPct}%</span>
                      </div>
                      <Slider
                        value={[Number(filtrosRecuperacaoPct)]}
                        onValueChange={([v]) => setFiltrosRecuperacaoPct(String(v))}
                        min={20}
                        max={100}
                        step={10}
                        className="w-full"
                      />
                      <div className="flex justify-between text-[10px] text-muted-foreground">
                        <span>Agressivo</span>
                        <span>Moderado</span>
                        <span>Conservador</span>
                      </div>
                      <p className="text-[11px] text-muted-foreground bg-muted/30 rounded-md px-3 py-2">
                        Com {filtrosRecuperacao.length} filtros ativos, a IA precisa de pelo menos {Math.ceil(filtrosRecuperacao.length * Number(filtrosRecuperacaoPct) / 100)} filtro{Math.ceil(filtrosRecuperacao.length * Number(filtrosRecuperacaoPct) / 100) !== 1 ? "s" : ""} aprovado{Math.ceil(filtrosRecuperacao.length * Number(filtrosRecuperacaoPct) / 100) !== 1 ? "s" : ""} para operar.
                      </p>
                    </div>
                  </div>
                )}
              </div>
            </SectionCard>

            {/* SEÇÃO 5 — PARÂMETROS OPERACIONAIS */}
            <SectionCard>
              <SectionTitle>Parâmetros Operacionais</SectionTitle>
              <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
                <div className="space-y-1.5">
                  <FieldLabel tooltip="Valor inicial de cada operação em dólares.">Valor de entrada</FieldLabel>
                  <Input className="bg-background border-border text-foreground h-9 text-sm" placeholder="$0.00" value={valorEntrada} onChange={(e) => setValorEntrada(e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <FieldLabel tooltip="Meta total de lucro da estratégia.">Alvo de lucro ($)</FieldLabel>
                  <Input className="bg-background border-border text-foreground h-9 text-sm" placeholder="$0.00" value={alvoLucro} onChange={(e) => setAlvoLucro(e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <FieldLabel tooltip="Define comportamento: automático ou semi-automático.">
                    Modo de negociação
                  </FieldLabel>
                  <Select value={modoNegociacao} onValueChange={setModoNegociacao}>
                    <SelectTrigger className="bg-background border-border text-foreground h-9 text-sm">
                      <SelectValue placeholder="Selecione" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="veloz">Veloz</SelectItem>
                      <SelectItem value="normal">Normal</SelectItem>
                      <SelectItem value="preciso">Preciso</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <FieldLabel tooltip="Controla exposição e recuperação da estratégia.">Perfil de risco</FieldLabel>
                  <Select value={perfilRisco} onValueChange={setPerfilRisco}>
                    <SelectTrigger className="bg-background border-border text-foreground h-9 text-sm">
                      <SelectValue placeholder="Selecione" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="fixo">Fixo</SelectItem>
                      <SelectItem value="conservador">Conservador</SelectItem>
                      <SelectItem value="moderado">Moderado</SelectItem>
                      <SelectItem value="agressivo">Agressivo</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <FieldLabel tooltip="Valor máximo permitido de perda antes de parar.">Limite de perda ($)</FieldLabel>
                  <Input className="bg-background border-border text-foreground h-9 text-sm" placeholder="$0.00" value={limitePerda} onChange={(e) => setLimitePerda(e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <FieldLabel tooltip="Ativa o Stop Loss Blindado com os parâmetros configurados na seção de Recuperação.">
                    Stop Loss Blindado
                  </FieldLabel>
                  <div className="flex items-center gap-2">
                    <Switch checked={stopLossBlindado} onCheckedChange={setStopLossBlindado} />
                    <span className="text-xs text-muted-foreground">{stopLossBlindado ? "Ativado" : "Desativado"}</span>
                  </div>
                </div>
              </div>
            </SectionCard>

            {/* BOTÃO FINAL */}
            <div className="flex justify-center pb-4">
              <Tooltip delayDuration={200}>
                <TooltipTrigger asChild>
                  <Button
                    size="lg"
                    className="bg-primary text-primary-foreground hover:bg-primary/90 px-12 py-3 text-base font-medium"
                    onClick={handleStartAI}
                    disabled={startingAI}
                  >
                    {startingAI ? "Iniciando..." : "🤖 Iniciar IA"}
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="top" className="bg-card border-border text-foreground">
                  <p className="text-[11px]">Inicia a execução automática da estratégia.</p>
                </TooltipContent>
              </Tooltip>
            </div>

            <MarketSelector
              open={marketModalEntrada}
              onOpenChange={setMarketModalEntrada}
              selected={mercadoEntrada}
              onSelect={setMercadoEntrada}
            />
            <MarketSelector
              open={marketModalRecuperacao}
              onOpenChange={setMarketModalRecuperacao}
              selected={mercadoRecuperacao}
              onSelect={setMercadoRecuperacao}
            />
            <TradeTypeSelector
              open={tradeTypeModalEntrada}
              onOpenChange={setTradeTypeModalEntrada}
              selected={tipoEntrada}
              onSelect={setTipoEntrada}
              market={mercadoEntrada}
            />
            <TradeTypeSelector
              open={tradeTypeModalRecuperacao}
              onOpenChange={setTradeTypeModalRecuperacao}
              selected={tipoRecuperacao}
              onSelect={setTipoRecuperacao}
              market={mercadoRecuperacao}
            />
            <FilterLibrary
              open={filterModalEntrada}
              onOpenChange={(v) => { setFilterModalEntrada(v); if (!v) setEditFilterEntrada(null); }}
              context="entrada"
              activeFilters={filtrosEntrada}
              onToggleFilter={toggleFiltroEntrada}
              tradeType={tipoEntrada}
              selectedDirection={direcao}
              initialEditFilter={editFilterEntrada}
              onClearEditFilter={() => setEditFilterEntrada(null)}
              savedConfigs={filtrosEntradaConfig}
              onConfigsChange={setFiltrosEntradaConfig}
            />
            <FilterLibrary
              open={filterModalRecuperacao}
              onOpenChange={(v) => { setFilterModalRecuperacao(v); if (!v) setEditFilterRecuperacao(null); }}
              context="recuperação"
              activeFilters={filtrosRecuperacao}
              onToggleFilter={toggleFiltroRecuperacao}
              tradeType={tipoRecuperacao}
              selectedDirection={direcaoRec}
              initialEditFilter={editFilterRecuperacao}
              onClearEditFilter={() => setEditFilterRecuperacao(null)}
              savedConfigs={filtrosRecuperacaoConfig}
              onConfigsChange={setFiltrosRecuperacaoConfig}
            />
          </div>
        </div>
      </TooltipProvider>

      <Dialog open={saveDialogOpen} onOpenChange={setSaveDialogOpen}>
        <DialogContent className="sm:max-w-[400px] bg-background border-border">
          <DialogHeader>
            <DialogTitle className="text-foreground">Salvar Estratégia</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <p className="text-sm text-muted-foreground">Confirmar salvamento da estratégia:</p>
            <div className="p-3 rounded-md bg-muted/50 border border-border">
              <p className="text-sm font-medium text-foreground">{nome || "Sem nome"}</p>
              {descricao && <p className="text-xs text-muted-foreground mt-1">{descricao}</p>}
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs text-muted-foreground">Salvar como</Label>
              <Select value={saveStatus} onValueChange={(v: any) => setSaveStatus(v)}>
                <SelectTrigger className="bg-background border-border text-foreground h-9 text-sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ativa">
                    <span className="flex items-center gap-1.5">
                      <Play className="h-3 w-3 text-green-400" /> Ativa
                    </span>
                  </SelectItem>
                  <SelectItem value="rascunho">
                    <span className="flex items-center gap-1.5">
                      <Archive className="h-3 w-3 text-yellow-400" /> Rascunho
                    </span>
                  </SelectItem>
                  <SelectItem value="desativada">
                    <span className="flex items-center gap-1.5">
                      <Pause className="h-3 w-3 text-red-400" /> Desativada
                    </span>
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" size="sm" onClick={() => setSaveDialogOpen(false)}>
              Cancelar
            </Button>
            <Button
              size="sm"
              className="bg-primary text-primary-foreground"
              disabled={savingStrategy}
              onClick={handleSaveStrategy}
            >
              <Save className="h-3.5 w-3.5 mr-1" />
              {savingStrategy ? "Salvando..." : "Confirmar"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {showDerivConnect && user && (
        <DerivConnectModal
          open={true}
          userId={user.id}
          onConnected={async () => {
            setShowDerivConnect(false);
            await refreshProfile();
            await reloadAccounts();
            toast.success("Conta Deriv conectada!");
          }}
        />
      )}
    </>
  );
};

export default Index;
