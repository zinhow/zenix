-- ============================================================
-- ZENIX FULL SCHEMA — Run this in your new Supabase SQL Editor
-- ============================================================

-- 1. ENUMS
CREATE TYPE public.strategy_status AS ENUM ('draft','active','paused','archived');
CREATE TYPE public.risk_profile AS ENUM ('conservative','moderate','aggressive','custom');
CREATE TYPE public.trading_mode AS ENUM ('digital','turbo');
CREATE TYPE public.duration_unit AS ENUM ('t','s','m','h');
CREATE TYPE public.engine_command_type AS ENUM ('start','stop','pause','resume','update_config');
CREATE TYPE public.engine_command_status AS ENUM ('pending','processing','completed','failed');
CREATE TYPE public.session_type AS ENUM ('live','backtest','paper');

-- 2. TABLES

-- profiles
CREATE TABLE public.profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL UNIQUE,
  display_name text,
  deriv_token text,
  deriv_account_type text DEFAULT 'demo',
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

-- strategies
CREATE TABLE public.strategies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  name text NOT NULL,
  description text,
  status strategy_status DEFAULT 'draft',
  risk_profile risk_profile DEFAULT 'moderate',
  trade_type trading_mode DEFAULT 'digital',
  symbol text DEFAULT 'R_100',
  duration integer DEFAULT 5,
  duration_unit duration_unit DEFAULT 't',
  initial_stake numeric DEFAULT 1.0,
  take_profit numeric,
  stop_loss numeric,
  max_trades integer,
  filters jsonb DEFAULT '[]'::jsonb,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);
ALTER TABLE public.strategies ENABLE ROW LEVEL SECURITY;

-- trading_sessions
CREATE TABLE public.trading_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  strategy_id uuid REFERENCES public.strategies(id) ON DELETE SET NULL,
  session_type session_type DEFAULT 'live',
  status text DEFAULT 'pending',
  config jsonb DEFAULT '{}'::jsonb,
  result jsonb DEFAULT '{}'::jsonb,
  total_trades integer DEFAULT 0,
  total_profit numeric DEFAULT 0,
  win_count integer DEFAULT 0,
  loss_count integer DEFAULT 0,
  current_stake numeric,
  stop_reason text,
  worker_id text,
  started_at timestamptz,
  ended_at timestamptz,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);
ALTER TABLE public.trading_sessions ENABLE ROW LEVEL SECURITY;

-- trade_history
CREATE TABLE public.trade_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id uuid REFERENCES public.trading_sessions(id) ON DELETE CASCADE NOT NULL,
  user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  contract_id text,
  trade_number integer,
  trade_type text,
  symbol text,
  entry_tick numeric,
  exit_tick numeric,
  stake numeric,
  payout numeric,
  profit numeric,
  result text,
  duration integer,
  duration_unit text,
  prediction text,
  barrier text,
  metadata jsonb DEFAULT '{}'::jsonb,
  recovery_cycle integer DEFAULT 0,
  idempotency_key text UNIQUE,
  created_at timestamptz DEFAULT now()
);
ALTER TABLE public.trade_history ENABLE ROW LEVEL SECURITY;

-- engine_commands
CREATE TABLE public.engine_commands (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  session_id uuid REFERENCES public.trading_sessions(id) ON DELETE CASCADE,
  command_type engine_command_type NOT NULL,
  payload jsonb DEFAULT '{}'::jsonb,
  status engine_command_status DEFAULT 'pending',
  error_message text,
  processed_at timestamptz,
  created_at timestamptz DEFAULT now()
);
ALTER TABLE public.engine_commands ENABLE ROW LEVEL SECURITY;

-- engine_logs
CREATE TABLE public.engine_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id uuid REFERENCES public.trading_sessions(id) ON DELETE CASCADE NOT NULL,
  user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  level text DEFAULT 'info',
  context text,
  message text NOT NULL,
  metadata jsonb DEFAULT '{}'::jsonb,
  created_at timestamptz DEFAULT now()
);
ALTER TABLE public.engine_logs ENABLE ROW LEVEL SECURITY;

-- deriv_accounts
CREATE TABLE public.deriv_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  account_id text NOT NULL,
  token text NOT NULL,
  currency text DEFAULT 'USD',
  is_virtual boolean DEFAULT false,
  created_at timestamptz DEFAULT now(),
  UNIQUE(user_id, account_id)
);
ALTER TABLE public.deriv_accounts ENABLE ROW LEVEL SECURITY;

-- 3. RLS POLICIES

-- profiles
CREATE POLICY "Users can view own profile" ON public.profiles FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "Users can update own profile" ON public.profiles FOR UPDATE USING (auth.uid() = user_id);
CREATE POLICY "Users can insert own profile" ON public.profiles FOR INSERT WITH CHECK (auth.uid() = user_id);

-- strategies
CREATE POLICY "Users can view own strategies" ON public.strategies FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "Users can insert own strategies" ON public.strategies FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can update own strategies" ON public.strategies FOR UPDATE USING (auth.uid() = user_id);
CREATE POLICY "Users can delete own strategies" ON public.strategies FOR DELETE USING (auth.uid() = user_id);

-- trading_sessions
CREATE POLICY "Users can view own sessions" ON public.trading_sessions FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "Users can insert own sessions" ON public.trading_sessions FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can update own sessions" ON public.trading_sessions FOR UPDATE USING (auth.uid() = user_id);

-- trade_history
CREATE POLICY "Users can view own trades" ON public.trade_history FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "Users can insert own trades" ON public.trade_history FOR INSERT WITH CHECK (auth.uid() = user_id);

-- engine_commands
CREATE POLICY "Users can view own commands" ON public.engine_commands FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "Users can insert own commands" ON public.engine_commands FOR INSERT WITH CHECK (auth.uid() = user_id);

-- engine_logs
CREATE POLICY "Users can view own logs" ON public.engine_logs FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "Users can insert own logs" ON public.engine_logs FOR INSERT WITH CHECK (auth.uid() = user_id);

-- deriv_accounts
CREATE POLICY "Users can view own deriv accounts" ON public.deriv_accounts FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "Users can insert own deriv accounts" ON public.deriv_accounts FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can update own deriv accounts" ON public.deriv_accounts FOR UPDATE USING (auth.uid() = user_id);
CREATE POLICY "Users can delete own deriv accounts" ON public.deriv_accounts FOR DELETE USING (auth.uid() = user_id);

-- 4. TRIGGERS (updated_at)
CREATE OR REPLACE FUNCTION public.update_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.update_updated_at();
CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.strategies FOR EACH ROW EXECUTE FUNCTION public.update_updated_at();
CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.trading_sessions FOR EACH ROW EXECUTE FUNCTION public.update_updated_at();

-- 5. AUTO-CREATE PROFILE ON SIGNUP
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER AS $$
BEGIN
  INSERT INTO public.profiles (user_id, display_name)
  VALUES (NEW.id, COALESCE(NEW.raw_user_meta_data->>'display_name', split_part(NEW.email, '@', 1)));
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- 6. REALTIME
ALTER PUBLICATION supabase_realtime ADD TABLE public.trading_sessions;
ALTER PUBLICATION supabase_realtime ADD TABLE public.trade_history;
ALTER PUBLICATION supabase_realtime ADD TABLE public.engine_commands;
ALTER PUBLICATION supabase_realtime ADD TABLE public.engine_logs;
