import { useState } from "react";
import { Bell, Eye, EyeOff, ChevronDown, Wallet } from "lucide-react";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { SidebarTrigger } from "@/components/ui/sidebar";
import { useAuth } from "@/hooks/useAuth";
import { useDerivAccountsShared } from "@/hooks/useDerivAccountsContext";
import { AccountDrawer } from "@/components/AccountDrawer";
import { WorkerStatusBadge } from "@/components/WorkerStatusBadge";

export function Topbar() {
  const { profile, user } = useAuth();
  const { activeAccount, balanceHidden, toggleBalanceVisibility } = useDerivAccountsShared();
  const [drawerOpen, setDrawerOpen] = useState(false);

  const rawName = profile?.display_name || user?.email || "Usuário";
  const firstName = rawName.includes("@") ? rawName.split("@")[0].split(".")[0] : rawName.split(" ")[0];
  const userInitial = firstName.charAt(0).toUpperCase();

  const isReal = activeAccount?.account_type === "real";

  const formatBalance = (balance: number) => {
    if (balanceHidden) return "••••••";
    return balance.toLocaleString("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  };

  return (
    <>
      <header className="h-14 flex items-center justify-between px-4 bg-background border-b border-border">
        <div className="flex items-center gap-3">
          <SidebarTrigger className="text-muted-foreground hover:text-foreground" />
          <WorkerStatusBadge />
        </div>

        <div className="flex items-center gap-3">
          {/* Notification bell */}
          <button className="text-muted-foreground hover:text-foreground transition-colors p-1.5">
            <Bell className="h-[18px] w-[18px]" />
          </button>

          {/* Hide/Show balance */}
          <button
            onClick={toggleBalanceVisibility}
            className="text-muted-foreground hover:text-foreground transition-colors p-1.5"
          >
            {balanceHidden ? (
              <EyeOff className="h-[18px] w-[18px]" />
            ) : (
              <Eye className="h-[18px] w-[18px]" />
            )}
          </button>

          {/* Balance card — no hover color change */}
          {activeAccount ? (
            <button
              onClick={() => setDrawerOpen(true)}
              className={`flex items-center gap-2 h-9 px-3 rounded-full border ${
                isReal
                  ? "border-primary/30 bg-primary/5"
                  : "border-amber-500/30 bg-amber-500/5"
              }`}
            >
              <Wallet className={`h-3.5 w-3.5 ${isReal ? "text-primary" : "text-amber-400"}`} />
              <span className="text-sm font-semibold text-foreground">
                {isReal ? "$" : "Ð"} {formatBalance(activeAccount.balance)}
              </span>
              <Badge
                className={`text-[9px] px-1.5 py-0 h-4 font-bold border-0 ${
                  isReal
                    ? "bg-primary/20 text-primary"
                    : "bg-amber-500/20 text-amber-400"
                }`}
              >
                {isReal ? "REAL" : "DEMO"}
              </Badge>
              <ChevronDown className="h-3 w-3 text-muted-foreground" />
            </button>
          ) : (
            <div className="flex items-center gap-2 h-9 px-3 rounded-full border border-border bg-muted/30">
              <span className="text-xs text-muted-foreground">Sem conta</span>
            </div>
          )}

          {/* Avatar */}
          <button onClick={() => setDrawerOpen(true)} className="focus:outline-none">
            <Avatar className="h-8 w-8 ring-2 ring-border hover:ring-primary/50 transition-all cursor-pointer">
              <AvatarFallback className="bg-secondary text-foreground text-xs font-semibold">
                {userInitial}
              </AvatarFallback>
            </Avatar>
          </button>
        </div>
      </header>

      <AccountDrawer open={drawerOpen} onOpenChange={setDrawerOpen} />
    </>
  );
}
