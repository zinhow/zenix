import React, { createContext, useContext } from "react";
import { useDerivAccounts } from "@/hooks/useDerivAccounts";

type DerivAccountsContextType = ReturnType<typeof useDerivAccounts>;

const DerivAccountsContext = createContext<DerivAccountsContextType | null>(null);

export function DerivAccountsProvider({ children }: { children: React.ReactNode }) {
  const derivAccounts = useDerivAccounts();
  return (
    <DerivAccountsContext.Provider value={derivAccounts}>
      {children}
    </DerivAccountsContext.Provider>
  );
}

export function useDerivAccountsShared(): DerivAccountsContextType {
  const ctx = useContext(DerivAccountsContext);
  if (!ctx) {
    throw new Error("useDerivAccountsShared must be used within DerivAccountsProvider");
  }
  return ctx;
}
