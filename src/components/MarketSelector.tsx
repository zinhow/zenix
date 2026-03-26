import { useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { TrendingUp, Menu, Zap, BarChart3, Bitcoin, DollarSign } from "lucide-react";

const marketData = [
  {
    title: "Índices Contínuos",
    icon: TrendingUp,
    iconColor: "text-green-400",
    items: [
      "Volatility 10 (1s) Index", "Volatility 10 Index", "Volatility 100 (1s) Index",
      "Volatility 100 Index", "Volatility 15 (1s) Index", "Volatility 25 (1s) Index",
      "Volatility 25 Index", "Volatility 30 (1s) Index", "Volatility 50 (1s) Index",
      "Volatility 50 Index", "Volatility 75 (1s) Index", "Volatility 75 Index",
      "Volatility 90 (1s) Index",
    ],
  },
  {
    title: "Índices Daily Reset",
    icon: Menu,
    iconColor: "text-yellow-400",
    items: ["Bear Market Index", "Bull Market Index"],
  },
  {
    title: "Índices JUMP",
    icon: Zap,
    iconColor: "text-yellow-400",
    items: ["Jump 10 Index", "Jump 100 Index", "Jump 25 Index", "Jump 50 Index", "Jump 75 Index"],
  },
  {
    title: "Índices Crash/Boom",
    icon: BarChart3,
    iconColor: "text-blue-400",
    items: [
      "Boom 1000 Index", "Boom 300 Index", "Boom 500 Index", "Boom 600 Index", "Boom 900 Index",
      "Crash 1000 Index", "Crash 300 Index", "Crash 500 Index", "Crash 600 Index", "Crash 900 Index",
    ],
  },
  {
    title: "Criptomoedas",
    icon: Bitcoin,
    iconColor: "text-orange-400",
    items: [
      "BTC/USD", "ETH/USD", "LTC/USD", "XRP/USD", "BCH/USD",
      "ADA/USD", "SOL/USD", "DOT/USD", "DOGE/USD", "LINK/USD",
    ],
  },
  {
    title: "Forex Majors",
    icon: DollarSign,
    iconColor: "text-green-400",
    items: [
      "AUD/USD", "EUR/GBP", "EUR/JPY", "EUR/USD", "GBP/JPY",
      "GBP/USD", "NZD/USD", "USD/CAD", "USD/CHF", "USD/JPY",
    ],
  },
];

interface MarketSelectorProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  selected: string;
  onSelect: (market: string) => void;
}

const MarketSelector = ({ open, onOpenChange, selected, onSelect }: MarketSelectorProps) => {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="bg-card border-border max-w-3xl max-h-[85vh] overflow-y-auto p-0">
        <DialogHeader className="p-4 pb-2">
          <DialogTitle className="text-foreground text-base font-semibold">Selecionar Mercado</DialogTitle>
        </DialogHeader>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 p-4 pt-0">
          {marketData.map((category) => {
            const Icon = category.icon;
            return (
              <div key={category.title} className="bg-background border border-border rounded-lg p-3">
                <div className="flex items-center gap-2 mb-3">
                  <Icon className={`h-4 w-4 ${category.iconColor}`} />
                  <h3 className="text-xs font-semibold text-foreground">{category.title}</h3>
                </div>
                <div className="space-y-0.5">
                  {category.items.map((item) => (
                    <button
                      key={item}
                      onClick={() => {
                        onSelect(item);
                        onOpenChange(false);
                      }}
                      className={`w-full text-left px-2 py-1.5 rounded text-xs transition-colors ${
                        selected === item
                          ? "bg-primary/20 text-primary border-l-2 border-primary"
                          : "text-muted-foreground hover:text-foreground hover:bg-muted/50"
                      }`}
                    >
                      {item}
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default MarketSelector;
