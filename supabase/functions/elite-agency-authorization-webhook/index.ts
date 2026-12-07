import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const url = Deno.env.get("SUPABASE_URL") ?? "";
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const paystackKey = Deno.env.get("PAYSTACK_SECRET_KEY") ?? "";
const admin = createClient(url, serviceKey, { auth: { persistSession: false } });
const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), {
  status, headers: { "content-type": "application/json", "cache-control": "no-store" },
});
async function paystack(path: string, method: string, body?: unknown) {
  const response = await fetch("https://api.paystack.co" + path, {
    method,
    headers: { authorization: "Bearer " + paystackKey, "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(20000),
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok || payload?.status !== true) {
    console.error("Paystack agency lifecycle request rejected", { path, status: response.status, message: payload?.message ?? null });
    throw new Error("paystack_request_failed");
  }
  return payload.data;
}
function fromHex(value: string) {
  if (!/^[0-9a-f]{64}$/i.test(value)) throw new Error("invalid_encryption_key");
  return new Uint8Array(value.match(/.{2}/g)!.map((v) => parseInt(v, 16)));
}
function toBase64(value: Uint8Array) {
  let binary = "";
  for (const byte of value) binary += String.fromCharCode(byte);
  return btoa(binary);
}
function fromBase64(value: string) {
  return Uint8Array.from(atob(value), (c) => c.charCodeAt(0));
}
async function encryptionKey() {
  const { data, error } = await admin.rpc("chatb2k_get_runtime_secret", { p_name: "PAYSTACK_AUTH_ENCRYPTION_KEY" });
  if (error || typeof data !== "string" || !data) throw new Error("authorization_encryption_key_unavailable");
  return crypto.subtle.importKey("raw", fromHex(data), "AES-GCM", false, ["encrypt", "decrypt"]);
}
async function encryptAuthorization(code: string) {
  const key = await encryptionKey();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(code));
  return { authorization_ciphertext: toBase64(new Uint8Array(ciphertext)), authorization_iv: toBase64(iv) };
}
async function decryptAuthorization(ciphertext: string, iv: string) {
  const key = await encryptionKey();
  const clear = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromBase64(iv) }, key, fromBase64(ciphertext));
  return new TextDecoder().decode(clear);
}
function sameSecret(a: string, b: string) {
  if (a.length !== b.length) return false;
  let result = 0;
  for (let i = 0; i < a.length; i++) result |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return result === 0;
}
async function createSubscriptionForRefundedAuthorization(row: any) {
  if (row.reusable !== true) {
    const { error } = await admin.from("elite_paystack_authorizations").update({
      subscription_status: "failed", updated_at: new Date().toISOString(),
    }).eq("id", row.id);
    if (error) throw error;
    return { subscription_created: false, authorization_usable: false };
  }
  const { data: claim, error: claimError } = await admin.from("elite_paystack_authorizations")
    .update({ subscription_status: "creating", updated_at: new Date().toISOString() })
    .eq("id", row.id).eq("refund_status", "processed").eq("subscription_status", "pending")
    .select("id,checkout_reference,customer_email,authorization_ciphertext,authorization_iv").maybeSingle();
  if (claimError) throw claimError;
  if (!claim) return { skipped: true };
  try {
    const { data: checkout, error: checkoutError } = await admin.from("elite_media_checkouts")
      .select("reference,email,offer_slug,offer_name,amount_ngn,paystack_plan_code,auth_user_id,metadata")
      .eq("reference", claim.checkout_reference).maybeSingle();
    if (checkoutError || !checkout?.paystack_plan_code) throw new Error("agency_checkout_plan_missing");
    const authorizationCode = await decryptAuthorization(claim.authorization_ciphertext, claim.authorization_iv);
    const trialStartedAt = new Date();
    const firstChargeAt = new Date(trialStartedAt.getTime() + 7 * 24 * 60 * 60 * 1000);
    const subscription = await paystack("/subscription", "POST", {
      customer: claim.customer_email,
      plan: checkout.paystack_plan_code,
      authorization: authorizationCode,
      start_date: firstChargeAt.toISOString(),
    });
    const subscriptionCode = String(subscription?.subscription_code ?? "");
    if (!subscriptionCode) throw new Error("paystack_subscription_code_missing");
    const now = new Date().toISOString();
    const { error: authUpdateError } = await admin.from("elite_paystack_authorizations").update({
      subscription_code: subscriptionCode,
      subscription_status: "active",
      trial_started_at: trialStartedAt.toISOString(),
      trial_ends_at: firstChargeAt.toISOString(),
      first_charge_at: firstChargeAt.toISOString(),
      updated_at: now,
    }).eq("id", claim.id);
    if (authUpdateError) throw authUpdateError;
    const checkoutMetadata = {
      ...(checkout.metadata ?? {}),
      authorization_refunded: true,
      trial_started_at: trialStartedAt.toISOString(),
      trial_ends_at: firstChargeAt.toISOString(),
      first_charge_at: firstChargeAt.toISOString(),
      paystack_subscription_code: subscriptionCode,
      subscription_status: "trialing",
    };
    const { error: checkoutUpdateError } = await admin.from("elite_media_checkouts").update({
      status: "trialing", paystack_subscription_code: subscriptionCode,
      metadata: checkoutMetadata, updated_at: now,
    }).eq("reference", checkout.reference);
    if (checkoutUpdateError) throw checkoutUpdateError;
    const { data: subscriber, error: subscriberLookupError } = await admin.from("resoflex_subscribers")
      .select("id,metadata,user_id").eq("reference", checkout.reference).maybeSingle();
    if (subscriberLookupError) throw subscriberLookupError;
    if (subscriber) {
      const { error: subscriberUpdateError } = await admin.from("resoflex_subscribers").update({
        metadata: {
          ...(subscriber.metadata ?? {}),
          paystack_subscription_code: subscriptionCode,
          subscription_status: "trialing",
          trial_started_at: trialStartedAt.toISOString(),
          trial_ends_at: firstChargeAt.toISOString(),
        },
        updated_at: now,
      }).eq("id", subscriber.id);
      if (subscriberUpdateError) throw subscriberUpdateError;
    }
    if (checkout.auth_user_id ?? subscriber?.user_id) {
      const { error: requestError } = await admin.from("elite_media_requests").update({
        status: "in_progress", subscription_status: "trialing",
        trial_starts_at: trialStartedAt.toISOString(), trial_ends_at: firstChargeAt.toISOString(),
        subscription_plan: checkout.offer_slug, billing_reference: checkout.reference, updated_at: now,
      }).eq("user_id", checkout.auth_user_id ?? subscriber.user_id)
        .eq("intent", "elite-" + checkout.offer_slug).in("status", ["pending", "approved", "in_progress"]);
      if (requestError) throw requestError;
    }
    return { subscription_created: true, trial_started_at: trialStartedAt.toISOString(), first_charge_at: firstChargeAt.toISOString() };
  } catch (error) {
    await admin.from("elite_paystack_authorizations").update({ subscription_status: "pending", updated_at: new Date().toISOString() }).eq("id", claim.id);
    throw error;
  }
}
Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return reply(405, { error: "method_not_allowed" });
  const authorization = req.headers.get("authorization") ?? "";
  if (!serviceKey || !sameSecret(authorization.replace(/^Bearer\s+/i, ""), serviceKey)) return reply(401, { error: "unauthorized" });
  if (!paystackKey.startsWith("sk_live_")) return reply(503, { error: "live_paystack_not_configured" });
  try {
    const event = await req.json();
    const data = event?.data ?? {};
    if (event?.event === "charge.success" && data?.metadata?.checkout_channel === "elite_agency_card_auth") {
      const reference = String(data.reference ?? "");
      const checkoutReference = String(data.metadata?.checkout_reference ?? "");
      const email = String(data.customer?.email ?? "").trim().toLowerCase();
      const expectedAmount = Number(data.metadata?.authorization_amount_kobo);
      if (!reference || !checkoutReference || !email || data.status !== "success" || data.currency !== "NGN" ||
          !Number.isSafeInteger(expectedAmount) || expectedAmount < 5000 || Number(data.amount) !== expectedAmount) {
        return reply(422, { error: "authorization_charge_mismatch" });
      }
      const verified = await paystack("/transaction/verify/" + encodeURIComponent(reference), "GET");
      if (verified?.status !== "success" || String(verified?.reference ?? "") !== reference ||
          verified?.currency !== "NGN" || Number(verified?.amount) !== expectedAmount ||
          String(verified?.customer?.email ?? "").trim().toLowerCase() !== email) {
        return reply(422, { error: "reusable_authorization_not_verified" });
      }
      const { data: checkout, error: checkoutError } = await admin.from("elite_media_checkouts")
        .select("reference,email,offer_slug,status,metadata").eq("reference", checkoutReference).maybeSingle();
      if (checkoutError) throw checkoutError;
      if (!checkout || checkout.email !== email || !String(checkout.offer_slug).startsWith("agency-") ||
          checkout.metadata?.recurring_consent !== true || checkout.metadata?.recurring_consent_version !== "elite-agency-recurring-v1") {
        return reply(404, { error: "agency_checkout_not_found" });
      }
      const reusable = verified.authorization?.reusable === true && Boolean(verified.authorization?.authorization_code);
      const encrypted = await encryptAuthorization(reusable ? String(verified.authorization.authorization_code) : "");
      const now = new Date().toISOString();
      const { error: insertError } = await admin.from("elite_paystack_authorizations").upsert({
        checkout_reference: checkoutReference,
        customer_email: email,
        ...encrypted,
        reusable,
        card_type: verified.authorization?.card_type ?? null,
        last4: verified.authorization?.last4 ?? null,
        exp_month: verified.authorization?.exp_month ?? null,
        exp_year: verified.authorization?.exp_year ?? null,
        bank: verified.authorization?.bank ?? null,
        country_code: verified.authorization?.country_code ?? null,
        signature_hash: verified.authorization?.signature ? await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(verified.authorization.signature))).then((d) => Array.from(new Uint8Array(d)).map((b) => b.toString(16).padStart(2, "0")).join("")) : null,
        verification_transaction_reference: reference,
        refund_status: "pending",
        subscription_status: reusable ? "pending" : "failed",
        recurring_consent_at: checkout.metadata?.recurring_consent_at ?? now,
        recurring_consent_version: "elite-agency-recurring-v1",
        verified_at: now,
        updated_at: now,
      }, { onConflict: "checkout_reference", ignoreDuplicates: true });
      if (insertError) throw insertError;
      const { data: authorizationRow, error: authorizationLookupError } = await admin.from("elite_paystack_authorizations")
        .select("id,refund_reference,refund_status").eq("checkout_reference", checkoutReference).maybeSingle();
      if (authorizationLookupError || !authorizationRow) throw new Error("agency_authorization_record_missing");
      if (authorizationRow.refund_reference || ["processing", "processed"].includes(String(authorizationRow.refund_status))) {
        return reply(200, { received: true, duplicate: true, refund_status: authorizationRow.refund_status });
      }
      const { data: refundClaim, error: refundClaimError } = await admin.from("elite_paystack_authorizations")
        .update({ refund_status: "processing", updated_at: new Date().toISOString() })
        .eq("id", authorizationRow.id).eq("refund_status", "pending").is("refund_reference", null)
        .select("id").maybeSingle();
      if (refundClaimError) throw refundClaimError;
      if (!refundClaim) return reply(200, { received: true, duplicate: true, refund_status: "processing" });
      let refund: any;
      try {
        refund = await paystack("/refund", "POST", {
          transaction: reference,
          amount: expectedAmount,
          customer_note: "Elite NG refundable card authorization verification",
          merchant_note: "Agency recurring authorization verification",
        });
      } catch (error) {
        await admin.from("elite_paystack_authorizations").update({ refund_status: "pending", updated_at: new Date().toISOString() }).eq("id", authorizationRow.id);
        throw error;
      }
      const refundReference = String(refund?.refund_reference ?? refund?.id ?? refund?.reference ?? "");
      const refundState = String(refund?.status ?? "processing").toLowerCase();
      const { error: authUpdateError } = await admin.from("elite_paystack_authorizations").update({
        refund_reference: refundReference || null,
        refund_status: refundReference && ["pending", "processing", "processed", "failed"].includes(refundState) ? refundState : "processing",
        updated_at: new Date().toISOString(),
      }).eq("id", authorizationRow.id);
      if (authUpdateError) throw authUpdateError;
      const { error: checkoutUpdateError } = await admin.from("elite_media_checkouts").update({
        status: "refund_pending",
        metadata: { ...(checkout.metadata ?? {}), authorization_transaction_reference: reference, authorization_amount_ngn: expectedAmount / 100, refund_reference: refundReference || null },
        updated_at: new Date().toISOString(),
      }).eq("reference", checkoutReference);
      const { error: paymentUpdateError } = await admin.from("payments").update({
        status: "success", paid_at: verified.paid_at ?? new Date().toISOString(),
        gateway_response: verified.gateway_response ?? null,
        metadata: { checkout_channel: "elite_agency_card_auth", checkout_reference: checkoutReference, refund_pending: true },
      }).eq("paystack_ref", reference);
      if (paymentUpdateError) throw paymentUpdateError;
      if (checkoutUpdateError) throw checkoutUpdateError;
      return reply(200, { received: true, refund_status: refund?.status ?? "pending" });
    }
    if (typeof event?.event === "string" && event.event.startsWith("refund.")) {
      const transactionReference = String(data.transaction_reference ?? "");
      if (!transactionReference) return reply(200, { received: true, ignored: true });
      const { data: auth, error: authError } = await admin.from("elite_paystack_authorizations")
        .select("*").eq("verification_transaction_reference", transactionReference).maybeSingle();
      if (authError) throw authError;
      if (!auth) return reply(200, { received: true, ignored: true });
      const refundStatus = String(data.status ?? event.event.slice("refund.".length)).toLowerCase();
      if (["pending", "processing", "processed", "failed"].includes(refundStatus)) {
        const { error: updateError } = await admin.from("elite_paystack_authorizations").update({
          refund_status: refundStatus, refund_reference: data.refund_reference ?? auth.refund_reference,
          updated_at: new Date().toISOString(),
        }).eq("id", auth.id);
        if (updateError) throw updateError;
      }
      if (refundStatus === "processed") {
        const result = await createSubscriptionForRefundedAuthorization({ ...auth, refund_status: "processed" });
        const { data: freshAuth, error: freshAuthError } = await admin.from("elite_paystack_authorizations")
          .select("subscription_status").eq("id", auth.id).maybeSingle();
        if (freshAuthError) throw freshAuthError;
        const { error: checkoutError } = await admin.from("elite_media_checkouts").update({
          status: freshAuth?.subscription_status === "active" ? "trialing" : freshAuth?.subscription_status === "failed" ? "authorization_failed" : "refund_processed",
          updated_at: new Date().toISOString(),
        }).eq("reference", auth.checkout_reference);
        if (checkoutError) throw checkoutError;
        const { error: paymentError } = await admin.from("payments").update({
          status: "refunded", reconciled: true, reconciled_at: new Date().toISOString(),
          metadata: { checkout_channel: "elite_agency_card_auth", checkout_reference: auth.checkout_reference, refund_status: "processed" },
        }).eq("paystack_ref", transactionReference);
        if (paymentError) throw paymentError;
        return reply(200, { received: true, refund_status: "processed", ...result });
      }
      if (refundStatus === "failed" || refundStatus === "needs-attention") {
        const { error: checkoutError } = await admin.from("elite_media_checkouts")
          .update({ status: "authorization_refund_failed", updated_at: new Date().toISOString() })
          .eq("reference", auth.checkout_reference);
        if (checkoutError) throw checkoutError;
        const { error: paymentError } = await admin.from("payments").update({
          status: "refund_failed",
          metadata: { checkout_channel: "elite_agency_card_auth", checkout_reference: auth.checkout_reference, refund_status: refundStatus },
        }).eq("paystack_ref", transactionReference);
        if (paymentError) throw paymentError;
      }
      return reply(200, { received: true, refund_status: refundStatus });
    }
    return reply(200, { received: true, ignored: true });
  } catch (error) {
    console.error("Elite agency authorization webhook failed", String(error));
    return reply(500, { error: "agency_authorization_processing_failed" });
  }
});