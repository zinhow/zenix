
-- Trading sessions table
CREATE TABLE public.trading_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL,
  strategy_id UUID NOT NULL REFERENCES public.strategies(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'running',
  lucro_atual NUMERIC DEFAULT 0,
  lucro_maximo NUMERIC DEFAULT 0,
  total_trades INTEGER DEFAULT 0,
  total_wins INTEGER DEFAULT 0,
  total_losses INTEGER DEFAULT 0,
  modo_atual TEXT DEFAULT 'normal',
  em_recuperacao BOOLEAN DEFAULT false,
  losses_recuperacao INTEGER DEFAULT 0,
  valor_recuperar NUMERIC DEFAULT 0,
  blindado_ativo BOOLEAN DEFAULT false,
  blindado_valor NUMERIC DEFAULT 0,
  saldo_inicial NUMERIC DEFAULT 0,
  saldo_atual NUMERIC DEFAULT 0,
  started_at TIMESTAMPTZ DEFAULT now(),
  ended_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT now() NOT NULL,
  updated_at TIMESTAMPTZ DEFAULT now() NOT NULL
);

ALTER TABLE public.trading_sessions ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view own sessions" ON public.trading_sessions FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "Users can create own sessions" ON public.trading_sessions FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can update own sessions" ON public.trading_sessions FOR UPDATE USING (auth.uid() = user_id);

CREATE TRIGGER update_trading_sessions_updated_at
  BEFORE UPDATE ON public.trading_sessions
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- Trade history table
CREATE TABLE public.trade_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id UUID NOT NULL REFERENCES public.trading_sessions(id) ON DELETE CASCADE,
  user_id UUID NOT NULL,
  contract_id TEXT,
  tipo TEXT,
  mercado TEXT,
  direcao TEXT,
  preco_entrada NUMERIC,
  preco_saida NUMERIC,
  ultimo_digito INTEGER,
  valor_investido NUMERIC,
  lucro NUMERIC,
  resultado TEXT,
  modo TEXT,
  is_recuperacao BOOLEAN DEFAULT false,
  duration_value INTEGER,
  duration_unit TEXT,
  created_at TIMESTAMPTZ DEFAULT now() NOT NULL
);

ALTER TABLE public.trade_history ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view own trades" ON public.trade_history FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "Users can create own trades" ON public.trade_history FOR INSERT WITH CHECK (auth.uid() = user_id);

-- Enable realtime for sessions
ALTER PUBLICATION supabase_realtime ADD TABLE public.trading_sessions;
