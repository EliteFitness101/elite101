import { FormEvent, useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import type { SupabaseClient } from "@supabase/supabase-js";
import { useAuth } from "@/contexts/AuthContext";
import { Navbar } from "@/components/Navbar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";

const growthDb = supabase as unknown as SupabaseClient;

type Campaign = { id: string; title: string; slug: string; audience: "host" | "supporter"; status: string; headline: string; description: string; cta_label: string; utm_campaign: string; created_at: string };
type Lead = { id: string; reference_code: string; full_name: string; email: string | null; phone: string | null; interest: string; status: string; created_at: string };
type Task = { id: string; audience: string; task_type: string; status: string; due_at: string };

const slugify = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 70);

export default function EliteGrowthDashboard() {
  const { user } = useAuth();
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [leads, setLeads] = useState<Lead[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [eventsCount, setEventsCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState({ title: "", audience: "host" as "host" | "supporter", headline: "", description: "", cta_label: "Apply now" });

  const load = useCallback(async () => {
    setLoading(true);
    const [campaignRes, leadRes, taskRes, eventRes] = await Promise.all([
      growthDb.from("elite_growth_campaigns").select("*").order("created_at", { ascending: false }).limit(100),
      growthDb.from("elite_supporter_leads").select("id,reference_code,full_name,email,phone,interest,status,created_at").order("created_at", { ascending: false }).limit(100),
      growthDb.from("elite_growth_tasks").select("id,audience,task_type,status,due_at").order("created_at", { ascending: false }).limit(100),
      growthDb.from("elite_growth_events").select("id", { count: "exact", head: true }),
    ]);
    const failed = [campaignRes, leadRes, taskRes].find((result) => result.error);
    if (failed?.error) toast.error("Growth data could not be fully loaded: " + failed.error.message);
    setCampaigns((campaignRes.data || []) as Campaign[]);
    setLeads((leadRes.data || []) as Lead[]);
    setTasks((taskRes.data || []) as Task[]);
    setEventsCount(eventRes.count || 0);
    setLoading(false);
  }, []);

  useEffect(() => { void load(); }, [load]);

  const createCampaign = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!user) return toast.error("Your admin session could not be verified.");
    const slug = slugify(form.title);
    if (slug.length < 3 || form.headline.trim().length < 3) return toast.error("Add a campaign title and headline.");
    const { error } = await supabase.from("elite_growth_campaigns").insert({
      title: form.title.trim(), slug, audience: form.audience, status: "draft",
      headline: form.headline.trim(), description: form.description.trim(),
      cta_label: form.cta_label.trim() || "Learn more", utm_campaign: slug, created_by: user.id,
    });
    if (error) return toast.error("Campaign was not created: " + error.message);
    toast.success("Campaign saved as draft. Activate it after reviewing the landing page and copy.");
    setForm({ title: "", audience: "host", headline: "", description: "", cta_label: "Apply now" });
    await load();
  };

  const updateStatus = async (campaign: Campaign, status: "active" | "paused") => {
    const { error } = await supabase.from("elite_growth_campaigns").update({ status, updated_at: new Date().toISOString() }).eq("id", campaign.id);
    if (error) return toast.error(error.message);
    toast.success("Campaign status updated.");
    await load();
  };

  const campaignUrl = (campaign: Campaign) => {
    const path = campaign.audience === "host" ? "/questionnaire" : "/support";
    const url = new URL(path, window.location.origin);
    url.searchParams.set("campaign_id", campaign.id);
    url.searchParams.set("utm_source", "elite");
    url.searchParams.set("utm_medium", "campaign");
    url.searchParams.set("utm_campaign", campaign.utm_campaign);
    return url.toString();
  };

  const copyLink = async (campaign: Campaign) => {
    try { await navigator.clipboard.writeText(campaignUrl(campaign)); toast.success("Tracked campaign link copied."); }
    catch { toast.error("Clipboard access is unavailable in this browser."); }
  };

  return <div className="min-h-screen bg-background text-foreground">
    <Navbar/>
    <main className="container space-y-8 py-10">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div><p className="text-xs uppercase tracking-[.25em] text-gold">Elite NG · Native growth OS</p><h1 className="mt-2 font-display text-4xl">Campaign & lead command</h1><p className="mt-2 text-sm text-muted-foreground">First-party campaigns, attribution, supporter leads and internal follow-up tasks.</p></div>
        <div className="flex gap-2"><Button variant="outline" onClick={() => void load()} disabled={loading}>Refresh</Button><Button asChild variant="outline"><Link to="/support" target="_blank">Open supporter page</Link></Button></div>
      </header>
      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <article className="glass-strong rounded-2xl p-5"><p className="text-xs text-muted-foreground">Campaigns</p><p className="mt-2 text-3xl font-semibold">{campaigns.length}</p></article>
        <article className="glass-strong rounded-2xl p-5"><p className="text-xs text-muted-foreground">Supporter leads</p><p className="mt-2 text-3xl font-semibold">{leads.length}</p><p className="text-xs text-muted-foreground">Latest 100 records</p></article>
        <article className="glass-strong rounded-2xl p-5"><p className="text-xs text-muted-foreground">Campaign events</p><p className="mt-2 text-3xl font-semibold">{eventsCount}</p></article>
        <article className="glass-strong rounded-2xl p-5"><p className="text-xs text-muted-foreground">Pending / ready tasks</p><p className="mt-2 text-3xl font-semibold">{tasks.filter((task) => task.status === "ready" || task.status === "pending").length}</p></article>
      </section>
      <section className="grid gap-6 xl:grid-cols-[.9fr_1.1fr]">
        <form onSubmit={createCampaign} className="glass-strong space-y-4 rounded-2xl p-6">
          <div><h2 className="text-xl font-semibold">Create campaign</h2><p className="mt-1 text-sm text-muted-foreground">Campaigns are saved as drafts; nothing is published automatically.</p></div>
          <div><Label>Campaign title</Label><Input required minLength={3} maxLength={120} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })}/></div>
          <div><Label>Audience</Label><Select value={form.audience} onValueChange={(value) => setForm({ ...form, audience: value as "host" | "supporter", cta_label: value === "host" ? "Apply now" : "Join the community" })}><SelectTrigger><SelectValue/></SelectTrigger><SelectContent><SelectItem value="host">BIGO host recruitment</SelectItem><SelectItem value="supporter">Supporters and gifters</SelectItem></SelectContent></Select></div>
          <div><Label>Landing headline</Label><Input required minLength={3} maxLength={180} value={form.headline} onChange={(e) => setForm({ ...form, headline: e.target.value })}/></div>
          <div><Label>Description</Label><Textarea rows={4} maxLength={2000} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })}/></div>
          <div><Label>Call-to-action label</Label><Input maxLength={60} value={form.cta_label} onChange={(e) => setForm({ ...form, cta_label: e.target.value })}/></div>
          <Button type="submit" className="w-full">Save campaign draft</Button>
        </form>
        <section className="glass-strong rounded-2xl p-6"><div className="mb-4 flex items-center justify-between"><h2 className="text-xl font-semibold">Campaign library</h2><Badge variant="outline">{campaigns.length} records</Badge></div><div className="space-y-3">
          {campaigns.map((campaign) => <article key={campaign.id} className="rounded-xl border border-border/70 p-4">
            <div className="flex flex-wrap items-start justify-between gap-3"><div><p className="font-semibold">{campaign.title}</p><p className="mt-1 text-xs text-muted-foreground">{campaign.audience} · {campaign.slug}</p></div><Badge variant={campaign.status === "active" ? "default" : "secondary"}>{campaign.status}</Badge></div>
            <p className="mt-3 text-sm text-muted-foreground">{campaign.headline}</p>
            <div className="mt-4 flex flex-wrap gap-2"><Button size="sm" variant="outline" onClick={() => void copyLink(campaign)}>Copy tracked link</Button>{campaign.status === "active" ? <Button size="sm" variant="outline" onClick={() => void updateStatus(campaign, "paused")}>Pause</Button> : <Button size="sm" onClick={() => void updateStatus(campaign, "active")}>Activate</Button>}</div>
          </article>)}
          {!campaigns.length && <p className="rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">{loading ? "Loading campaigns…" : "No campaigns yet. Create the first draft."}</p>}
        </div></section>
      </section>
      <section className="grid gap-6 xl:grid-cols-2">
        <section className="glass-strong rounded-2xl p-6"><h2 className="mb-4 text-xl font-semibold">Supporter leads</h2><div className="space-y-3">{leads.map((lead) => <article key={lead.id} className="rounded-xl border border-border/70 p-3"><div className="flex justify-between gap-3"><p className="font-medium">{lead.full_name}</p><Badge variant="secondary">{lead.status}</Badge></div><p className="mt-1 text-xs text-muted-foreground">{lead.reference_code} · {lead.email || lead.phone || "No contact"}</p><p className="mt-2 text-sm text-muted-foreground">{lead.interest}</p></article>)}{!leads.length && <p className="text-sm text-muted-foreground">{loading ? "Loading…" : "No supporter leads recorded."}</p>}</div></section>
        <section className="glass-strong rounded-2xl p-6"><h2 className="mb-2 text-xl font-semibold">Native follow-up task queue</h2><p className="mb-4 text-xs text-muted-foreground">Database triggers create internal tasks; the native scheduler moves due tasks to Ready. This queue does not send external messages.</p><div className="space-y-3">{tasks.map((task) => <article key={task.id} className="flex items-center justify-between gap-3 rounded-xl border border-border/70 p-3"><div><p className="text-sm font-medium">{task.task_type.replaceAll("_", " ")}</p><p className="text-xs text-muted-foreground">{task.audience} · {new Date(task.due_at).toLocaleString()}</p></div><Badge variant={task.status === "ready" ? "default" : "secondary"}>{task.status}</Badge></article>)}{!tasks.length && <p className="text-sm text-muted-foreground">{loading ? "Loading…" : "No follow-up tasks recorded."}</p>}</div></section>
      </section>
    </main>
  </div>;
}
