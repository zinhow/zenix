import { useState, useEffect } from "react";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Label } from "@/components/ui/label";
import { HoverCard, HoverCardTrigger, HoverCardContent } from "@/components/ui/hover-card";
import FilterConfigModal, { type FilterConfigData } from "@/components/FilterConfigModal";
import {
  filterRegistry, filterCategories, categoryIconMap, compatibilityLabel,
  getAIRecommendedFilters, isFilterCompatible, getTradeTypeCategory,
  type FilterDef,
} from "@/lib/filterRegistry";
import {
  Hash, ChevronUp, ChevronDown, Settings2, GripVertical,
  X, Search, Sparkles, Bot, Info, CheckCircle, AlertTriangle, Wand2,
} from "lucide-react";

// Re-export for Index.tsx compatibility
export const allFilters = filterRegistry.map((f) => ({
  id: f.id, code: f.code, name: f.name, icon: f.icon, category: f.category,
}));

interface FilterLibraryProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  context: "entrada" | "recuperação";
  activeFilters: string[];
  onToggleFilter: (filterId: string) => void;
  tradeType: string;
  selectedDirection?: string;
  initialEditFilter?: string | null;
  onClearEditFilter?: () => void;
  savedConfigs?: Record<string, any>;
  onConfigsChange?: (configs: Record<string, any>) => void;
}

const defaultFilterConfig: FilterConfigData = {
  digitoAlvo: "", janelaAnalise: "", operador: "", frequencia: "", decisaoCompra: "", mode: "normal",
};

const FilterLibrary = ({ open, onOpenChange, context, activeFilters, onToggleFilter, tradeType, selectedDirection, initialEditFilter, onClearEditFilter, savedConfigs, onConfigsChange }: FilterLibraryProps) => {
  const [search, setSearch] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("Todos");
  const [collapsedCategories, setCollapsedCategories] = useState<string[]>([]);
  const [filterConfigs, setFilterConfigs] = useState<Record<string, FilterConfigData>>({});
  const [configModalFilter, setConfigModalFilter] = useState<string | null>(null);
  const [aiApplied, setAiApplied] = useState(false);

  // Rehydrate configs from parent when modal opens or savedConfigs changes
  useEffect(() => {
    if (savedConfigs && Object.keys(savedConfigs).length > 0) {
      setFilterConfigs((prev) => {
        const merged = { ...prev };
        for (const [filterId, cfg] of Object.entries(savedConfigs)) {
          if (!merged[filterId]) {
            merged[filterId] = cfg as FilterConfigData;
          }
        }
        return merged;
      });
    }
  }, [savedConfigs, open]);

  // Handle initialEditFilter - open config modal for that filter when library opens
  useEffect(() => {
    if (open && initialEditFilter) {
      setConfigModalFilter(initialEditFilter);
      onClearEditFilter?.();
    }
  }, [open, initialEditFilter]);

  const handleAIRecommend = () => {
    const rec = getAIRecommendedFilters(tradeType);
    // Add recommended filters that aren't already active
    rec.filterIds.forEach((id) => {
      if (!activeFilters.includes(id)) {
        onToggleFilter(id);
      }
    });
    setAiApplied(true);
    setTimeout(() => setAiApplied(false), 3000);
  };

  const toggleCollapse = (cat: string) => {
    setCollapsedCategories((prev) =>
      prev.includes(cat) ? prev.filter((c) => c !== cat) : [...prev, cat]
    );
  };

  const getFilterConfig = (filterId: string): FilterConfigData => {
    const saved = filterConfigs[filterId];
    if (saved) return saved;
    // Inherit direction from main/recovery analysis if set
    return { ...defaultFilterConfig, decisaoCompra: selectedDirection || "" };
  };

  const handleSaveConfig = (filterId: string, config: FilterConfigData) => {
    const updated = { ...filterConfigs, [filterId]: config };
    setFilterConfigs(updated);
    onConfigsChange?.(updated);
  };

  const normalize = (s: string) => s.toLowerCase().replace(/[-\s]/g, "");
  const filtered = filterRegistry.filter((f) => {
    const q = normalize(search);
    const matchSearch = !q || normalize(f.name).includes(q) || normalize(f.code).includes(q) || normalize(f.id).includes(q);
    const matchCategory = selectedCategory === "Todos" || f.category === selectedCategory;
    return matchSearch && matchCategory;
  });

  const groupedFilters = filtered.reduce<Record<string, FilterDef[]>>((acc, f) => {
    if (!acc[f.category]) acc[f.category] = [];
    acc[f.category].push(f);
    return acc;
  }, {});

  const activeFilterObjects = filterRegistry.filter((f) => activeFilters.includes(f.id));
  const configModalFilterObj = configModalFilter ? filterRegistry.find((f) => f.id === configModalFilter) : null;

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="bg-card border-border max-w-5xl h-[85vh] p-0 flex flex-col gap-0 [&>button]:hidden">
          {/* Header */}
          <div className="flex items-center justify-between px-5 py-3 border-b border-border">
            <div className="flex items-center gap-3">
              <Hash className="h-5 w-5 text-primary" />
              <h2 className="text-sm font-semibold text-foreground">Biblioteca de Filtros</h2>
              <Badge variant="outline" className="text-[10px] border-primary text-primary px-2 py-0.5">
                {context === "entrada" ? "ENTRADA PRINCIPAL" : "RECUPERAÇÃO"}
              </Badge>
              <Badge variant="outline" className="text-[10px] border-muted-foreground text-muted-foreground px-2 py-0.5">
                {filterRegistry.length} filtros
              </Badge>
            </div>
            <div className="flex items-center gap-3">
              <span className="text-xs text-muted-foreground">{activeFilters.length} filtro{activeFilters.length !== 1 ? "s" : ""} ativo{activeFilters.length !== 1 ? "s" : ""}</span>
              <Button size="sm" className="bg-primary text-primary-foreground hover:bg-primary/90 h-8 px-4 text-xs" onClick={() => onOpenChange(false)}>
                Concluir
              </Button>
              <button onClick={() => onOpenChange(false)} className="text-muted-foreground hover:text-foreground">
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Subtitle */}
          <div className="px-5 pt-3 pb-1">
            <p className="text-xs text-muted-foreground">
              Selecione e configure os filtros para a lógica de {context === "entrada" ? "entrada principal" : "recuperação"}. Passe o mouse sobre um filtro para ver detalhes.
            </p>
          </div>

          {/* Search */}
          <div className="px-5 py-2">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
              <Input
                placeholder="Buscar filtro por nome ou código..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="bg-background border-border text-foreground h-9 text-sm pl-9"
              />
            </div>
          </div>

          {/* Category tabs */}
          <div className="px-5 py-2 flex flex-wrap gap-1.5">
            {filterCategories.map((cat) => (
              <Button
                key={cat}
                variant={selectedCategory === cat ? "default" : "outline"}
                size="sm"
                onClick={() => setSelectedCategory(cat)}
                className={`h-7 text-xs px-3 ${
                  selectedCategory === cat
                    ? "bg-primary text-primary-foreground"
                    : "border-border text-muted-foreground hover:text-foreground"
                }`}
              >
                {cat}
              </Button>
            ))}
            <div className="border-l border-border mx-1" />
            <Button
              size="sm"
              onClick={handleAIRecommend}
              className={`h-7 text-xs px-4 gap-1.5 ${
                aiApplied
                  ? "bg-green-500/20 text-green-400 border border-green-500/40"
                  : "bg-primary/10 text-primary border border-primary/30 hover:bg-primary/20"
              }`}
            >
              <Wand2 className="h-3 w-3" />
              {aiApplied ? "✓ Filtros aplicados!" : "🤖 Sugestão IA"}
            </Button>
          </div>

          {/* AI recommendation banner */}
          {aiApplied && (
            <div className="px-5 pb-1">
              <div className="flex items-start gap-2 bg-primary/10 border border-primary/20 rounded-lg px-4 py-2.5">
                <Sparkles className="h-3.5 w-3.5 text-primary mt-0.5 shrink-0" />
                <p className="text-[11px] text-foreground">
                  {getAIRecommendedFilters(tradeType).reason}
                </p>
              </div>
            </div>
          )}

          {/* Content area */}
          <div className="flex flex-1 overflow-hidden border-t border-border mt-1">
            {/* Filter list */}
            <ScrollArea className="flex-1 p-4">
              <div className="space-y-3">
                {Object.entries(groupedFilters).map(([category, filters]) => {
                  const CatIcon = categoryIconMap[category] || Hash;
                  const isCollapsed = collapsedCategories.includes(category);
                  return (
                    <div key={category} className="bg-background border border-border rounded-lg overflow-hidden">
                      <button
                        onClick={() => toggleCollapse(category)}
                        className="w-full flex items-center justify-between px-4 py-2.5 hover:bg-muted/30 transition-colors"
                      >
                        <div className="flex items-center gap-2">
                          <CatIcon className="h-4 w-4 text-primary" />
                          <span className="text-xs font-semibold text-foreground">{category}</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="text-[10px] text-muted-foreground">{filters.length} filtro{filters.length !== 1 ? "s" : ""}</span>
                          {isCollapsed ? <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" /> : <ChevronUp className="h-3.5 w-3.5 text-muted-foreground" />}
                        </div>
                      </button>
                      {!isCollapsed && (
                        <div className="border-t border-border">
                          {filters.map((filter) => {
                            const Icon = filter.icon;
                            const isActive = activeFilters.includes(filter.id);
                            const compatible = isFilterCompatible(filter, tradeType);
                            const cfg = getFilterConfig(filter.id);
                            const hasConfig = cfg.decisaoCompra || cfg.operador || cfg.digitoAlvo || cfg.janelaAnalise;
                            return (
                              <HoverCard key={filter.id} openDelay={200} closeDelay={100}>
                                <HoverCardTrigger asChild>
                                  <div className={`flex items-center justify-between px-4 py-2.5 border-b border-border last:border-b-0 transition-colors cursor-default ${
                                    !compatible ? "opacity-40 pointer-events-none" : "hover:bg-muted/20"
                                  }`}>
                                    <div className="flex items-center gap-3">
                                      <div className="p-1.5 rounded-md bg-muted/30">
                                        <Icon className="h-3.5 w-3.5 text-muted-foreground" />
                                      </div>
                                      <div>
                                        <span className="text-xs font-medium text-foreground">{filter.name}</span>
                                        {!compatible && (
                                          <p className="text-[9px] text-destructive mt-0.5">Incompatível com {tradeType}</p>
                                        )}
                                        {compatible && isActive && hasConfig && (
                                          <p className="text-[9px] text-primary/70 mt-0.5">Configurado</p>
                                        )}
                                      </div>
                                      <Badge variant="outline" className="text-[9px] border-border text-muted-foreground px-1.5 py-0">{filter.code}</Badge>
                                    </div>
                                    {compatible && (
                                      <div className="flex items-center gap-2">
                                        {isActive && (
                                          <button onClick={() => setConfigModalFilter(filter.id)}>
                                            <Settings2 className="h-3.5 w-3.5 text-muted-foreground cursor-pointer hover:text-primary transition-colors" />
                                          </button>
                                        )}
                                        {isActive ? (
                                          <Button
                                            variant="outline"
                                            size="sm"
                                            onClick={() => onToggleFilter(filter.id)}
                                            className="h-7 text-[10px] px-3 border-destructive/40 text-destructive hover:bg-destructive/10 hover:text-destructive"
                                          >
                                            ✕ Remover
                                          </Button>
                                        ) : (
                                          <Button
                                            variant="outline"
                                            size="sm"
                                            onClick={() => onToggleFilter(filter.id)}
                                            className="h-7 text-[10px] px-3 border-border text-muted-foreground hover:text-foreground"
                                          >
                                            Adicionar
                                          </Button>
                                        )}
                                      </div>
                                    )}
                                  </div>
                                </HoverCardTrigger>
                                <HoverCardContent side="right" align="start" className="w-80 bg-card border-border p-0">
                                  <div className="p-4 space-y-3">
                                    <div className="flex items-center gap-2">
                                      <Icon className="h-4 w-4 text-primary" />
                                      <span className="text-xs font-semibold text-foreground">{filter.name}</span>
                                      <Badge variant="outline" className="text-[9px] border-primary text-primary px-1.5 py-0">{filter.code}</Badge>
                                    </div>

                                    <div className="space-y-2">
                                      <div>
                                        <p className="text-[10px] font-semibold text-primary mb-0.5">🔹 O que faz</p>
                                        <p className="text-[11px] text-muted-foreground">{filter.hover.oqueFaz}</p>
                                      </div>
                                      <div>
                                        <p className="text-[10px] font-semibold text-primary mb-0.5">🔹 Quando usar</p>
                                        <p className="text-[11px] text-muted-foreground">{filter.hover.quandoUsar}</p>
                                      </div>
                                      <div>
                                        <p className="text-[10px] font-semibold text-primary mb-0.5">🔹 Recomendado para (DERIV)</p>
                                        <div className="space-y-0.5">
                                          {filter.hover.recomendadoPara.map((rec, i) => (
                                            <p key={i} className="text-[11px] text-muted-foreground">• {rec}</p>
                                          ))}
                                        </div>
                                      </div>
                                      <div className="pt-1 border-t border-border">
                                        <p className="text-[10px] font-semibold text-muted-foreground mb-0.5">🔹 Compatibilidade</p>
                                        <p className="text-[11px] text-foreground">{compatibilityLabel(filter.hover.compatibilidade)}</p>
                                      </div>
                                    </div>
                                  </div>
                                </HoverCardContent>
                              </HoverCard>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
                {Object.keys(groupedFilters).length === 0 && (
                  <p className="text-xs text-muted-foreground text-center py-8">Nenhum filtro encontrado</p>
                )}
              </div>
            </ScrollArea>

            {/* Active filters sidebar */}
            <div className="w-64 border-l border-border bg-background p-3 flex flex-col">
              <div className="mb-2">
                <h3 className="text-[10px] font-semibold text-muted-foreground tracking-wider">⊙ FILTROS ATIVOS</h3>
                <p className="text-[10px] text-muted-foreground mt-0.5">{activeFilters.length} filtro{activeFilters.length !== 1 ? "s" : ""} selecionado{activeFilters.length !== 1 ? "s" : ""}</p>
              </div>
              <ScrollArea className="flex-1">
                <div className="space-y-1">
                  {activeFilterObjects.map((filter) => {
                    const Icon = filter.icon;
                    const cfg = getFilterConfig(filter.id);
                    const hasConfig = cfg.decisaoCompra || cfg.operador || cfg.digitoAlvo || cfg.janelaAnalise;
                    return (
                      <div
                        key={filter.id}
                        className="flex items-center gap-2 p-2 rounded-md bg-primary/5 border border-primary/20 cursor-pointer hover:bg-primary/10 transition-colors"
                        onClick={() => setConfigModalFilter(filter.id)}
                      >
                        <GripVertical className="h-3 w-3 text-muted-foreground/50 cursor-grab" />
                        <Icon className="h-3.5 w-3.5 text-primary" />
                        <div className="flex-1 min-w-0">
                          <p className="text-[10px] font-medium text-foreground truncate">{filter.name}</p>
                          <p className="text-[9px] text-muted-foreground">{filter.code}</p>
                          {hasConfig && (
                            <p className="text-[9px] text-primary/70 mt-0.5">✓ Configurado</p>
                          )}
                        </div>
                      </div>
                    );
                  })}
                  {activeFilters.length === 0 && (
                    <p className="text-[10px] text-muted-foreground text-center py-4">Nenhum filtro ativo</p>
                  )}
                </div>
              </ScrollArea>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Filter Config Modal */}
      {configModalFilterObj && (
        <FilterConfigModal
          open={!!configModalFilter}
          onOpenChange={(v) => { if (!v) setConfigModalFilter(null); }}
          filterId={configModalFilterObj.id}
          filterName={configModalFilterObj.name}
          filterIcon={configModalFilterObj.icon}
          tradeType={tradeType}
          config={getFilterConfig(configModalFilterObj.id)}
          onSave={(cfg) => handleSaveConfig(configModalFilterObj.id, cfg)}
        />
      )}
    </>
  );
};

export default FilterLibrary;
