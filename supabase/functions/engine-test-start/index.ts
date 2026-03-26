import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

    const supabase = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    // Insert start command
    const { data: cmd, error: insertError } = await supabase
      .from("engine_commands")
      .insert({
        user_id: "78fe851b-eefd-43b9-a1bd-e0fec7a56e9c",
        strategy_id: "0262817e-9025-474f-ae35-4bed4b012073",
        command_type: "start",
        payload: {},
        status: "pending",
      })
      .select()
      .single();

    if (insertError) {
      return new Response(JSON.stringify({ success: false, error: insertError.message }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Fetch last 3 commands
    const { data: recent, error: fetchError } = await supabase
      .from("engine_commands")
      .select("id, command_type, status, error_message, created_at, processed_at, strategy_id")
      .order("created_at", { ascending: false })
      .limit(3);

    return new Response(JSON.stringify({
      success: true,
      command_id: cmd.id,
      recent_commands: recent || [],
      fetch_error: fetchError?.message || null,
    }), {
      status: 201,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    return new Response(JSON.stringify({ success: false, error: String(err) }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
