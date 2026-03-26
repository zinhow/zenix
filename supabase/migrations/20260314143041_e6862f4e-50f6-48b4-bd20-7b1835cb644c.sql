
CREATE TABLE public.deriv_accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL,
  account_id TEXT NOT NULL,
  token TEXT NOT NULL,
  currency TEXT NOT NULL DEFAULT 'USD',
  account_type TEXT NOT NULL DEFAULT 'demo',
  balance NUMERIC DEFAULT 0,
  is_active BOOLEAN DEFAULT false,
  display_name TEXT,
  created_at TIMESTAMPTZ DEFAULT now() NOT NULL,
  updated_at TIMESTAMPTZ DEFAULT now() NOT NULL,
  UNIQUE(user_id, account_id)
);

ALTER TABLE public.deriv_accounts ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view own deriv accounts" ON public.deriv_accounts FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "Users can create own deriv accounts" ON public.deriv_accounts FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can update own deriv accounts" ON public.deriv_accounts FOR UPDATE USING (auth.uid() = user_id);
CREATE POLICY "Users can delete own deriv accounts" ON public.deriv_accounts FOR DELETE USING (auth.uid() = user_id);

CREATE TRIGGER update_deriv_accounts_updated_at
  BEFORE UPDATE ON public.deriv_accounts
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
