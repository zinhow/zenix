import { useState, useEffect } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { supabase } from "@/lib/supabaseClient";
import { saveDerivAccounts } from "@/lib/derivAccountService";
import { toast } from "sonner";
import { ExternalLink, Key, UserPlus, Loader2, Shield, CheckCircle2, LogIn } from "lucide-react";

const DERIV_APP_ID = "66294";
const DERIV_OAUTH_URL = `https://oauth.deriv.com/oauth2/authorize?app_id=${DERIV_APP_ID}`;
const DERIV_SIGNUP_URL = `https://deriv.com/signup/?affiliate_token=zenix&utm_source=zenix`;

interface DerivConnectModalProps {
  open: boolean;
  userId: string;
  onConnected: () => void;
}

type Step = "choose" | "token";

const DerivConnectModal = ({ open, userId, onConnected }: DerivConnectModalProps) => {
  const [step, setStep] = useState<Step>("choose");
  const [token, setToken] = useState("");
  const [accountType, setAccountType] = useState("demo");
  const [saving, setSaving] = useState(false);
  const [validating, setValidating] = useState(false);

  // OAuth callback is handled by DashboardLayout — no duplicate processing here

  const handleOAuthCallback = async (accounts: Array<{ acct: string; token: string; cur: string }>) => {
    setSaving(true);
    try {
      await saveDerivAccounts(userId, accounts);

      // Also set profile token to active account
      const demoAcct = accounts.find((a) => a.acct.startsWith("VRTC"));
      const selected = demoAcct || accounts[0];
      const type = selected.acct.startsWith("VRTC") ? "demo" : "real";

      await supabase
        .from("profiles")
        .update({ deriv_token: selected.token, deriv_account_type: type })
        .eq("user_id", userId);

      toast.success("Conta Deriv conectada com sucesso!");
      onConnected();
    } catch (err: any) {
      toast.error(err.message || "Erro ao salvar contas OAuth");
    } finally {
      setSaving(false);
    }
  };

  const validateToken = async (apiToken: string): Promise<boolean> => {
    return new Promise((resolve) => {
      try {
        const ws = new WebSocket(`wss://ws.derivws.com/websockets/v3?app_id=${DERIV_APP_ID}`);
        const timeout = setTimeout(() => {
          ws.close();
          resolve(false);
        }, 10000);

        ws.onopen = () => {
          ws.send(JSON.stringify({ authorize: apiToken }));
        };

        ws.onmessage = (event) => {
          clearTimeout(timeout);
          const data = JSON.parse(event.data);
          ws.close();
          if (data.error) {
            resolve(false);
          } else if (data.authorize) {
            resolve(true);
          } else {
            resolve(false);
          }
        };

        ws.onerror = () => {
          clearTimeout(timeout);
          ws.close();
          resolve(false);
        };
      } catch {
        resolve(false);
      }
    });
  };

  const handleSaveToken = async () => {
    const trimmedToken = token.trim();
    if (!trimmedToken) {
      toast.error("Insira o API Token da Deriv");
      return;
    }

    if (trimmedToken.length < 10 || trimmedToken.length > 50) {
      toast.error("Token inválido. Verifique e tente novamente.");
      return;
    }

    setSaving(true);
    setValidating(true);
    const isValid = await validateToken(trimmedToken);
    setValidating(false);

    if (!isValid) {
      toast.error("Token inválido ou expirado. Verifique o token e tente novamente.");
      setSaving(false);
      return;
    }

    try {
      // Save to deriv_accounts table
      await saveDerivAccounts(userId, [
        { acct: accountType === "demo" ? "MANUAL_DEMO" : "MANUAL_REAL", token: trimmedToken, cur: "USD" },
      ]);

      // Also update profile
      const { error } = await supabase
        .from("profiles")
        .update({
          deriv_token: trimmedToken,
          deriv_account_type: accountType,
        })
        .eq("user_id", userId);

      if (error) throw error;

      toast.success("Conta Deriv conectada com sucesso!");
      onConnected();
    } catch (err: any) {
      toast.error(err.message || "Erro ao salvar token");
    } finally {
      setSaving(false);
    }
  };

  const handleOAuthLogin = () => {
    window.location.href = DERIV_OAUTH_URL;
  };

  return (
    <Dialog open={open} onOpenChange={() => {}}>
      <DialogContent
        className="sm:max-w-md border-border bg-card"
        onPointerDownOutside={(e) => e.preventDefault()}
        onEscapeKeyDown={(e) => e.preventDefault()}
      >
        {step === "choose" && (
          <>
            <DialogHeader>
              <DialogTitle className="text-foreground flex items-center gap-2">
                <Shield className="h-5 w-5 text-primary" />
                Conectar conta Deriv
              </DialogTitle>
              <DialogDescription className="text-muted-foreground">
                Para operar no mercado, conecte sua conta da Deriv ao Zenix.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-3 mt-2">
              {/* OAuth Login - Principal */}
              <Button
                variant="outline"
                className="w-full justify-start gap-3 h-14 border-primary/30 bg-primary/5 hover:bg-primary/10 hover:border-primary/50 transition-all"
                onClick={handleOAuthLogin}
              >
                <LogIn className="h-5 w-5 text-primary shrink-0" />
                <div className="text-left">
                  <p className="text-sm font-medium text-foreground">Entrar com Deriv</p>
                  <p className="text-[11px] text-muted-foreground">Login seguro via conta Deriv</p>
                </div>
                <ExternalLink className="h-3.5 w-3.5 text-muted-foreground ml-auto shrink-0" />
              </Button>

              {/* Criar conta */}
              <Button
                variant="outline"
                className="w-full justify-start gap-3 h-14 border-border hover:bg-muted/50 hover:border-primary/50 transition-all"
                onClick={() => window.open(DERIV_SIGNUP_URL, "_blank")}
              >
                <UserPlus className="h-5 w-5 text-primary shrink-0" />
                <div className="text-left">
                  <p className="text-sm font-medium text-foreground">Criar conta na Deriv</p>
                  <p className="text-[11px] text-muted-foreground">Ainda não tenho uma conta</p>
                </div>
                <ExternalLink className="h-3.5 w-3.5 text-muted-foreground ml-auto shrink-0" />
              </Button>

              {/* Token manual - alternativa */}
              <Button
                variant="outline"
                className="w-full justify-start gap-3 h-14 border-border hover:bg-muted/50 hover:border-primary/50 transition-all"
                onClick={() => setStep("token")}
              >
                <Key className="h-5 w-5 text-muted-foreground shrink-0" />
                <div className="text-left">
                  <p className="text-sm font-medium text-foreground">Inserir API Token manualmente</p>
                  <p className="text-[11px] text-muted-foreground">Alternativa avançada</p>
                </div>
              </Button>
            </div>

            <p className="text-[10px] text-muted-foreground/60 text-center mt-3">
              Recomendamos "Entrar com Deriv" para uma experiência mais rápida e segura
            </p>
          </>
        )}

        {step === "token" && (
          <>
            <DialogHeader>
              <DialogTitle className="text-foreground flex items-center gap-2">
                <Key className="h-5 w-5 text-primary" />
                Inserir API Token
              </DialogTitle>
              <DialogDescription className="text-muted-foreground">
                Insira seu API Token da Deriv para conectar sua conta.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-4 mt-2">
              <div className="space-y-2">
                <Label className="text-xs text-muted-foreground">API Token</Label>
                <Input
                  type="password"
                  placeholder="Cole seu token aqui"
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                  className="bg-background border-border text-foreground"
                  maxLength={50}
                />
                <p className="text-[10px] text-muted-foreground/60">
                  Obtenha seu token em{" "}
                  <a
                    href="https://app.deriv.com/account/api-token"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-primary hover:underline"
                  >
                    app.deriv.com/account/api-token
                  </a>
                  . Ative os escopos: <span className="font-medium">Read, Trade, Payments</span>.
                </p>
              </div>

              <div className="space-y-2">
                <Label className="text-xs text-muted-foreground">Tipo de conta</Label>
                <Select value={accountType} onValueChange={setAccountType}>
                  <SelectTrigger className="bg-background border-border text-foreground">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="bg-card border-border">
                    <SelectItem value="demo">Demo (recomendado para começar)</SelectItem>
                    <SelectItem value="real">Real</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="flex gap-2">
                <Button
                  variant="outline"
                  className="flex-1 border-border text-muted-foreground"
                  onClick={() => {
                    setStep("choose");
                    setToken("");
                  }}
                >
                  Voltar
                </Button>
                <Button
                  className="flex-1 bg-primary text-primary-foreground hover:bg-primary/90"
                  onClick={handleSaveToken}
                  disabled={saving || !token.trim()}
                >
                  {saving ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin mr-2" />
                      {validating ? "Validando..." : "Salvando..."}
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="h-4 w-4 mr-2" />
                      Conectar
                    </>
                  )}
                </Button>
              </div>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
};

export default DerivConnectModal;
