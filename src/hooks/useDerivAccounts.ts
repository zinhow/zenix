import { useState, useEffect, useCallback } from "react";
import { useAuth } from "@/hooks/useAuth";
import {
  DerivAccount,
  fetchUserAccounts,
  setActiveAccount,
  refreshAllBalances,
  topUpDemoBalance,
  disconnectDeriv,
  refreshAccountBalance,
  validateDerivToken,
} from "@/lib/derivAccountService";
import { toast } from "sonner";

export function useDerivAccounts() {
  const { user, profile, refreshProfile } = useAuth();
  const [accounts, setAccounts] = useState<DerivAccount[]>([]);
  const [activeAccount, setActiveAccountState] = useState<DerivAccount | null>(null);
  const [loading, setLoading] = useState(true);
  const [balanceHidden, setBalanceHidden] = useState(() => {
    try {
      return localStorage.getItem("zenix_balance_hidden") === "true";
    } catch {
      return false;
    }
  });
  const [tokenExpired, setTokenExpired] = useState(false);

  const loadAccounts = useCallback(async () => {
    if (!user) return;
    try {
      const accts = await fetchUserAccounts(user.id);
      setAccounts(accts);
      let active = accts.find((a) => a.is_active) || null;

      // Auto-activate first account if none is active
      if (!active && accts.length > 0) {
        try {
          await setActiveAccount(user.id, accts[0].account_id);
          active = { ...accts[0], is_active: true };
          // Update local list
          setAccounts(accts.map((a, i) => i === 0 ? { ...a, is_active: true } : a));
        } catch (e) {
          console.error("Erro ao auto-ativar conta:", e);
        }
      }

      setActiveAccountState(active);

      // Validate active account token on load
      if (active) {
        const validation = await validateDerivToken(active.token);
        if (!validation.valid) {
          setTokenExpired(true);
          toast.error("Sessão da corretora expirada. Reconecte sua conta.");
        } else {
          setTokenExpired(false);
          // Update balance from validation
          if (validation.balance !== undefined) {
            setActiveAccountState((prev) =>
              prev ? { ...prev, balance: validation.balance! } : prev
            );
          }
        }
      }
    } catch (e) {
      console.error("Erro ao carregar contas:", e);
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    loadAccounts();
  }, [loadAccounts]);

  const switchAccount = useCallback(
    async (accountId: string) => {
      if (!user) return;
      try {
        await setActiveAccount(user.id, accountId);
        await refreshProfile();
        await loadAccounts();
        toast.success("Conta alterada com sucesso");
      } catch (e: any) {
        toast.error(e.message || "Erro ao trocar conta");
      }
    },
    [user, loadAccounts, refreshProfile]
  );

  const switchToType = useCallback(
    async (type: "demo" | "real") => {
      const target = accounts.find((a) => a.account_type === type);
      if (target) {
        await switchAccount(target.account_id);
      } else {
        toast.error(`Nenhuma conta ${type} encontrada`);
      }
    },
    [accounts, switchAccount]
  );

  const refreshBalances = useCallback(async () => {
    if (!user) return;
    try {
      await refreshAllBalances(user.id);
      await loadAccounts();
    } catch (e) {
      console.error("Erro ao atualizar saldos:", e);
    }
  }, [user, loadAccounts]);

  const topUpDemo = useCallback(async () => {
    if (!activeAccount || activeAccount.account_type !== "demo") return;
    try {
      const success = await topUpDemoBalance(activeAccount.token);
      if (success) {
        toast.success("Saldo demo recarregado!");
        await refreshAccountBalance(user!.id, activeAccount.account_id);
        await loadAccounts();
      } else {
        toast.error("Não foi possível recarregar o saldo demo");
      }
    } catch {
      toast.error("Erro ao recarregar saldo demo");
    }
  }, [activeAccount, user, loadAccounts]);

  const disconnect = useCallback(async () => {
    if (!user) return;
    try {
      await disconnectDeriv(user.id);
      await refreshProfile();
      setAccounts([]);
      setActiveAccountState(null);
      setTokenExpired(false);
      toast.success("Desconectado da corretora");
    } catch (e: any) {
      toast.error(e.message || "Erro ao desconectar");
    }
  }, [user, refreshProfile]);

  const toggleBalanceVisibility = useCallback(() => {
    setBalanceHidden((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("zenix_balance_hidden", String(next));
      } catch { /* ignore */ }
      return next;
    });
  }, []);

  return {
    accounts,
    activeAccount,
    loading,
    balanceHidden,
    tokenExpired,
    switchAccount,
    switchToType,
    refreshBalances,
    topUpDemo,
    disconnect,
    toggleBalanceVisibility,
    reload: loadAccounts,
  };
}
