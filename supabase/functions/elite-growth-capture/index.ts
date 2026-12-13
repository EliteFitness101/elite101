import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const db = createClient(supabaseUrl, serviceKey);
const cors = {
  "Access-Control-Allow-Origin": "https://elite.resofit.fit",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: cors });
const clean = (value: unknown, max: number) => typeof value === "string" ? value.trim().slice(0, max) : "";
const allowedEventTypes = new Set(["landing_view", "cta_click", "form_started", "form_submitted"]);

async function sha(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest)).map((v) => v.toString(16).padStart(2, "0")).join("");
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ ok: false, message: "POST required" }, 405);
  try {
    const body = await req.json();
    const ip = (req.headers.get("cf-connecting-ip") || req.headers.get("x-forwarded-for") || "unknown").split(",")[0].trim();
    const ipHash = await sha(ip);
    const userAgent = clean(req.headers.get("user-agent"), 500);
    const mode = clean(body.mode, 30);

    if (mode === "event") {
      if (ip !== "unknown") {
        const { count } = await db.from("elite_growth_events").select("id", { count: "exact", head: true })
          .eq("ip_hash", ipHash).gte("created_at", new Date(Date.now() - 3600000).toISOString());
        if ((count ?? 0) >= 120) return json({ ok: false, message: "Event limit reached." }, 429);
      }
      const eventType = clean(body.event_type, 40);
      const audience = clean(body.audience, 20);
      if (!allowedEventTypes.has(eventType) || !["host", "supporter"].includes(audience)) {
        return json({ ok: false, message: "Invalid campaign event." }, 400);
      }
      const campaignId = clean(body.campaign_id, 50) || null;
      if (campaignId) {
        const { data: campaign, error } = await db.from("elite_growth_campaigns")
          .select("id,status,audience,starts_at,ends_at").eq("id", campaignId).maybeSingle();
        if (error || !campaign || campaign.status !== "active" || campaign.audience !== audience ||
          (campaign.starts_at && new Date(campaign.starts_at) > new Date()) ||
          (campaign.ends_at && new Date(campaign.ends_at) <= new Date())) {
          return json({ ok: false, message: "Campaign is not active." }, 404);
        }
      }
      const { error } = await db.from("elite_growth_events").insert({
        campaign_id: campaignId,
        event_type: eventType,
        audience,
        session_id: clean(body.session_id, 100) || null,
        source: clean(body.source, 120) || "elite.resofit.fit",
        utm_source: clean(body.utm_source, 120) || null,
        utm_medium: clean(body.utm_medium, 120) || null,
        utm_campaign: clean(body.utm_campaign, 160) || null,
        utm_content: clean(body.utm_content, 160) || null,
        referral_code: clean(body.referral_code, 80) || null,
        ip_hash: ipHash,
      });
      if (error) throw error;
      return json({ ok: true });
    }

    if (mode !== "supporter_lead") return json({ ok: false, message: "Unsupported request." }, 400);
    const fullName = clean(body.full_name, 100);
    const email = clean(body.email, 255).toLowerCase();
    const phone = clean(body.phone, 25);
    const country = clean(body.country, 80) || "Nigeria";
    const interest = clean(body.interest, 500);
    const preferredContact = clean(body.preferred_contact, 20);
    const campaignId = clean(body.campaign_id, 50) || null;
    if (fullName.length < 2 || (!email && !phone) ||
      (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) ||
      (phone && phone.length < 7) || interest.length < 3 ||
      !["email", "phone", "whatsapp", "telegram"].includes(preferredContact) ||
      (preferredContact === "email" && !email) ||
      ((preferredContact === "phone" || preferredContact === "whatsapp") && !phone) ||
      body.privacy_consent !== true || body.age_confirmed !== true) {
      return json({ ok: false, message: "Complete the required fields, contact details, age confirmation and privacy consent." }, 400);
    }
    if (ip !== "unknown") {
      const { count } = await db.from("elite_supporter_leads").select("id", { count: "exact", head: true })
        .eq("ip_hash", ipHash).gte("created_at", new Date(Date.now() - 3600000).toISOString());
      if ((count ?? 0) >= 8) return json({ ok: false, message: "Please wait before submitting another enquiry." }, 429);
    }

    if (campaignId) {
      const { data: campaign, error } = await db.from("elite_growth_campaigns")
        .select("id,status,audience,starts_at,ends_at").eq("id", campaignId).maybeSingle();
      if (error || !campaign || campaign.status !== "active" || campaign.audience !== "supporter" ||
        (campaign.starts_at && new Date(campaign.starts_at) > new Date()) ||
        (campaign.ends_at && new Date(campaign.ends_at) <= new Date())) {
        return json({ ok: false, message: "This campaign is no longer active." }, 404);
      }
    }

    if (email) {
      const { data: existingEmail } = await db.from("elite_supporter_leads").select("id").eq("email", email).neq("status", "opted_out").limit(1).maybeSingle();
      if (existingEmail) return json({ ok: false, message: "An active supporter enquiry already exists for this email." }, 409);
    }
    if (phone) {
      const { data: existingPhone } = await db.from("elite_supporter_leads").select("id").eq("phone", phone).neq("status", "opted_out").limit(1).maybeSingle();
      if (existingPhone) return json({ ok: false, message: "An active supporter enquiry already exists for this phone number." }, 409);
    }

    const reference = "ELITES-" + crypto.randomUUID().replaceAll("-", "").slice(0, 10).toUpperCase();
    const marketingConsent = body.marketing_consent === true;
    const now = new Date().toISOString();
    const { data, error } = await db.from("elite_supporter_leads").insert({
      reference_code: reference,
      full_name: fullName,
      email: email || null,
      phone: phone || null,
      country,
      interest,
      preferred_contact: preferredContact,
      campaign_id: campaignId,
      source: clean(body.source, 120) || "elite.resofit.fit",
      utm_source: clean(body.utm_source, 120) || null,
      utm_medium: clean(body.utm_medium, 120) || null,
      utm_campaign: clean(body.utm_campaign, 160) || null,
      utm_content: clean(body.utm_content, 160) || null,
      utm_term: clean(body.utm_term, 160) || null,
      referral_code: clean(body.referral_code, 80) || null,
      privacy_consent: true,
      privacy_consent_at: now,
      marketing_consent: marketingConsent,
      marketing_consent_at: marketingConsent ? now : null,
      age_confirmed: true,
      ip_hash: ipHash,
      user_agent: userAgent,
    }).select("id,reference_code").single();
    if (error) throw error;
    await db.from("elite_growth_events").insert({
      campaign_id: campaignId,
      event_type: "form_submitted",
      audience: "supporter",
      source: clean(body.source, 120) || "elite.resofit.fit",
      utm_source: clean(body.utm_source, 120) || null,
      utm_medium: clean(body.utm_medium, 120) || null,
      utm_campaign: clean(body.utm_campaign, 160) || null,
      utm_content: clean(body.utm_content, 160) || null,
      referral_code: clean(body.referral_code, 80) || null,
      ip_hash: ipHash,
    });
    return json({ ok: true, reference: data.reference_code });
  } catch (error) {
    console.error("elite-growth-capture failed", error);
    return json({ ok: false, message: "Your enquiry could not be confirmed. Please try again later." }, 500);
  }
});
