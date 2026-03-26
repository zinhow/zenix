import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Separator } from "@/components/ui/separator";
import { ScrollArea } from "@/components/ui/scroll-area";
import { useAuth } from "@/hooks/useAuth";
import { useDerivAccountsShared } from "@/hooks/useDerivAccountsContext";
import { LogOut, RefreshCw, DollarSign, ChevronRight, Wallet } from "lucide-react";

interface AccountDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function AccountDrawer({ open, onOpenChange }: AccountDrawerProps) {
  const { profile, signOut } = useAuth();
  const {
    accounts,
    activeAccount,
    balanceHidden,
    switchAccount,
    switchToType,
    topUpDemo,
    disconnect,
  } = useDerivAccountsShared();

  const { user } = useAuth();
  const rawName = profile?.display_name || user?.email || "Usuário";
  const firstName = rawName.includes("@") ? rawName.split("@")[0].split(".")[0] : rawName.split(" ")[0];
  const capitalizedName = firstName.charAt(0).toUpperCase() + firstName.slice(1);
  const userInitial = firstName.charAt(0).toUpperCase();
  const isReal = activeAccount?.account_type === "real";

  const formatBalance = (balance: number, accType?: string) => {
    if (balanceHidden) return "••••••";
    const symbol = accType === "real" ? "$" : "Ð";
    return `${symbol} ${balance.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="w-[360px] sm:w-[400px] bg-card border-border p-0 flex flex-col"
      >
        <SheetHeader className="px-6 pt-6 pb-4">
          <SheetTitle className="text-xs font-medium text-muted-foreground tracking-wider">
            MINHA CONTA
          </SheetTitle>
        </SheetHeader>

        <ScrollArea className="flex-1 px-6">
          <div className="space-y-6 pb-6">
            {/* User Info — first name only */}
            <div className="flex items-center gap-3">
              <Avatar className="h-14 w-14">
                <AvatarFallback className="bg-secondary text-foreground text-lg font-semibold">
                  {userInitial}
                </AvatarFallback>
              </Avatar>
              <div>
                <p className="text-base font-semibold text-foreground">{capitalizedName}</p>
                <p className="text-xs text-primary">Plano Gratuito</p>
              </div>
            </div>

            <Separator className="bg-border" />

            {/* Account Balance */}
            <div>
              <p className="text-xs text-muted-foreground mb-2 tracking-wider">SALDO DA CONTA</p>
              {activeAccount ? (
                <div className="rounded-lg border border-border bg-background p-4">
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-xs text-muted-foreground">
                      Conta {isReal ? "Real" : "Demo"}
                    </span>
                    <Badge
                      className={`text-[10px] px-2 py-0 h-5 font-semibold ${
                        isReal
                          ? "bg-primary/20 text-primary border-primary/30"
                          : "bg-amber-500/20 text-amber-400 border-amber-500/30"
                      }`}
                      variant="outline"
                    >
                      {isReal ? "REAL" : "DEMO"}
                    </Badge>
                  </div>
                  <p className={`text-xl font-bold ${isReal ? "text-primary" : "text-amber-400"}`}>
                    {formatBalance(activeAccount.balance, activeAccount.account_type)}
                  </p>
                </div>
              ) : (
                <div className="rounded-lg border border-dashed border-border p-4 text-center">
                  <p className="text-xs text-muted-foreground">Nenhuma conta ativa</p>
                </div>
              )}
            </div>

            {/* Account Type Toggle */}
            {accounts.length > 0 && (
              <div className="grid grid-cols-2 gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => switchToType("real")}
                  className={`h-10 text-xs font-medium ${
                    isReal && activeAccount
                      ? "bg-primary/10 border-primary/50 text-primary"
                      : "border-border text-muted-foreground hover:text-foreground"
                  }`}
                >
                  Conta Real
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => switchToType("demo")}
                  className={`h-10 text-xs font-medium ${
                    !isReal && !!activeAccount
                      ? "bg-amber-500/10 border-amber-500/50 text-amber-400"
                      : "border-border text-muted-foreground hover:text-foreground"
                  }`}
                >
                  Conta Demo
                </Button>
              </div>
            )}

            {/* Actions */}
            <div className="space-y-2">
              {activeAccount?.account_type === "demo" && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={topUpDemo}
                  className="w-full h-10 border-border text-muted-foreground hover:text-foreground gap-2"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Recarregar saldo demo
                </Button>
              )}
              <Button
                size="sm"
                className="w-full h-10 bg-primary text-primary-foreground hover:bg-primary/90 gap-2"
                onClick={() => window.open("https://app.deriv.com/cashier/deposit", "_blank")}
              >
                <DollarSign className="h-3.5 w-3.5" />
                Depositar na conta real
              </Button>
            </div>

            <Separator className="bg-border" />

            {/* My Accounts — show currency */}
            <div>
              <div className="flex items-center gap-2 mb-3">
                <Wallet className="h-4 w-4 text-muted-foreground" />
                <span className="text-sm font-medium text-foreground">Minhas contas</span>
              </div>
              <div className="space-y-2">
                {accounts.map((account) => {
                  const accIsReal = account.account_type === "real";
                  return (
                    <button
                      key={account.account_id}
                      onClick={() => switchAccount(account.account_id)}
                      className={`w-full flex items-center gap-3 rounded-lg border p-3 transition-colors text-left ${
                        account.is_active
                          ? accIsReal
                            ? "border-primary/30 bg-primary/5"
                            : "border-amber-500/30 bg-amber-500/5"
                          : "border-border bg-background hover:bg-muted/30"
                      }`}
                    >
                      <div
                        className={`h-8 w-8 rounded-md flex items-center justify-center ${
                          accIsReal ? "bg-primary/20" : "bg-amber-500/20"
                        }`}
                      >
                        <Wallet className={`h-4 w-4 ${accIsReal ? "text-primary" : "text-amber-400"}`} />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <p className="text-xs text-muted-foreground">{account.account_id}</p>
                          <span className="text-[10px] text-muted-foreground/60 font-medium">{account.currency}</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <Badge
                            className={`text-[9px] px-1.5 py-0 h-4 font-semibold ${
                              accIsReal
                                ? "bg-primary/20 text-primary border-primary/30"
                                : "bg-amber-500/20 text-amber-400 border-amber-500/30"
                            }`}
                            variant="outline"
                          >
                            {accIsReal ? "REAL" : "DEMO"}
                          </Badge>
                          <span className="text-sm font-medium text-foreground">
                            {formatBalance(account.balance, account.account_type)}
                          </span>
                        </div>
                      </div>
                      <ChevronRight className="h-4 w-4 text-muted-foreground shrink-0" />
                    </button>
                  );
                })}
              </div>
            </div>

            <Separator className="bg-border" />

            {/* Disconnect */}
            <Button
              variant="ghost"
              size="sm"
              onClick={disconnect}
              className="w-full h-10 text-destructive hover:text-destructive hover:bg-destructive/10 gap-2"
            >
              <LogOut className="h-4 w-4" />
              Sair da corretora
            </Button>
          </div>
        </ScrollArea>
      </SheetContent>
    </Sheet>
  );
}
