import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const EXPECTED_SHOP = "w7hm0i-8w.myshopify.com";
const encoder = new TextEncoder();
const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
}
function decodeBase64(value: string): Uint8Array | null {
  try { return Uint8Array.from(atob(value), (c) => c.charCodeAt(0)); } catch { return null; }
}
function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0; for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}
async function verifyHmac(rawBody: string, supplied: string, secret: string): Promise<boolean> {
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const digest = new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(rawBody)));
  const provided = decodeBase64(supplied);
  return provided !== null && constantTimeEqual(digest, provided);
}
function safeAddress(value: any) {
  if (!value || typeof value !== "object") return null;
  return {
    name: [value.first_name, value.last_name].filter(Boolean).join(" ").slice(0, 160),
    address1: String(value.address1 ?? "").slice(0, 240),
    address2: String(value.address2 ?? "").slice(0, 240),
    city: String(value.city ?? "").slice(0, 120),
    province: String(value.province ?? "").slice(0, 120),
    zip: String(value.zip ?? "").slice(0, 40),
    country: String(value.country ?? "").slice(0, 120),
    country_code: String(value.country_code ?? "").slice(0, 8),
    phone: String(value.phone ?? "").slice(0, 40),
  };
}
async function createFulfillmentRecords(order: any, email: string, customerName: string, currency: string, lineItems: any[]) {
  const skus = [...new Set(lineItems.map((item) => String(item.sku ?? "").trim()).filter(Boolean))];
  if (!skus.length) return { mapped: 0, unmapped: lineItems.length };
  const { data: storeProducts, error } = await admin.from("store_products")
    .select("id,source_product_sku,title,price,currency,fulfillment_type,is_active,fulfillment_key")
    .in("source_product_sku", skus).eq("is_active", true);
  if (error) throw error;
  const productBySku = new Map((storeProducts ?? []).map((product: any) => [String(product.source_product_sku), product]));
  let mapped = 0, unmapped = 0;
  const shippingAddress = safeAddress(order.shipping_address ?? order.billing_address);
  for (const item of lineItems) {
    const sku = String(item.sku ?? "").trim();
    const product: any = productBySku.get(sku);
    if (!product || !item.id) { unmapped++; continue; }
    const quantity = Math.max(1, Math.min(100, Number(item.quantity ?? 1)));
    const unitPrice = Number(item.price ?? item.price_set?.shop_money?.amount ?? 0);
    const total = Math.round(unitPrice * quantity * 100) / 100;
    if (!Number.isFinite(total) || total < 0) { unmapped++; continue; }
    const gatewayReference = "SHOPIFY-" + String(order.id) + "-" + String(item.id);
    const metadata = {
      source: "shopify", shop_domain: EXPECTED_SHOP, shopify_order_id: String(order.id),
      shopify_order_name: String(order.name ?? ""), shopify_line_item_id: String(item.id),
      shopify_variant_id: String(item.variant_id ?? ""), sku, quantity,
      fulfillment_type: product.fulfillment_type, shipping_address: shippingAddress,
    };
    const { error: storeOrderError } = await admin.from("store_orders").upsert({
      product_id: product.id, customer_name: customerName || email, customer_email: email,
      amount_due: total, amount_paid: total, currency, payment_status: "completed",
      gateway: "shopify", gateway_reference: gatewayReference, fulfillment_status: "pending",
      funnel_origin: "shopify", rsid: null, utm: {}, metadata, updated_at: new Date().toISOString(),
    }, { onConflict: "gateway_reference", ignoreDuplicates: true });
    if (storeOrderError) throw storeOrderError;
    const { error: fulfillmentError } = await admin.from("resofit_fulfillment_orders").upsert({
      payment_reference: gatewayReference, customer_email: email, status: "pending",
      currency, total_amount: total, metadata: { ...metadata, store_product_id: product.id, store_product_title: product.title },
      updated_at: new Date().toISOString(),
    }, { onConflict: "payment_reference", ignoreDuplicates: true });
    if (fulfillmentError) throw fulfillmentError;
    mapped++;
  }
  return { mapped, unmapped };
}
Deno.serve(async (req: Request) => {
  const secret = Deno.env.get("SHOPIFY_WEBHOOK_SECRET") ?? "";
  if (req.method === "GET") {
    const { error } = await admin.from("shopify_order_events").select("id").limit(1);
    const ok = Boolean(secret && supabaseUrl && serviceKey && !error);
    return json({ ok, service: "shopify-order-webhook", webhook_secret_present: Boolean(secret),
      database_connected: !error, shop: EXPECTED_SHOP, checked_at: new Date().toISOString() }, ok ? 200 : 503);
  }
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  if (!secret || !supabaseUrl || !serviceKey) return json({ error: "webhook_configuration_missing" }, 500);
  const shop = (req.headers.get("x-shopify-shop-domain") ?? "").toLowerCase();
  const topic = (req.headers.get("x-shopify-topic") ?? "").toLowerCase();
  const webhookId = req.headers.get("x-shopify-webhook-id") ?? "";
  const suppliedHmac = req.headers.get("x-shopify-hmac-sha256") ?? "";
  if (shop !== EXPECTED_SHOP) return json({ error: "unrecognized_shop" }, 401);
  if (!["orders/paid", "orders/cancelled", "refunds/create"].includes(topic)) return json({ error: "unsupported_topic" }, 422);
  if (!webhookId || !suppliedHmac) return json({ error: "required_shopify_headers_missing" }, 401);
  const rawBody = await req.text();
  if (rawBody.length > 1_000_000) return json({ error: "payload_too_large" }, 413);
  if (!await verifyHmac(rawBody, suppliedHmac, secret)) return json({ error: "invalid_shopify_signature" }, 401);
  let payload: any;
  try { payload = JSON.parse(rawBody); } catch { return json({ error: "invalid_json_payload" }, 400); }
  const orderId = String(topic === "refunds/create" ? payload.order_id ?? "" : payload.id ?? "");
  if (!orderId) return json({ error: "shopify_order_id_missing" }, 400);
  const now = new Date().toISOString();
  if (topic === "orders/cancelled" || topic === "refunds/create") {
    const nextStatus = topic === "orders/cancelled" ? "cancelled" : "refunded";
    const { error } = await admin.from("shopify_order_events").upsert({
      shopify_order_id: orderId, shopify_webhook_id: webhookId, shop_domain: shop, topic,
      order_name: String(payload.name ?? ""), customer_email: String(payload.email ?? payload.customer?.email ?? "").trim().toLowerCase(),
      financial_status: nextStatus, currency: String(payload.currency ?? "NGN"),
      total_price: Number(payload.current_total_price ?? payload.total_price ?? 0),
      line_items: Array.isArray(payload.line_items) ? payload.line_items : [],
      payload: { event_id: webhookId, topic, order_id: orderId, event_created_at: payload.created_at ?? null },
      processing_status: nextStatus, last_error: null, processed_at: now, updated_at: now,
    }, { onConflict: "shopify_order_id" });
    if (error) throw error;
    const gatewayPrefix = "SHOPIFY-" + orderId + "-";
    const paymentStatus = nextStatus === "cancelled" ? "cancelled" : "refunded";
    const { error: storeError } = await admin.from("store_orders").update({
      payment_status: paymentStatus, fulfillment_status: "revoked", updated_at: now,
      metadata: { source: "shopify", shopify_order_id: orderId, terminal_status: nextStatus },
    }).like("gateway_reference", gatewayPrefix + "%");
    if (storeError) throw storeError;
    const { error: fulfillmentError } = await admin.from("resofit_fulfillment_orders").update({
      status: "exception", updated_at: now,
    }).like("payment_reference", gatewayPrefix + "%").in("status", ["pending", "allocated", "picking", "packed", "ready_for_dispatch"]);
    if (fulfillmentError) throw fulfillmentError;
    return json({ ok: true, received: true, topic, order_id: orderId, processing_status: nextStatus });
  }
  const customer = payload.customer && typeof payload.customer === "object" ? payload.customer : {};
  const email = String(payload.email ?? customer.email ?? payload.billing_address?.email ?? "").trim().toLowerCase();
  const customerName = [customer.first_name, customer.last_name].filter(Boolean).join(" ") ||
    [payload.billing_address?.first_name, payload.billing_address?.last_name].filter(Boolean).join(" ");
  const financialStatus = String(payload.financial_status ?? "paid").toLowerCase();
  const currency = String(payload.currency ?? payload.presentment_currency ?? "NGN").toUpperCase();
  const lineItems = Array.isArray(payload.line_items) ? payload.line_items : [];
  if (financialStatus !== "paid") return json({ error: "order_not_fully_paid", financial_status: financialStatus }, 409);
  if (!["NGN", "USD"].includes(currency)) {
    const { error } = await admin.from("shopify_order_events").upsert({
      shopify_order_id: orderId, shopify_webhook_id: webhookId, shop_domain: shop, topic,
      order_name: String(payload.name ?? ""), customer_email: email, financial_status: financialStatus,
      currency, total_price: Number(payload.current_total_price ?? payload.total_price ?? 0),
      line_items: lineItems, payload: { event_id: webhookId, topic, order_id: orderId },
      processing_status: "currency_review_required", last_error: null, processed_at: now, updated_at: now,
    }, { onConflict: "shopify_order_id" });
    if (error) throw error;
    return json({ ok: true, received: true, order_id: orderId, processing_status: "currency_review_required" });
  }
  const result = await createFulfillmentRecords(payload, email, customerName, currency, lineItems);
  const processingStatus = result.unmapped === 0 && result.mapped > 0 ? "queued_for_fulfillment" : "catalog_mapping_required";
  const { error } = await admin.from("shopify_order_events").upsert({
    shopify_order_id: orderId, shopify_webhook_id: webhookId, shop_domain: shop, topic,
    order_name: String(payload.name ?? ""), customer_email: email, financial_status: financialStatus,
    currency, total_price: Number(payload.current_total_price ?? payload.total_price ?? 0),
    line_items: lineItems,
    payload: { event_id: webhookId, topic, order_id: orderId, created_at: payload.created_at ?? null, customer_id: customer.id ?? null },
    processing_status: processingStatus, mapped_line_item_count: result.mapped,
    unmapped_line_item_count: result.unmapped, last_error: null, processed_at: now, updated_at: now,
  }, { onConflict: "shopify_order_id" });
  if (error) throw error;
  return json({ ok: true, received: true, topic, order_id: orderId, processing_status: processingStatus,
    mapped_line_items: result.mapped, unmapped_line_items: result.unmapped });
});