// Verify Paystack payment against the exact pending campaign booking before marking it paid.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return new Response(JSON.stringify({ success: false, error: "Method not allowed" }), {
    status: 405, headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

  try {
    const { reference } = await req.json();
    if (typeof reference !== "string" || !/^ELITECAMP-[0-9a-f]{32}$/i.test(reference)) {
      return new Response(JSON.stringify({ success: false, error: "A valid campaign booking reference is required" }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const secret = Deno.env.get("PAYSTACK_SECRET_KEY");
    const url = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!secret || !url || !serviceKey) throw new Error("Payment verification service is not configured");

    const admin = createClient(url, serviceKey);
    const { data: existing, error: existingError } = await admin.from("bookings")
      .select("id,amount_ngn,status,paystack_ref")
      .eq("paystack_ref", reference).maybeSingle();
    if (existingError) throw existingError;
    if (!existing) return new Response(JSON.stringify({ success: false, error: "Booking reference not found" }), {
      status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
    if (existing.status === "paid" || existing.status === "accepted" || existing.status === "completed") {
      return new Response(JSON.stringify({ success: true, booking: existing }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const response = await fetch(`https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`, {
      headers: { Authorization: `Bearer ${secret}` },
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok || payload?.status !== true) throw new Error(payload?.message || "Paystack verification failed");

    const transaction = payload.data;
    const amountMatches = Number(transaction?.amount) === Number(existing.amount_ngn) * 100;
    const currencyMatches = transaction?.currency === "NGN";
    const referenceMatches = transaction?.reference === reference;
    if (!amountMatches || !currencyMatches || !referenceMatches) {
      return new Response(JSON.stringify({ success: false, error: "Payment details do not match this booking" }), {
        status: 409, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const success = transaction.status === "success";
    const { data: booking, error: updateError } = await admin.from("bookings")
      .update({ status: success ? "paid" : "cancelled" })
      .eq("id", existing.id).eq("paystack_ref", reference)
      .select().maybeSingle();
    if (updateError) throw updateError;

    return new Response(JSON.stringify({ success, booking }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (error) {
    console.error("paystack-verify error:", error);
    return new Response(JSON.stringify({ success: false, error: error instanceof Error ? error.message : "Verification failed" }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
