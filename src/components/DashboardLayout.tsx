import { useEffect, useState } from "react";
import { SidebarProvider } from "@/components/ui/sidebar";
import { AppSidebar } from "@/components/AppSidebar";
import { Topbar } from "@/components/Topbar";
import { useAuth } from "@/hooks/useAuth";
import { DerivAccountsProvider, useDerivAccountsShared } from "@/hooks/useDerivAccountsContext";
import DerivConnectModal from "@/components/DerivConnectModal";
import { saveDerivAccounts } from "@/lib/derivAccountService";
import { supabase } from "@/lib/supabaseClient";
import { toast } from "sonner";

interface DashboardLayoutProps {
  children: React.ReactNode;
}

function DashboardLayoutInner({ children }: DashboardLayoutProps) {
  const { user, profile, refreshProfile } = useAuth();
  const { accounts, tokenExpired, reload, loading: accountsLoading } = useDerivAccountsShared();
  const [processingOAuth, setProcessingOAuth] = useState(false);
  const [oauthProcessed, setOauthProcessed] = useState(false);

  // Process OAuth callback params at the top level
  useEffect(() => {
    if (!user || processingOAuth || oauthProcessed) return;

    const params = new URLSearchParams(window.location.search);
    const oauthAccounts: Array<{ acct: string; token: string; cur: string }> = [];
    let i = 1;
    while (params.get(`acct${i}`) && params.get(`token${i}`)) {
      oauthAccounts.push({
        acct: params.get(`acct${i}`)!,
        token: params.get(`token${i}`)!,
        cur: params.get(`cur${i}`) || "USD",
      });
      i++;
    }

    if (oauthAccounts.length > 0) {
      window.history.replaceState({}, document.title, window.location.pathname);
      setProcessingOAuth(true);
      setOauthProcessed(true);

      console.info("[Deriv OAuth] callback detected", {
        userId: user.id,
        accountIds: oauthAccounts.map((account) => account.acct),
        tokenReceived: oauthAccounts.map((account) => Boolean(account.token)),
        path: `${window.location.pathname}${window.location.search}`,
      });

      (async () => {
        try {
          await saveDerivAccounts(user.id, oauthAccounts);
          const demoAcct = oauthAccounts.find((a) => a.acct.startsWith("VRTC"));
          const selected = demoAcct || oauthAccounts[0];
          const type = selected.acct.startsWith("VRTC") ? "demo" : "real";

          const { error: profileError } = await supabase
            .from("profiles")
            .update({ deriv_token: selected.token, deriv_account_type: type })
            .eq("user_id", user.id);

          if (profileError) throw profileError;

          console.info("[Deriv OAuth] accounts persisted", {
            userId: user.id,
            selectedAccountId: selected.acct,
            selectedType: type,
            accountCount: oauthAccounts.length,
          });

          toast.success("Conta Deriv conectada com sucesso!");
          await refreshProfile();
          await reload();
        } catch (err: any) {
          console.error("[Deriv OAuth] persist failed", {
            userId: user.id,
            message: err?.message || "Erro ao salvar contas OAuth",
          });
          toast.error(err.message || "Erro ao salvar contas OAuth");
        } finally {
          setProcessingOAuth(false);
        }
      })();
    }
  }, [user]);

  const noConnection = !!user && !!profile && !accountsLoading && accounts.length === 0;
  const showDerivModal = !processingOAuth && !oauthProcessed && (noConnection || (!!user && !accountsLoading && tokenExpired && accounts.length > 0));

  const handleConnected = async () => {
    await refreshProfile();
    await reload();
  };

  return (
    <SidebarProvider>
      <div className="h-screen flex w-full overflow-hidden">
        <AppSidebar />
        <div className="flex-1 flex flex-col h-screen overflow-hidden">
          <Topbar />
          <main className="flex-1 bg-background overflow-auto">
            {children}
          </main>
        </div>
      </div>

      {showDerivModal && user && (
        <DerivConnectModal
          open={true}
          userId={user.id}
          onConnected={handleConnected}
        />
      )}
    </SidebarProvider>
  );
}

export function DashboardLayout({ children }: DashboardLayoutProps) {
  return (
    <DerivAccountsProvider>
      <DashboardLayoutInner>{children}</DashboardLayoutInner>
    </DerivAccountsProvider>
  );
}
