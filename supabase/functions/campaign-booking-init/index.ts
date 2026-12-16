// Initialize a campaign booking only for an authenticated brand owner.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: Record<string, unknown>, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const authorization = req.headers.get("Authorization") || "";
    if (!authorization.startsWith("Bearer ")) return json({ error: "Authentication required" }, 401);
    const url = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const publicKey = Deno.env.get("SUPABASE_ANON_KEY") || Deno.env.get("SUPABASE_PUBLISHABLE_KEY");
    const paystackSecret = Deno.env.get("PAYSTACK_SECRET_KEY");
    if (!url || !serviceKey || !publicKey || !paystackSecret) throw new Error("Booking service configuration is incomplete");

    const caller = createClient(url, publicKey, { global: { headers: { Authorization: authorization } } });
    const { data: authData, error: authError } = await caller.auth.getUser();
    if (authError || !authData.user?.email) return json({ error: "A valid signed-in account with an email is required" }, 401);

    const body = await req.json().catch(() => ({}));
    const campaignId = typeof body?.campaign_id === "string" ? body.campaign_id : "";
    const modelId = typeof body?.model_id === "string" ? body.model_id : "";
    if (!campaignId || !modelId) return json({ error: "campaign_id and model_id are required" }, 400);

    const admin = createClient(url, serviceKey);
    const { data: campaign, error: campaignError } = await admin.from("campaigns")
      .select("id,brand_id,budget_ngn,slots,shoot_date,status")
      .eq("id", campaignId).maybeSingle();
    if (campaignError) throw campaignError;
    if (!campaign) return json({ error: "Campaign not found" }, 404);

    const { data: brand, error: brandError } = await admin.from("brands")
      .select("id").eq("id", campaign.brand_id).eq("user_id", authData.user.id).maybeSingle();
    if (brandError) throw brandError;
    if (!brand) return json({ error: "You cannot book talent for this campaign" }, 403);

    const { data: model, error: modelError } = await admin.from("models")
      .select("id,status,rate_ngn").eq("id", modelId).maybeSingle();
    if (modelError) throw modelError;
    if (!model || model.status !== "approved") return json({ error: "This model is not currently bookable" }, 409);
    if (model.rate_ngn == null) return json({ error: "The model must set a campaign rate before booking" }, 409);
    const amountNgn = Number(model.rate_ngn);
    if (!Number.isSafeInteger(amountNgn) || amountNgn < 1 || amountNgn > Number(campaign.budget_ngn)) {
      return json({ error: "The model's rate is outside this campaign's per-model budget" }, 409);
    }

    const { data: match, error: matchError } = await admin.from("matches")
      .select("id").eq("campaign_id", campaignId).eq("model_id", modelId).maybeSingle();
    if (matchError) throw matchError;
    if (!match) return json({ error: "This model is no longer matched to the campaign. Refresh matches first." }, 409);

    if (campaign.shoot_date) {
      const { data: conflicts, error: conflictError } = await admin.from("bookings")
        .select("id,campaigns!inner(shoot_date)")
        .eq("model_id", modelId)
        .in("status", ["pending", "paid", "accepted"])
        .eq("campaigns.shoot_date", campaign.shoot_date);
      if (conflictError) throw conflictError;
      if (conflicts?.length) return json({ error: "This model already has a booking on the shoot date" }, 409);
    }

    const { count: activeBookings, error: countError } = await admin.from("bookings")
      .select("id", { count: "exact", head: true })
      .eq("campaign_id", campaignId)
      .in("status", ["pending", "paid", "accepted"]);
    if (countError) throw countError;
    if ((activeBookings ?? 0) >= Number(campaign.slots)) return json({ error: "All campaign slots are currently reserved" }, 409);

    const reference = `ELITECAMP-${crypto.randomUUID().replaceAll("-", "")}`;
    const { data: booking, error: bookingError } = await admin.from("bookings").insert({
      brand_id: brand.id,
      campaign_id: campaignId,
      model_id: modelId,
      amount_ngn: amountNgn,
      commission_ngn: 0,
      paystack_ref: reference,
      status: "pending",
    }).select("id").single();
    if (bookingError) throw bookingError;

    const siteUrl = (Deno.env.get("ELITE_PUBLIC_URL") || "https://elite.resofit.fit").replace(/\/$/, "");
    try {
      const response = await fetch("https://api.paystack.co/transaction/initialize", {
        method: "POST",
        headers: { Authorization: `Bearer ${paystackSecret}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          email: authData.user.email,
          amount: amountNgn * 100,
          currency: "NGN",
          reference,
          callback_url: `${siteUrl}/booking/success`,
          metadata: {
            booking_id: booking.id,
            campaign_id: campaignId,
            model_id: modelId,
            brand_id: brand.id,
            custom_fields: [
              { display_name: "Campaign", variable_name: "campaign_id", value: campaignId },
              { display_name: "Model", variable_name: "model_id", value: modelId },
            ],
          },
        }),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok || payload?.status !== true || payload?.data?.reference !== reference || !payload?.data?.authorization_url) {
        throw new Error("Paystack could not initialize the campaign booking");
      }
      return json({ booking_id: booking.id, reference, authorization_url: payload.data.authorization_url, amount_ngn: amountNgn });
    } catch (paymentError) {
      await admin.from("bookings").update({ status: "cancelled" }).eq("id", booking.id).eq("status", "pending");
      throw paymentError;
    }
  } catch (error) {
    console.error("campaign-booking-init error:", error);
    return json({ error: error instanceof Error ? error.message : "Booking initialization failed" }, 500);
  }
});
