import { createClient } from "npm:@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const PAYSTACK_SECRET_KEY = Deno.env.get("PAYSTACK_SECRET_KEY") ?? "";
const admin = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });
const allowedOrigins = new Set(["https://elite.resofit.fit", "https://elite101.vercel.app"]);
const offers = {
  "highlight-launch-pack": { name: "Highlight Launch Pack", usd: 49, interval: "once" },
  "creator-starter": { name: "Starter", usd: 9, interval: "monthly" },
  "creator-pro": { name: "Pro", usd: 19, interval: "monthly" },
  "agency-workspace": { name: "Agency Workspace", usd: 99, interval: "monthly" },
  "agency-production-retainer": { name: "Agency Production", usd: 300, interval: "monthly" },
} as const;
const json = (status: number, body: unknown, origin: string) => new Response(JSON.stringify(body), {
  status, headers: {
    "Content-Type": "application/json", "Cache-Control": "no-store",
    "Access-Control-Allow-Origin": origin, "Vary": "Origin",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  },
});
async function paystack(path: string, method: string, body?: unknown) {
  const response = await fetch("https://api.paystack.co" + path, {
    method, headers: { Authorization: `Bearer ${PAYSTACK_SECRET_KEY}`, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(15000),
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload?.status) throw new Error("paystack_api_rejected");
  return payload.data;
}
async function getNgnPerUsd() {
  const response = await fetch("https://open.er-api.com/v6/latest/USD", { signal: AbortSignal.timeout(10000) });
  if (!response.ok) throw new Error("fx_unavailable");
  const data = await response.json();
  const rate = Number(data?.rates?.NGN);
  const updated = Number(data?.time_last_update_unix);
  if (data?.result !== "success" || !Number.isFinite(rate) || rate <= 0 || !Number.isFinite(updated) ||
      Date.now() / 1000 - updated > 86400 || updated > Date.now() / 1000 + 300) throw new Error("fx_quote_stale");
  return { rate, updatedAt: new Date(updated * 1000).toISOString() };
}
Deno.serve(async (req: Request) => {
  const requestOrigin = (req.headers.get("origin") ?? "").replace(/\/$/, "");
  const origin = allowedOrigins.has(requestOrigin) ? requestOrigin : "https://elite.resofit.fit";
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: {
    "Access-Control-Allow-Origin": origin, "Vary": "Origin",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  }});
  if (req.method === "GET") {
    try {
      const [{ data: encryptionKey, error: encryptionError }, { error: databaseError }, fx] = await Promise.all([
        admin.rpc("chatb2k_get_runtime_secret", { p_name: "PAYSTACK_AUTH_ENCRYPTION_KEY" }),
        admin.from("elite_media_checkouts").select("reference").limit(1),
        getNgnPerUsd(),
      ]);
      let paystackReachable = false;
      if (PAYSTACK_SECRET_KEY.startsWith("sk_live_")) {
        await paystack("/bank?country=nigeria&perPage=1", "GET");
        paystackReachable = true;
      }
      const checks = {
        live_paystack_key_configured: PAYSTACK_SECRET_KEY.startsWith("sk_live_"),
        paystack_api_reachable: paystackReachable,
        authorization_encryption_key_configured: !encryptionError && typeof encryptionKey === "string" && /^[0-9a-f]{64}$/i.test(encryptionKey),
        database_connected: !databaseError,
        fresh_ngn_fx_quote: Boolean(fx?.rate && fx?.updatedAt),
      };
      const ok = Object.values(checks).every(Boolean);
      return json(ok ? 200 : 503, { ok, service: "elite-media-checkout", checks, fx_quote_updated_at: fx.updatedAt, checked_at: new Date().toISOString() }, origin);
    } catch (error) {
      return json(503, { ok: false, service: "elite-media-checkout", error: "health_check_failed", checked_at: new Date().toISOString() }, origin);
    }
  }
  if (req.method !== "POST") return json(405, { error: "method_not_allowed" }, origin);
  if (!PAYSTACK_SECRET_KEY.startsWith("sk_live_")) return json(503, { error: "live_checkout_not_configured" }, origin);
  try {
    const body = await req.json();
    const slug = String(body?.offer_slug ?? "");
    const offer = offers[slug as keyof typeof offers];
    if (!offer) return json(400, { error: "invalid_offer" }, origin);
    const requiresRecurringAuthorization = offer.interval === "monthly";
    if (requiresRecurringAuthorization && body?.recurring_consent !== true)
      return json(400, { error: "recurring_consent_required" }, origin);
    if (requiresRecurringAuthorization) {
      const { data: encryptionKey, error: encryptionKeyError } = await admin.rpc("chatb2k_get_runtime_secret", { p_name: "PAYSTACK_AUTH_ENCRYPTION_KEY" });
      if (encryptionKeyError || typeof encryptionKey !== "string" || !/^[0-9a-f]{64}$/i.test(encryptionKey))
        return json(503, { error: "recurring_card_authorization_not_configured" }, origin);
    }
    const bearer = req.headers.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
    if (!bearer) return json(401, { error: "verified_account_required" }, origin);
    const { data: { user }, error: authError } = await admin.auth.getUser(bearer);
    if (authError || !user || !user.email || !user.email_confirmed_at)
      return json(401, { error: "verified_account_required" }, origin);
    const email = user.email.trim().toLowerCase().slice(0, 255);
    const suppliedEmail = String(body?.email ?? "").trim().toLowerCase().slice(0, 255);
    if (suppliedEmail && suppliedEmail !== email)
      return json(409, { error: "checkout_email_must_match_verified_account" }, origin);
    const fullName = String(body?.name ?? user.user_metadata?.display_name ?? user.user_metadata?.full_name ?? "").trim().slice(0, 120);
    const phone = String(body?.phone ?? "").trim().slice(0, 32);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || fullName.length < 2 || phone.length < 7)
      return json(400, { error: "valid_name_and_phone_required" }, origin);
    const authUserId: string = user.id;
    if (requiresRecurringAuthorization) {
      const { data: existingCheckout, error: existingCheckoutError } = await admin.from("elite_media_checkouts")
        .select("reference,status").eq("auth_user_id", authUserId).eq("offer_slug", slug)
        .in("status", ["authorization_pending", "refund_pending", "authorization_refund_failed", "trialing"]).limit(1).maybeSingle();
      if (existingCheckoutError) throw existingCheckoutError;
      if (existingCheckout) return json(409, { error: "recurring_subscription_already_pending", reference: existingCheckout.reference, status: existingCheckout.status }, origin);
    }
    const attributionKeys = ["utm_source","utm_medium","utm_campaign","utm_term","utm_content","gclid","gbraid","wbraid","fbclid","ttclid"];
    const attribution = body?.attribution && typeof body.attribution === "object" && !Array.isArray(body.attribution)
      ? Object.fromEntries(Object.entries(body.attribution)
          .filter(([key, value]) => attributionKeys.includes(key) && typeof value === "string")
          .map(([key, value]) => [key, String(value).slice(0, 500)]))
      : {};
    const fx = await getNgnPerUsd();
    const amountNgn = Math.round(offer.usd * fx.rate);
    const amountKobo = amountNgn * 100;
    const authorizationAmountNgn = requiresRecurringAuthorization ? Math.max(50, Math.round(fx.rate)) : amountNgn;
    const transactionAmountKobo = authorizationAmountNgn * 100;
    const reference = `ELITE-${Date.now()}-${crypto.randomUUID().replace(/-/g, "").slice(0, 16).toUpperCase()}`;
    let planCode: string | null = null;
    if (offer.interval === "monthly") {
      const planName = `ELITE:${slug}:${amountNgn}:monthly`;
      const plans = await paystack("/plan?perPage=100&interval=monthly", "GET");
      const existing = (Array.isArray(plans) ? plans : []).find((p: any) =>
        p?.name === planName && Number(p?.amount) === amountKobo && p?.interval === "monthly" && p?.currency === "NGN");
      if (existing?.plan_code) planCode = String(existing.plan_code);
      else {
        const created = await paystack("/plan", "POST", {
          name: planName, description: `Elite NG ${offer.name} monthly subscription`,
          amount: amountKobo, interval: "monthly", currency: "NGN",
          send_invoices: true, send_sms: false,
        });
        planCode = String(created?.plan_code ?? "");
        if (!planCode) throw new Error("paystack_plan_creation_failed");
      }
    }
    const metadata = {
      checkout_channel: requiresRecurringAuthorization ? "elite_recurring_card_auth" : "elite_media_paystack",
      checkout_reference: reference, sku: `ELITE-${slug.toUpperCase()}`,
      authorization_amount_ngn: requiresRecurringAuthorization ? authorizationAmountNgn : null,
      authorization_amount_kobo: requiresRecurringAuthorization ? transactionAmountKobo : null,
      recurring_consent: requiresRecurringAuthorization,
      recurring_consent_at: requiresRecurringAuthorization ? new Date().toISOString() : null,
      recurring_consent_version: requiresRecurringAuthorization ? "elite-recurring-v2" : null,
      product_name: offer.name, offer_slug: slug, billing_interval: offer.interval,
      amount_usd_listed: offer.usd, amount_ngn: amountNgn, fx_rate_ngn_per_usd: fx.rate,
      fx_source_updated_at: fx.updatedAt, paystack_plan_code: planCode, auth_user_id: authUserId,
      customer_name: fullName, phone, canonical_origin: "https://elite.resofit.fit/monetization", attribution,
    };
    const { error: checkoutErr } = await admin.from("elite_media_checkouts").insert({
      reference, auth_user_id: authUserId, email, full_name: fullName, phone,
      offer_slug: slug, offer_name: offer.name, amount_ngn: amountNgn,
      billing_interval: offer.interval, paystack_plan_code: planCode,
      status: requiresRecurringAuthorization ? "authorization_pending" : "pending", metadata,
    });
    if (checkoutErr) throw new Error("checkout_persistence_failed");
    const rsid = `ELITE-${crypto.randomUUID().slice(0, 12).toUpperCase()}`;
    const subscriberMetadata = { ...metadata, rsid, rsid_source: "elite_checkout" };
    const { error: subscriberErr } = await admin.from("resoflex_subscribers").insert({
      rsid, reference, email, full_name: fullName, phone, product_id: metadata.sku,
      product_name: offer.name, amount_paid: amountNgn, currency: "NGN",
      payment_status: "pending", user_id: authUserId, metadata: subscriberMetadata,
      created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
    });
    if (subscriberErr) {
      await admin.from("elite_media_checkouts").update({ status: "failed", updated_at: new Date().toISOString() }).eq("reference", reference);
      throw new Error("checkout_order_persistence_failed");
    }
    const { error: paymentErr } = await admin.from("payments").insert({
      user_id: authUserId, amount: authorizationAmountNgn, currency: "NGN", status: "pending",
      plan_type: requiresRecurringAuthorization ? "Recurring refundable card authorization" : offer.name,
      paystack_ref: reference, rsid, customer_email: email,
      product_sku: metadata.sku, funnel_origin: "elite_media",
      gross_amount: transactionAmountKobo,
      settlement_status: "pending", reconciled: false, metadata: subscriberMetadata,
    });
    if (paymentErr) {
      await admin.from("elite_media_checkouts").update({ status: "failed", updated_at: new Date().toISOString() }).eq("reference", reference);
      await admin.from("resoflex_subscribers").update({ payment_status: "failed", updated_at: new Date().toISOString() }).eq("reference", reference);
      throw new Error("payment_ledger_persistence_failed");
    }
    const payBody: Record<string, unknown> = {
      email, amount: transactionAmountKobo, currency: "NGN", reference,
      callback_url: "https://elite.resofit.fit/checkout?payment=return",
      metadata: { ...subscriberMetadata, custom_fields: [
        { display_name: "Offer", variable_name: "offer", value: offer.name },
        { display_name: "Billing", variable_name: "billing_interval", value: offer.interval },
        { display_name: "RSID", variable_name: "rsid", value: rsid },
      ] },
      channels: offer.interval === "monthly" ? ["card"] : ["card", "bank", "ussd", "bank_transfer", "mobile_money"],
    };
    if (planCode && !requiresRecurringAuthorization) payBody.plan = planCode;
    let transaction: any;
    try {
      transaction = await paystack("/transaction/initialize", "POST", payBody);
      if (!transaction?.authorization_url) throw new Error("paystack_authorization_url_missing");
    } catch (initializeError) {
      await admin.from("elite_media_checkouts").update({ status: "failed", updated_at: new Date().toISOString() }).eq("reference", reference);
      await admin.from("resoflex_subscribers").update({ payment_status: "failed", updated_at: new Date().toISOString() }).eq("reference", reference);
      await admin.from("payments").update({ status: "failed", reconciled: true, reconciled_at: new Date().toISOString() }).eq("paystack_ref", reference);
      throw initializeError;
    }
    await admin.from("elite_media_checkouts").update({ updated_at: new Date().toISOString() }).eq("reference", reference);
    return json(200, {
      ok: true, reference, authorization_url: transaction.authorization_url,
      offer: offer.name, billing_interval: offer.interval, amount_ngn: amountNgn,
      currency: "NGN", fx_rate_ngn_per_usd: fx.rate, fx_source_updated_at: fx.updatedAt,
      authorization_amount_ngn: requiresRecurringAuthorization ? authorizationAmountNgn : null,
      recurring_amount_ngn: requiresRecurringAuthorization ? amountNgn : null,
      trial_days: requiresRecurringAuthorization ? 7 : null,
    }, origin);
  } catch (error) {
    console.error("elite-media-checkout failed", String(error));
    return json(502, { error: error instanceof Error && error.message === "live_checkout_not_configured" ? error.message : "checkout_initialization_failed" }, origin);
  }
});