import { createClient, type Session } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

const SUPABASE_URL = import.meta.env.VITE_EXTERNAL_SUPABASE_URL || "https://imfoyglbcqgglordfqpi.supabase.co";
const SUPABASE_PUBLISHABLE_KEY =
  import.meta.env.VITE_EXTERNAL_SUPABASE_PUBLISHABLE_KEY ||
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImltZm95Z2xiY3FnZ2xvcmRmcXBpIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzM5ODc2ODUsImV4cCI6MjA4OTU2MzY4NX0.6qsp-icW-s1j6bECJohm3ZYp_QR8sLy3HFceOLOZqKg";

export const supabase = createClient<Database>(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: {
    storage: localStorage,
    persistSession: true,
    autoRefreshToken: true,
  },
});

async function syncRealtimeAuth(session: Session | null) {
  if (!session?.access_token) return;

  try {
    await supabase.realtime.setAuth(session.access_token);
  } catch (error) {
    console.warn("[supabaseClient] Failed to sync realtime auth", error);
  }
}

if (typeof window !== "undefined") {
  void supabase.auth.getSession().then(({ data: { session } }) => syncRealtimeAuth(session));

  supabase.auth.onAuthStateChange((_event, session) => {
    void syncRealtimeAuth(session);
  });
}

