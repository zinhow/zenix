import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { DashboardLayout } from "@/components/DashboardLayout";
import { AuthProvider, useAuth } from "@/hooks/useAuth";
import Index from "./pages/Index";
import Auth from "./pages/Auth";
import TradingMonitor from "./pages/TradingMonitor";
import TradingMonitorPreview from "./pages/TradingMonitorPreview";
import PlaceholderPage from "./pages/PlaceholderPage";
import NotFound from "./pages/NotFound";

const queryClient = new QueryClient();

const ProtectedRoute = ({ children }: { children: React.ReactNode }) => {
  const { user, loading } = useAuth();

  // Don't redirect during Deriv OAuth callback (URL has acct1/token1 params)
  const params = new URLSearchParams(window.location.search);
  const hasOAuthParams = !!params.get("acct1") && !!params.get("token1");

  if (loading || hasOAuthParams) return <div className="min-h-screen bg-background flex items-center justify-center"><p className="text-muted-foreground">Carregando...</p></div>;
  if (!user) return <Navigate to="/auth" replace />;
  return <>{children}</>;
};

const AuthRoute = ({ children }: { children: React.ReactNode }) => {
  const { user, loading } = useAuth();
  if (loading) return null;
  if (user) return <Navigate to="/" replace />;
  return <>{children}</>;
};

const App = () => (
  <QueryClientProvider client={queryClient}>
    <AuthProvider>
      <TooltipProvider>
        <Toaster />
        <Sonner />
        <BrowserRouter>
          <Routes>
            <Route path="/auth" element={<AuthRoute><Auth /></AuthRoute>} />
            <Route path="/*" element={
              <ProtectedRoute>
                <DashboardLayout>
                  <Routes>
                    <Route path="/" element={<Index />} />
                    <Route path="/monitor" element={<TradingMonitor />} />
                    <Route path="/trading/preview" element={<TradingMonitorPreview />} />
                    <Route path="/markup" element={<PlaceholderPage />} />
                    <Route path="/admin" element={<PlaceholderPage />} />
                    <Route path="/estatisticas" element={<PlaceholderPage />} />
                    <Route path="/experts" element={<PlaceholderPage />} />
                    <Route path="/clientes" element={<PlaceholderPage />} />
                    <Route path="/webhooks" element={<PlaceholderPage />} />
                    <Route path="/mercados" element={<PlaceholderPage />} />
                    <Route path="/academia" element={<PlaceholderPage />} />
                    <Route path="/suporte" element={<PlaceholderPage />} />
                    <Route path="/planos" element={<PlaceholderPage />} />
                    <Route path="/notificacoes" element={<PlaceholderPage />} />
                    <Route path="*" element={<NotFound />} />
                  </Routes>
                </DashboardLayout>
              </ProtectedRoute>
            } />
          </Routes>
        </BrowserRouter>
      </TooltipProvider>
    </AuthProvider>
  </QueryClientProvider>
);

export default App;
