import { FormEvent, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getEliteAttribution } from "@/lib/eliteAttribution";

const growthDb = supabase as unknown as SupabaseClient;

export default function SupporterGrowth() {
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [campaignCopy, setCampaignCopy] = useState<{ headline: string; description: string; cta_label: string } | null>(null);
  useEffect(() => {
    const attribution = getEliteAttribution();
    void supabase.functions.invoke("elite-growth-capture", { body: { mode: "event", event_type: "landing_view", audience: "supporter", ...attribution } });
    if (attribution.campaign_id) {
      void growthDb.from("elite_growth_campaigns").select("headline,description,cta_label").eq("id", attribution.campaign_id).eq("status", "active").maybeSingle()
        .then(({ data }) => { if (data) setCampaignCopy(data); });
    }
  }, []);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const attribution = getEliteAttribution();
    void supabase.functions.invoke("elite-growth-capture", { body: { mode: "event", event_type: "form_started", audience: "supporter", ...attribution } });
    void supabase.functions.invoke("elite-growth-capture", { body: { mode: "event", event_type: "cta_click", audience: "supporter", ...attribution } });
    let data: { ok: boolean; message?: string; reference?: string } | null = null;
    let errorMessage: string | null = null;
    try {
      const response = await supabase.functions.invoke<{ ok: boolean; message?: string; reference?: string }>("elite-growth-capture", {
      body: {
        mode: "supporter_lead",
        full_name: String(form.get("full_name") || ""),
        email: String(form.get("email") || ""),
        phone: String(form.get("phone") || ""),
        country: String(form.get("country") || "Nigeria"),
        interest: String(form.get("interest") || ""),
        preferred_contact: String(form.get("preferred_contact") || "whatsapp"),
        privacy_consent: form.get("privacy_consent") === "on",
        age_confirmed: form.get("age_confirmed") === "on",
        marketing_consent: form.get("marketing_consent") === "on",
        ...attribution,
      },
      });
      data = response.data;
      errorMessage = response.error?.message || null;
    } catch {
      setBusy(false);
      setNotice("Your enquiry could not be confirmed. Please try again.");
      return;
    }
    setBusy(false);
    if (errorMessage || !data?.ok) {
      setNotice(data?.message || errorMessage || "Submission failed.");
    } else {
      setNotice("Your interest has been received. Reference: " + data.reference);
    }
    if (!errorMessage && data?.ok) formElement.reset();
  };
  return <main className="min-h-screen bg-[#080808] px-5 py-12 text-white">
    <div className="mx-auto max-w-2xl">
      <Link to="/" className="text-sm text-amber-200">ELITE NG</Link>
      <h1 className="mt-8 text-4xl font-semibold">{campaignCopy?.headline || "Support the BIGO creators you love."}</h1>
      <p className="mt-3 text-white/65">{campaignCopy?.description || "Join the BIGO supporter and gifter community. Discover creators and live sessions. No gift or payment commitment is required."}</p>
      {notice && <p role="status" className="my-5 rounded-xl border border-white/15 p-4">{notice}</p>}
      <form onSubmit={submit} className="mt-8 space-y-4 rounded-2xl border border-white/10 bg-white/[.04] p-6">
        <label className="block text-sm">Name *<input name="full_name" required minLength={2} maxLength={100} className="mt-2 w-full rounded-lg bg-black/50 p-3"/></label>
        <label className="block text-sm">Email<input name="email" type="email" className="mt-2 w-full rounded-lg bg-black/50 p-3"/></label>
        <label className="block text-sm">Phone / WhatsApp<input name="phone" type="tel" className="mt-2 w-full rounded-lg bg-black/50 p-3"/></label>
        <label className="block text-sm">Country<input name="country" defaultValue="Nigeria" required className="mt-2 w-full rounded-lg bg-black/50 p-3"/></label>
        <label className="block text-sm">Creator or content interests *<textarea name="interest" required minLength={3} maxLength={500} className="mt-2 w-full rounded-lg bg-black/50 p-3"/></label>
        <label className="block text-sm">Preferred contact<select name="preferred_contact" className="mt-2 w-full rounded-lg bg-black/50 p-3"><option value="whatsapp">WhatsApp</option><option value="phone">Phone</option><option value="email">Email</option></select></label>
        <label className="flex gap-2 text-xs"><input type="checkbox" name="age_confirmed" required/>I confirm I am 18 or older.</label>
        <label className="flex gap-2 text-xs"><input type="checkbox" name="privacy_consent" required/>I agree to processing of these details to respond to this enquiry.</label>
        <label className="flex gap-2 text-xs"><input type="checkbox" name="marketing_consent"/>I opt in to future creator/community updates (optional).</label>
        <button disabled={busy} className="w-full rounded-lg bg-amber-300 p-4 font-semibold text-black">{busy ? "Submitting…" : campaignCopy?.cta_label || "Join supporter network"}</button>
      </form>
    </div>
  </main>;
}
