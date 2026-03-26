import { supabase } from "@/lib/supabaseClient";

const DERIV_APP_ID = "66294";
const DERIV_WS_URL = `wss://ws.derivws.com/websockets/v3?app_id=${DERIV_APP_ID}`;

export interface DerivAccount {
  id: string;
  user_id: string;
  account_id: string;
  token: string;
  currency: string;
  account_type: "demo" | "real";
  balance: number;
  is_active: boolean;
  display_name: string | null;
}

function derivWsCall(token: string, payload: any): Promise<any> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(DERIV_WS_URL);
    const timeout = setTimeout(() => { ws.close(); reject(new Error("Timeout")); }, 15000);

    let authorized = false;

    ws.onopen = () => {
      ws.send(JSON.stringify({ authorize: token }));
    };

    ws.onmessage = (event) => {
      const data = JSON.parse(event.data);
      if (data.error) {
        clearTimeout(timeout);
        ws.close();
        reject(data.error);
        return;
      }
      if (data.authorize && !authorized) {
        authorized = true;
        if (payload) {
          ws.send(JSON.stringify(payload));
        } else {
          clearTimeout(timeout);
          ws.close();
          resolve(data);
        }
        return;
      }
      clearTimeout(timeout);
      ws.close();
      resolve(data);
    };

    ws.onerror = () => { clearTimeout(timeout); ws.close(); reject(new Error("WebSocket error")); };
  });
}

export async function validateDerivToken(token: string): Promise<{ valid: boolean; loginid?: string; balance?: number; currency?: string }> {
  try {
    const data = await derivWsCall(token, null);
    if (data.authorize) {
      return {
        valid: true,
        loginid: data.authorize.loginid,
        balance: data.authorize.balance,
        currency: data.authorize.currency,
      };
    }
    return { valid: false };
  } catch {
    return { valid: false };
  }
}

export async function fetchDerivBalance(token: string): Promise<{ balance: number; currency: string }> {
  const data = await derivWsCall(token, { balance: 1 });
  return { balance: data.balance.balance, currency: data.balance.currency };
}

export async function topUpDemoBalance(token: string): Promise<boolean> {
  try {
    const data = await derivWsCall(token, { topup_virtual: 1 });
    return !!data.topup_virtual;
  } catch {
    return false;
  }
}

export async function fetchUserAccounts(userId: string): Promise<DerivAccount[]> {
  const { data, error } = await supabase
    .from("deriv_accounts")
    .select("*")
    .eq("user_id", userId)
    .order("account_type", { ascending: true });

  if (error) throw error;
  return (data || []) as unknown as DerivAccount[];
}

export async function getActiveAccount(userId: string): Promise<DerivAccount | null> {
  const { data } = await supabase
    .from("deriv_accounts")
    .select("*")
    .eq("user_id", userId)
    .eq("is_active", true)
    .single();

  return data as unknown as DerivAccount | null;
}

export async function setActiveAccount(userId: string, accountId: string): Promise<void> {
  const { error: deactivateError } = await supabase
    .from("deriv_accounts")
    .update({ is_active: false })
    .eq("user_id", userId);

  if (deactivateError) throw deactivateError;

  const { error: activateError } = await supabase
    .from("deriv_accounts")
    .update({ is_active: true })
    .eq("user_id", userId)
    .eq("account_id", accountId);

  if (activateError) throw activateError;

  const { data: account, error: accountError } = await supabase
    .from("deriv_accounts")
    .select("token, account_type")
    .eq("user_id", userId)
    .eq("account_id", accountId)
    .single();

  if (accountError) throw accountError;

  if (account) {
    const { error: profileError } = await supabase
      .from("profiles")
      .update({
        deriv_token: (account as any).token,
        deriv_account_type: (account as any).account_type,
      })
      .eq("user_id", userId);

    if (profileError) throw profileError;
  }

  console.info("[Deriv] active account set", { userId, accountId });
}

export async function saveDerivAccounts(
  userId: string,
  accounts: Array<{ acct: string; token: string; cur: string }>
): Promise<void> {
  for (const account of accounts) {
    const accountType = account.acct.startsWith("VRTC") ? "demo" : "real";

    let balance = 0;
    try {
      const balData = await fetchDerivBalance(account.token);
      balance = balData.balance;
    } catch {
      /* ignore */
    }

    const { error: upsertError } = await supabase
      .from("deriv_accounts")
      .upsert(
        {
          user_id: userId,
          account_id: account.acct,
          token: account.token,
          currency: account.cur || "USD",
          account_type: accountType,
          balance,
          is_active: false,
        },
        { onConflict: "user_id,account_id" }
      );

    if (upsertError) {
      console.error("[Deriv] failed to save account", {
        userId,
        accountId: account.acct,
        message: upsertError.message,
      });
      throw upsertError;
    }

    console.info("[Deriv] account saved", {
      userId,
      accountId: account.acct,
      accountType,
      tokenReceived: Boolean(account.token),
    });
  }

  const { data: active, error: activeError } = await supabase
    .from("deriv_accounts")
    .select("id")
    .eq("user_id", userId)
    .eq("is_active", true)
    .limit(1);

  if (activeError) throw activeError;

  if (!active || active.length === 0) {
    const { data: allAccounts, error: accountsError } = await supabase
      .from("deriv_accounts")
      .select("account_id, account_type")
      .eq("user_id", userId)
      .order("account_type", { ascending: true });

    if (accountsError) throw accountsError;

    if (allAccounts && allAccounts.length > 0) {
      const demo = allAccounts.find((a: any) => a.account_type === "demo");
      const first = demo || allAccounts[0];
      await setActiveAccount(userId, (first as any).account_id);
    }
  }
}

export async function refreshAccountBalance(userId: string, accountId: string): Promise<number> {
  const { data: account } = await supabase
    .from("deriv_accounts")
    .select("token")
    .eq("user_id", userId)
    .eq("account_id", accountId)
    .single();

  if (!account) throw new Error("Conta não encontrada");

  const { balance } = await fetchDerivBalance((account as any).token);

  await supabase
    .from("deriv_accounts")
    .update({ balance })
    .eq("user_id", userId)
    .eq("account_id", accountId);

  return balance;
}

export async function refreshAllBalances(userId: string): Promise<void> {
  const accounts = await fetchUserAccounts(userId);
  for (const account of accounts) {
    try {
      const { balance } = await fetchDerivBalance(account.token);
      await supabase
        .from("deriv_accounts")
        .update({ balance })
        .eq("id", account.id);
    } catch { /* ignore failed balance fetches */ }
  }
}

export async function disconnectDeriv(userId: string): Promise<void> {
  // Delete all deriv accounts
  await supabase
    .from("deriv_accounts")
    .delete()
    .eq("user_id", userId);

  // Clear profile token
  await supabase
    .from("profiles")
    .update({ deriv_token: null, deriv_account_type: "demo" })
    .eq("user_id", userId);
}
