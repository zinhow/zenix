
-- Enum for strategy status
CREATE TYPE public.strategy_status AS ENUM ('ativa', 'rascunho', 'desativada');

-- Enum for risk profile
CREATE TYPE public.risk_profile AS ENUM ('fixo', 'conservador', 'moderado', 'agressivo');

-- Enum for trading mode
CREATE TYPE public.trading_mode AS ENUM ('veloz', 'normal', 'preciso');

-- Enum for duration unit
CREATE TYPE public.duration_unit AS ENUM ('ticks', 'segundos', 'minutos');

-- Main strategies table
CREATE TABLE public.strategies (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID NOT NULL,
  
  -- Identity
  nome TEXT NOT NULL DEFAULT 'Sem nome',
  descricao TEXT DEFAULT '',
  icon_index INTEGER NOT NULL DEFAULT 0,
  status strategy_status NOT NULL DEFAULT 'rascunho',
  precisao_min NUMERIC,
  precisao_max NUMERIC,
  retorno_min NUMERIC,
  retorno_max NUMERIC,
  
  -- Entry Analysis
  mercado_entrada TEXT,
  tipo_entrada TEXT,
  direcao_entrada TEXT,
  digit_prediction_entrada TEXT,
  duration_entrada INTEGER,
  duration_unit_entrada duration_unit DEFAULT 'ticks',
  soros_level INTEGER DEFAULT 0,
  delay_win INTEGER DEFAULT 0,
  filtros_entrada TEXT[] DEFAULT '{}',
  
  -- Recovery Analysis
  recuperacao_ativa BOOLEAN DEFAULT false,
  copiar_params BOOLEAN DEFAULT false,
  mercado_recuperacao TEXT,
  tipo_recuperacao TEXT,
  direcao_recuperacao TEXT,
  digit_prediction_recuperacao TEXT,
  duration_recuperacao INTEGER,
  duration_unit_recuperacao duration_unit,
  filtros_recuperacao TEXT[] DEFAULT '{}',
  
  -- Martingale Parcelado
  divisao_recuperacao BOOLEAN DEFAULT false,
  martingale_parcelas INTEGER,
  
  -- Pausa Técnica
  pausa_tecnica BOOLEAN DEFAULT false,
  pausa_losses INTEGER,
  pausa_duracao INTEGER,
  
  -- Delay após Loss
  delay_loss BOOLEAN DEFAULT false,
  delay_segundos INTEGER,
  
  -- Stop Blindado
  stop_blindado BOOLEAN DEFAULT false,
  stop_ativar_pct NUMERIC,
  stop_proteger_pct NUMERIC,
  
  -- Operational Parameters
  valor_entrada NUMERIC,
  alvo_lucro NUMERIC,
  modo_negociacao trading_mode DEFAULT 'normal',
  perfil_risco risk_profile DEFAULT 'fixo',
  limite_perda NUMERIC,
  stop_loss_blindado BOOLEAN DEFAULT false,
  
  -- Filter configs (JSONB for flexibility)
  filtros_entrada_config JSONB DEFAULT '{}',
  filtros_recuperacao_config JSONB DEFAULT '{}',
  
  -- Timestamps
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

-- Enable RLS
ALTER TABLE public.strategies ENABLE ROW LEVEL SECURITY;

-- RLS Policies
CREATE POLICY "Users can view their own strategies"
  ON public.strategies FOR SELECT
  USING (auth.uid() = user_id);

CREATE POLICY "Users can create their own strategies"
  ON public.strategies FOR INSERT
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can update their own strategies"
  ON public.strategies FOR UPDATE
  USING (auth.uid() = user_id);

CREATE POLICY "Users can delete their own strategies"
  ON public.strategies FOR DELETE
  USING (auth.uid() = user_id);

-- Updated_at trigger
CREATE OR REPLACE FUNCTION public.update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path = public;

CREATE TRIGGER update_strategies_updated_at
  BEFORE UPDATE ON public.strategies
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- Index for user queries
CREATE INDEX idx_strategies_user_id ON public.strategies(user_id);
CREATE INDEX idx_strategies_status ON public.strategies(status);

-- Profiles table for user info
CREATE TABLE public.profiles (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID NOT NULL UNIQUE,
  display_name TEXT,
  deriv_token TEXT,
  deriv_account_type TEXT DEFAULT 'demo',
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view their own profile"
  ON public.profiles FOR SELECT
  USING (auth.uid() = user_id);

CREATE POLICY "Users can create their own profile"
  ON public.profiles FOR INSERT
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can update their own profile"
  ON public.profiles FOR UPDATE
  USING (auth.uid() = user_id);

CREATE TRIGGER update_profiles_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- Auto-create profile on signup
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER AS $$
BEGIN
  INSERT INTO public.profiles (user_id, display_name)
  VALUES (NEW.id, COALESCE(NEW.raw_user_meta_data->>'display_name', NEW.email));
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();
