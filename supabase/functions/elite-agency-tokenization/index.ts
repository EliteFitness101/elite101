import { createClient } from "npm:@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const PAYSTACK_SECRET_KEY = Deno.env.get("PAYSTACK_SECRET_KEY") ?? "";
const admin = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });
const allowedOrigins = new Set(["https://elite.resofit.fit", "https://elite101.vercel.app"]);
const offers = {
  "agency-workspace": { name: "Agency Workspace", usd: 99 },
  "agency-production-retainer": { name: "Agency Production", usd: 300 },
} as const;
const json = (status: number, body: unknown, origin: string) => new Response(JSON.stringify(body), {
  status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store",
    "Access-Control-Allow-Origin": origin, "Vary": "Origin",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS" },
});
async function paystack(path: string, method: string, body?: unknown) {
  const response = await fetch("https://api.paystack.co" + path, {
    method, headers: { Authorization: `Bearer ${PAYSTACK_SECRET_KEY}`, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(15000),
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload?.status) throw new Error("paystack_api_rejected");
  return payload.data;
}
async function fx() {
  const response = await fetch("https://open.er-api.com/v6/latest/USD", { signal: AbortSignal.timeout(10000) });
  if (!response.ok) throw new Error("fx_unavailable");
  const data = await response.json();
  const rate = Number(data?.rates?.NGN), updated = Number(data?.time_last_update_unix);
  if (data?.result !== "success" || !Number.isFinite(rate) || rate <= 0 ||
      !Number.isFinite(updated) || Date.now()/1000-updated > 86400 || updated > Date.now()/1000+300)
    throw new Error("fx_quote_stale");
  return { rate, updatedAt: new Date(updated*1000).toISOString() };
}
Deno.serve(async (req: Request) => {
  const requestOrigin = (req.headers.get("origin") ?? "").replace(/\/$/, "");
  const origin = allowedOrigins.has(requestOrigin) ? requestOrigin : "https://elite.resofit.fit";
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: {
    "Access-Control-Allow-Origin": origin, "Vary": "Origin",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS" } });
  if (req.method !== "POST") return json(405, { error: "method_not_allowed" }, origin);
  if (!PAYSTACK_SECRET_KEY.startsWith("sk_live_")) return json(503, { error: "live_checkout_not_configured" }, origin);
  try {
    const bearer = req.headers.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
    if (!bearer) return json(401, { error: "verified_account_required" }, origin);
    const { data: { user }, error: authError } = await admin.auth.getUser(bearer);
    if (authError || !user?.email || !user.email_confirmed_at)
      return json(401, { error: "verified_account_required" }, origin);
    const body = await req.json();
    const action = String(body?.action ?? "initialize");
    if (action === "status") {
      const reference = String(body?.reference ?? "").trim();
      if (!reference) return json(400, { error: "reference_required" }, origin);
      const { data: authorization, error: authorizationError } = await admin.from("elite_paystack_authorizations")
        .select("checkout_reference,refund_status,subscription_status,first_charge_at")
        .eq("verification_transaction_reference", reference).maybeSingle();
      if (authorizationError) throw authorizationError;
      if (!authorization) {
        const { data: payment, error: paymentError } = await admin.from("payments")
          .select("status,user_id").eq("paystack_ref", reference).maybeSingle();
        if (paymentError) throw paymentError;
        if (payment && payment.user_id !== user.id) return json(404, { error: "authorization_not_found" }, origin);
        return json(200, { ok: true, status: payment?.status === "failed" ? "authorization_failed" : "pending", refund_status: null }, origin);
      }
      const { data: checkout, error: checkoutError } = await admin.from("elite_media_checkouts")
        .select("status,offer_name,amount_ngn,billing_interval,auth_user_id").eq("reference", authorization.checkout_reference).maybeSingle();
      if (checkoutError) throw checkoutError;
      if (!checkout || checkout.auth_user_id !== user.id) return json(404, { error: "authorization_not_found" }, origin);
      const status = checkout.status === "trialing" && authorization.refund_status === "processed" && authorization.subscription_status === "active"
        ? "scheduled" : checkout.status === "authorization_refund_failed" ? "manual_review" : checkout.status;
      return json(200, { ok: true, status, offer_name: checkout.offer_name, amount_ngn: checkout.amount_ngn,
        billing_interval: checkout.billing_interval, refund_status: authorization.refund_status,
        subscription_status: authorization.subscription_status, subscription_start_at: authorization.first_charge_at }, origin);
    }
    const slug = String(body?.offer_slug ?? "");
    const offer = offers[slug as keyof typeof offers];
    if (!offer) return json(400, { error: "invalid_offer" }, origin);
    if (body?.recurring_consent !== true || body?.tokenization_consent !== true)
      return json(400, { error: "explicit_billing_and_refund_consent_required" }, origin);
    const { data: existingCheckout, error: existingCheckoutError } = await admin.from("elite_media_checkouts")
      .select("reference,status").eq("auth_user_id", user.id).eq("offer_slug", slug)
      .in("status", ["authorization_pending", "refund_pending", "authorization_refund_failed", "trialing"]).limit(1).maybeSingle();
    if (existingCheckoutError) throw existingCheckoutError;
    if (existingCheckout) return json(409, { error: "agency_subscription_already_pending", reference: existingCheckout.reference, status: existingCheckout.status }, origin);
    const email = user.email.trim().toLowerCase().slice(0,255);
    const name = String(body?.name ?? user.user_metadata?.display_name ?? user.user_metadata?.full_name ?? "").trim().slice(0,120);
    const phone = String(body?.phone ?? "").trim().slice(0,32);
    if (name.length < 2 || phone.length < 7) return json(400, { error: "valid_name_and_phone_required" }, origin);
    const quote = await fx();
    const subscriptionAmountNgn = Math.round(offer.usd * quote.rate);
    // Nigerian integration is charged in NGN only. The $1 equivalent is floored at Paystack's NGN 50 minimum.
    const tokenizationAmountNgn = Math.max(50, Math.round(quote.rate));
    const tokenizationAmountKobo = tokenizationAmountNgn * 100;
    const planName = `ELITE:${slug}:${subscriptionAmountNgn}:monthly`;
    const plans = await paystack("/plan?perPage=100&interval=monthly", "GET");
    const existing = (Array.isArray(plans) ? plans : []).find((p: any) =>
      p?.name === planName && Number(p?.amount) === subscriptionAmountNgn * 100 &&
      p?.interval === "monthly" && p?.currency === "NGN");
    let planCode = existing?.plan_code ? String(existing.plan_code) : "";
    if (!planCode) {
      const created = await paystack("/plan", "POST", {
        name: planName, description: `Elite NG ${offer.name} monthly subscription`,
        amount: subscriptionAmountNgn * 100, interval: "monthly", currency: "NGN",
        send_invoices: true, send_sms: false,
      });
      planCode = String(created?.plan_code ?? "");
      if (!planCode) throw new Error("paystack_plan_creation_failed");
    }
    const checkoutReference = `ELITE-AGENCY-${crypto.randomUUID().slice(0,16).toUpperCase()}`;
    const tokenizationReference = `ELITE-TOKEN-${crypto.randomUUID().slice(0,16).toUpperCase()}`;
    const metadata = {
      checkout_channel: "elite_agency_card_auth", checkout_reference: checkoutReference,
      authorization_amount_ngn: tokenizationAmountNgn, authorization_amount_kobo: tokenizationAmountKobo,
      recurring_consent: true, recurring_consent_at: new Date().toISOString(),
      recurring_consent_version: "elite-agency-recurring-v1",
      sku: `ELITE-${slug.toUpperCase()}`, product_name: offer.name, offer_slug: slug,
      billing_interval: "monthly", amount_usd_listed: offer.usd, amount_ngn: subscriptionAmountNgn,
      fx_rate_ngn_per_usd: quote.rate, fx_source_updated_at: quote.updatedAt,
      paystack_plan_code: planCode, auth_user_id: user.id, customer_name: name, phone,
      canonical_origin: "https://elite.resofit.fit/monetization",
      tokenization: { reference: tokenizationReference, amount_ngn: tokenizationAmountNgn, amount_kobo: tokenizationAmountKobo, refund_required: true },
      attribution: body?.attribution && typeof body.attribution === "object" && !Array.isArray(body.attribution) ? Object.fromEntries(Object.entries(body.attribution).filter(([key, value]) => ["utm_source","utm_medium","utm_campaign","utm_term","utm_content","gclid","gbraid","wbraid","fbclid","ttclid"].includes(key) && typeof value === "string").map(([key, value]) => [key, String(value).slice(0, 500)])) : {},
    };
    const { error: checkoutError } = await admin.from("elite_media_checkouts").insert({
      reference: checkoutReference, auth_user_id: user.id, email, full_name: name, phone,
      offer_slug: slug, offer_name: offer.name, amount_ngn: subscriptionAmountNgn,
      billing_interval: "monthly", paystack_plan_code: planCode, status: "authorization_pending", metadata,
    });
    if (checkoutError) throw new Error("checkout_persistence_failed");
    const rsid = `ELITE-${crypto.randomUUID().slice(0,12).toUpperCase()}`;
    const { error: subscriberError } = await admin.from("resoflex_subscribers").insert({
      rsid, reference: checkoutReference, email, full_name: name, phone,
      product_id: `ELITE-${slug.toUpperCase()}`, product_name: offer.name,
      amount_paid: subscriptionAmountNgn, currency: "NGN", payment_status: "pending",
      user_id: user.id, metadata: { ...metadata, rsid, rsid_source: "elite_agency_tokenization" },
      created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
    });
    if (subscriberError) {
      await admin.from("elite_media_checkouts").delete().eq("reference", checkoutReference);
      throw new Error("subscriber_persistence_failed");
    }
    const { error: paymentError } = await admin.from("payments").insert({
      user_id: user.id, amount: tokenizationAmountNgn, currency: "NGN", status: "pending",
      plan_type: "Agency refundable card authorization", paystack_ref: tokenizationReference, rsid,
      customer_email: email, product_sku: metadata.sku, funnel_origin: "elite_media",
      gross_amount: tokenizationAmountKobo, settlement_status: "pending", reconciled: false,
      metadata: { ...metadata, tokenization_reference: tokenizationReference },
    });
    if (paymentError) {
      await admin.from("elite_media_checkouts").update({ status: "failed", updated_at: new Date().toISOString() }).eq("reference", checkoutReference);
      await admin.from("resoflex_subscribers").update({ payment_status: "failed", updated_at: new Date().toISOString() }).eq("reference", checkoutReference);
      throw new Error("payment_ledger_persistence_failed");
    }
    let transaction: any;
    try {
      transaction = await paystack("/transaction/initialize", "POST", {
      email, amount: tokenizationAmountKobo, currency: "NGN", reference: tokenizationReference,
      callback_url: `https://elite.resofit.fit/checkout?payment=agency-tokenization-return&reference=${encodeURIComponent(tokenizationReference)}`,
      channels: ["card"],
      metadata: { checkout_channel: "elite_agency_card_auth", tokenization_reference: tokenizationReference, authorization_amount_kobo: tokenizationAmountKobo,
        checkout_reference: checkoutReference, auth_user_id: user.id, offer_slug: slug,
        amount_ngn: tokenizationAmountNgn, subscription_amount_ngn: subscriptionAmountNgn,
        paystack_plan_code: planCode, customer_email: email },
      });
      if (!transaction?.authorization_url) throw new Error("paystack_authorization_url_missing");
    } catch (initializeError) {
      await admin.from("elite_media_checkouts").update({ status: "failed", updated_at: new Date().toISOString() }).eq("reference", checkoutReference);
      await admin.from("resoflex_subscribers").update({ payment_status: "failed", updated_at: new Date().toISOString() }).eq("reference", checkoutReference);
      await admin.from("payments").update({ status: "failed", reconciled: true, reconciled_at: new Date().toISOString() }).eq("paystack_ref", tokenizationReference);
      throw initializeError;
    }
    return json(200, { ok: true, authorization_url: transaction.authorization_url,
      reference: tokenizationReference, checkout_reference: checkoutReference,
      tokenization_amount_ngn: tokenizationAmountNgn, subscription_amount_ngn: subscriptionAmountNgn,
      currency: "NGN", fx_rate_ngn_per_usd: quote.rate, fx_source_updated_at: quote.updatedAt }, origin);
  } catch (error) {
    console.error("elite-agency-tokenization failed", String(error));
    return json(502, { error: "agency_tokenization_initialization_failed" }, origin);
  }
});
