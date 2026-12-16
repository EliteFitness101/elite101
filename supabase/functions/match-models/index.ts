// Authenticated, owner-scoped campaign matching. Match rows are derived data and are
// refreshed only after the caller is verified as the campaign owner or an admin.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (body: Record<string, unknown>, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const authorization = req.headers.get("Authorization") || "";
    if (!authorization.startsWith("Bearer ")) return json({ error: "Authentication required" }, 401);

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const publicKey = Deno.env.get("SUPABASE_ANON_KEY") || Deno.env.get("SUPABASE_PUBLISHABLE_KEY");
    if (!supabaseUrl || !serviceRoleKey || !publicKey) throw new Error("Supabase runtime configuration is incomplete");

    const callerClient = createClient(supabaseUrl, publicKey, {
      global: { headers: { Authorization: authorization } },
    });
    const { data: callerData, error: callerError } = await callerClient.auth.getUser();
    if (callerError || !callerData.user) return json({ error: "Valid sign-in required" }, 401);

    const body = await req.json().catch(() => ({}));
    const campaignId = typeof body?.campaign_id === "string" ? body.campaign_id : "";
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(campaignId)) {
      return json({ error: "A valid campaign_id is required" }, 400);
    }

    const supabase = createClient(supabaseUrl, serviceRoleKey);
    const { data: campaign, error: campaignError } = await supabase
      .from("campaigns").select("id, brand_id, title, category, city, state, shoot_date, budget_ngn")
      .eq("id", campaignId).maybeSingle();
    if (campaignError) throw campaignError;
    if (!campaign) return json({ error: "Campaign not found" }, 404);

    const { data: ownedBrand, error: brandError } = await supabase
      .from("brands").select("id").eq("id", campaign.brand_id).eq("user_id", callerData.user.id).maybeSingle();
    if (brandError) throw brandError;
    let isAdmin = false;
    if (!ownedBrand) {
      const { data: adminRole, error: roleError } = await supabase
        .from("user_roles").select("user_id").eq("user_id", callerData.user.id).eq("role", "admin").maybeSingle();
      if (roleError) throw roleError;
      isAdmin = Boolean(adminRole);
    }
    if (!ownedBrand && !isAdmin) return json({ error: "You cannot match talent for this campaign" }, 403);

    const { data: models, error: modelsError } = await supabase
      .from("models")
      .select("id, city, state, score, category, rate_ngn")
      .eq("status", "approved");
    if (modelsError) throw modelsError;

    // A pending, paid or accepted booking on the same shoot date blocks a second booking.
    const unavailable = new Set<string>();
    if (campaign.shoot_date) {
      const { data: conflicts, error: conflictError } = await supabase
        .from("bookings")
        .select("model_id, campaigns!inner(shoot_date)")
        .in("status", ["pending", "paid", "accepted"])
        .eq("campaigns.shoot_date", campaign.shoot_date)
        .neq("campaign_id", campaignId);
      if (conflictError) throw conflictError;
      for (const booking of conflicts || []) unavailable.add(booking.model_id);
    }

    const budget = Number(campaign.budget_ngn || 0);
    const ranked = (models || [])
      .filter((model) => {
        if (unavailable.has(model.id)) return false;
        if (campaign.category && model.category !== campaign.category) return false;
        // Unknown rates remain discoverable, but cannot be booked until the model sets a rate.
        if (model.rate_ngn != null && Number(model.rate_ngn) > budget) return false;
        return true;
      })
      .map((model) => {
        const category_fit = model.category === campaign.category ? 35 : 0;
        let location = 0;
        if (model.city && campaign.city && model.city.trim().toLowerCase() === campaign.city.trim().toLowerCase()) location = 20;
        else if (model.state && campaign.state && model.state.trim().toLowerCase() === campaign.state.trim().toLowerCase()) location = 10;
        const ai_score = Math.round(Math.max(0, Math.min(100, Number(model.score || 0))) * 0.3);
        const budget_fit = model.rate_ngn == null ? 0 : 15;
        const total = Math.min(100, category_fit + location + ai_score + budget_fit);
        return {
          campaign_id: campaignId,
          model_id: model.id,
          total_score: total,
          breakdown: {
            category_fit, location, ai_score, budget_fit,
            rate_ngn: model.rate_ngn == null ? null : Number(model.rate_ngn),
            rate_status: model.rate_ngn == null ? "not_set" : "within_budget",
            availability_status: "no_conflicting_booking_found",
          },
        };
      })
      .sort((a, b) => b.total_score - a.total_score)
      .slice(0, 30);

    // Upsert successful matches first; then remove only stale derived rows for this campaign.
    if (ranked.length) {
      const { error: upsertError } = await supabase.from("matches")
        .upsert(ranked, { onConflict: "campaign_id,model_id" });
      if (upsertError) throw upsertError;
      const keepIds = ranked.map((row) => row.model_id);
      const { error: staleError } = await supabase.from("matches")
        .delete().eq("campaign_id", campaignId).not("model_id", "in", `(${keepIds.join(",")})`);
      if (staleError) throw staleError;
    } else {
      const { error: clearError } = await supabase.from("matches").delete().eq("campaign_id", campaignId);
      if (clearError) throw clearError;
    }

    return json({
      ok: true,
      count: ranked.length,
      unavailable_count: unavailable.size,
      budget_unconfirmed_count: ranked.filter((row) => (row.breakdown as any).rate_status === "not_set").length,
    });
  } catch (error) {
    console.error("match-models error:", error);
    return json({ error: error instanceof Error ? error.message : "Matching failed" }, 500);
  }
});
