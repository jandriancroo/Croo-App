import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { deletePunchesRpcArgs, runDeletePunches } from "./validate.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

serve(async (req: Request): Promise<Response> => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get("Authorization") ?? "";
    if (!authHeader.startsWith("Bearer ")) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const supabaseAdmin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
    );

    const userClient = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_ANON_KEY")!,
      { global: { headers: { Authorization: authHeader } } }
    );

    const token = authHeader.replace("Bearer ", "");
    const { data: userData, error: userErr } = await userClient.auth.getUser(token);

    if (userErr || !userData?.user?.id) {
      console.error("Auth error:", userErr);
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const userId = userData.user.id;

    const body = await req.json().catch(() => null);

    // Whole batch is validated first (cap 200, valid ids, every punch exists, caller is a manager with
    // access to EVERY punch's own store). Any failure rejects the whole batch: nothing is deleted.
    const result = await runDeletePunches(body, {
      isManager: async () => {
        const { data, error } = await supabaseAdmin.rpc("has_role_or_higher", { _user_id: userId, _minimum_role: "manager" });
        if (error) throw error;
        return !!data;
      },
      hasLocationAccess: async (locationId: string) => {
        const { data, error } = await supabaseAdmin.rpc("has_location_access", { _user_id: userId, _location_id: locationId });
        if (error) throw error;
        return !!data;
      },
      lookupPunches: async (ids: string[]) => {
        const { data, error } = await supabaseAdmin.from("time_punches").select("id, location_id").in("id", ids);
        if (error) throw error;
        return (data || []) as { id: string; location_id: string | null }[];
      },
      // Delete through delete_time_punches_as so punch history records WHICH manager deleted
      // (service role only; it deletes exactly these ids, limited to the checked stores).
      deletePunches: async (ids: string[], locationIds: string[]) => {
        const { data, error } = await supabaseAdmin.rpc("delete_time_punches_as", deletePunchesRpcArgs(userId, ids, locationIds));
        if (error) throw error;
        return typeof data === "number" ? data : undefined;
      },
    });

    return new Response(JSON.stringify(result.body), {
      status: result.status,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (error: any) {
    console.error("delete-time-punches error:", error);
    return new Response(
      JSON.stringify({ error: error.message || "An error occurred" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});