import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Hash, TrendingUp, Target, Shield, Zap, Lock } from "lucide-react";
import { getAllowedTradeTypes } from "@/lib/derivConfig";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";

const tradeTypePt: Record<string, string> = {
  "Over / Under": "Acima / Abaixo",
  "Matches / Differs": "Combina / Difere",
  "Even / Odd": "Par / Ímpar",
  "Rise/Fall Equal": "Sobe/Desce Igual",
  "Rise / Fall": "Sobe / Desce",
  "Reset Call / Put": "Reinício Compra / Venda",
  "High / Low Ticks": "Tick Alto / Baixo",
  "High / Low": "Alto / Baixo",
  "Touch / No Touch": "Toca / Não Toca",
  "Ends In / Ends Out": "Termina Dentro / Fora",
  "Ends In / Ends Out (Expiry)": "Termina Dentro / Fora (Expiração)",
  "Multipliers": "Multiplicadores",
  "Accumulators": "Acumuladores",
};

const tradeTypeData = [
  {
    title: "Digits",
    icon: Hash,
    iconColor: "text-green-400",
    items: ["Over / Under", "Matches / Differs", "Even / Odd"],
  },
  {
    title: "Rise / Fall",
    icon: TrendingUp,
    iconColor: "text-green-400",
    items: ["Rise/Fall Equal", "Rise / Fall", "Reset Call / Put", "High / Low Ticks", "High / Low"],
  },
  {
    title: "One Barrier",
    icon: Target,
    iconColor: "text-green-400",
    items: ["Touch / No Touch"],
  },
  {
    title: "Two Barriers",
    icon: Shield,
    iconColor: "text-green-400",
    items: ["Ends In / Ends Out", "Ends In / Ends Out (Expiry)"],
  },
  {
    title: "No Expiry",
    icon: Zap,
    iconColor: "text-green-400",
    items: ["Multipliers", "Accumulators"],
  },
];

interface TradeTypeSelectorProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  selected: string;
  onSelect: (type: string) => void;
  market?: string;
}

const TradeTypeSelector = ({ open, onOpenChange, selected, onSelect, market }: TradeTypeSelectorProps) => {
  const allowedTypes = market ? getAllowedTradeTypes(market) : null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="bg-card border-border max-w-3xl max-h-[85vh] overflow-y-auto p-0">
        <DialogHeader className="p-4 pb-2">
          <DialogTitle className="text-foreground text-base font-semibold">Selecionar Tipo de Negociação</DialogTitle>
          {market && (
            <p className="text-[11px] text-muted-foreground mt-1">
              Mercado: <span className="text-foreground font-medium">{market}</span> — apenas tipos compatíveis estão habilitados.
            </p>
          )}
        </DialogHeader>
        <TooltipProvider delayDuration={200}>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 p-4 pt-0">
            {tradeTypeData.map((category) => {
              const Icon = category.icon;
              const anyEnabled = allowedTypes === null || category.items.some(i => allowedTypes.includes(i));
              return (
                <div
                  key={category.title}
                  className={`bg-background border border-border rounded-lg p-3 ${!anyEnabled ? "opacity-40" : ""}`}
                >
                  <div className="flex items-center gap-2 mb-3">
                    <div className="p-1.5 rounded-md bg-primary/20">
                      <Icon className={`h-4 w-4 ${category.iconColor}`} />
                    </div>
                    <h3 className="text-xs font-semibold text-foreground">{category.title}</h3>
                    {!anyEnabled && <Lock className="h-3 w-3 text-muted-foreground" />}
                  </div>
                  <div className="space-y-0.5">
                    {category.items.map((item) => {
                      const isAllowed = allowedTypes === null || allowedTypes.includes(item);
                      return isAllowed ? (
                        <button
                          key={item}
                          onClick={() => {
                            onSelect(item);
                            onOpenChange(false);
                          }}
                          className={`w-full text-left px-2 py-1.5 rounded transition-colors ${
                            selected === item
                              ? "bg-primary/20 text-primary border-l-2 border-primary"
                              : "text-muted-foreground hover:text-foreground hover:bg-muted/50"
                          }`}
                        >
                          <span className="text-xs block leading-tight">{item}</span>
                          {tradeTypePt[item] && (
                            <span className="text-[10px] block text-muted-foreground/60 leading-tight">{tradeTypePt[item]}</span>
                          )}
                        </button>
                      ) : (
                        <Tooltip key={item}>
                          <TooltipTrigger asChild>
                            <div className="w-full text-left px-2 py-1.5 rounded text-muted-foreground/40 cursor-not-allowed flex items-center justify-between">
                              <div>
                                <span className="text-xs block leading-tight">{item}</span>
                                {tradeTypePt[item] && (
                                  <span className="text-[10px] block leading-tight">{tradeTypePt[item]}</span>
                                )}
                              </div>
                              <Lock className="h-2.5 w-2.5" />
                            </div>
                          </TooltipTrigger>
                          <TooltipContent side="right" className="text-xs bg-popover border-border">
                            Não disponível para {market}
                          </TooltipContent>
                        </Tooltip>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </TooltipProvider>
      </DialogContent>
    </Dialog>
  );
};

export default TradeTypeSelector;
