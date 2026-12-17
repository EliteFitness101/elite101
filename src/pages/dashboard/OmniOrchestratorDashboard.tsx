import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Navbar } from "@/components/Navbar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { toast } from "sonner";
import { Activity, ArrowLeft, Bot, Cable, Clock3, GitBranch, RefreshCw, ShieldCheck, Sparkles, Workflow } from "lucide-react";

type Snapshot = {
  ok: boolean;
  generated_at: string;
  source_project: string;
  source_project_ref: string;
  authority: { caller_email: string; can_control: boolean; global_kill_switch: boolean; global_kill_reason: string | null; global_kill_switched_at: string | null };
  summary: { registered_agents: number; enabled_and_registry_callable: number; canonical_nodes: number; worker_agents: number; tool_gateway_audit_events: number; missing_agent_ids: string[] };
  agents: Array<{ agent_id: string; name: string; domain: string; purpose: string; status: string; enabled: boolean; health_status: string; model: string | null; permission_level: string; kill_switch_enabled: boolean; historical: { matched_runs: number; matched_tasks: number; matched_learning_events: number; last_run_at: string | null }; runtime_evidence: string }>;
  routes: Array<{ route_id: string; provider: string; service_type: string; status: string; owner_node_id: string | null; endpoint_class: string | null; updated_at: string }>;
  recent_runs: Array<{ id: string; run_key: string; engine: string; status: string; started_at: string; completed_at: string | null; counts: Record<string, number> | null }>;
  recent_tasks: Array<{ id: string; task_type: string; channel: string | null; status: string; priority: number | null; created_at: string }>;
  tool_gateway_audit: Array<{ created_at: string; actor_role: string; actor_id: string; action: string; tool_name: string; outcome: string; http_status: number; latency_ms: number | null }>;
};

const dateLabel = (value?: string | null) => value ? new Date(value).toLocaleString() : "Not recorded";
const statusTone = (value?: string) => ["enabled", "healthy", "success", "completed", "active", "configured"].includes(String(value || "").toLowerCase()) ? "default" : "secondary";

export default function OmniOrchestratorDashboard() {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const { data, error: invokeError } = await supabase.functions.invoke("chatb2k-agent-command-center", {
        body: { action: "snapshot" },
      });
      if (invokeError) throw invokeError;
      if (!data?.ok) throw new Error(data?.error || "The command centre did not return a verified snapshot.");
      setSnapshot(data as Snapshot);
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "Could not read the ChatB2K orchestration snapshot.";
      setError(message);
      toast.error(message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const summary = snapshot?.summary ?? {};
  const agents = snapshot?.agents ?? [];
  const routes = snapshot?.routes ?? [];
  const recentRuns = snapshot?.recent_runs ?? [];
  const recentTasks = snapshot?.recent_tasks ?? [];
  const audit = snapshot?.tool_gateway_audit ?? [];
  const domains = useMemo(() => {
    const counts = new Map<string, number>();
    agents.forEach((agent) => counts.set(agent.domain || "unclassified", (counts.get(agent.domain || "unclassified") || 0) + 1));
    return [...counts.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [agents]);

  return (
    <div className="min-h-screen bg-[#09070b] text-white">
      <Navbar />
      <main className="mx-auto max-w-7xl space-y-6 px-4 py-8 sm:px-6 lg:px-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link to="/dashboard/elite-media/ceo" className="inline-flex items-center gap-2 text-sm text-white/55 transition hover:text-rose-100"><ArrowLeft className="h-4 w-4" /> Elite Media controls</Link>
          <Button onClick={() => void load()} disabled={loading} variant="outline" className="rounded-full border-rose-200/20 bg-white/[0.04] text-white hover:bg-white/10"><RefreshCw className={`mr-2 h-4 w-4 ${loading ? "animate-spin" : ""}`} /> Refresh live snapshot</Button>
        </div>

        <section className="relative overflow-hidden rounded-[2rem] border border-rose-200/20 bg-[radial-gradient(circle_at_15%_0%,rgba(244,63,94,.22),transparent_38%),radial-gradient(circle_at_90%_10%,rgba(251,191,36,.16),transparent_34%),linear-gradient(135deg,#1a0b13,#100d13_55%,#08090d)] p-6 shadow-2xl shadow-black/40 sm:p-8">
          <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(120deg,transparent_15%,rgba(255,255,255,.045)_42%,transparent_68%)]" />
          <div className="relative flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
            <div className="max-w-3xl">
              <Badge className="mb-4 border border-rose-200/25 bg-rose-300/10 text-rose-100 hover:bg-rose-300/10"><Sparkles className="mr-1 h-3 w-3" /> ChatB2K Omni · Elite Media</Badge>
              <h1 className="font-display text-3xl font-semibold tracking-tight sm:text-5xl">Omni-dimensional Orchestrator</h1>
              <p className="mt-3 max-w-2xl text-sm leading-6 text-white/65 sm:text-base">A unified command view for agent registry, orchestration nodes, provider routes, task activity and audited tool execution. Live state is separated from configured or historical evidence.</p>
            </div>
            <div className="rounded-2xl border border-rose-100/15 bg-black/25 px-4 py-3 backdrop-blur-xl">
              <p className="text-[10px] uppercase tracking-[.2em] text-white/40">Snapshot timestamp</p>
              <p className="mt-1 text-sm font-medium">{snapshot ? dateLabel(snapshot.generated_at) : loading ? "Checking runtime…" : "Unavailable"}</p>
              <p className="mt-1 text-[11px] text-white/40">{snapshot?.source_project || "ChatB2K control plane"} · {snapshot?.source_project_ref || "Production source not confirmed"}</p>
            </div>
          </div>
        </section>

        {error && <Card className="border-red-300/20 bg-red-950/25 text-white"><CardContent className="flex items-start gap-3 p-4"><Activity className="mt-0.5 h-5 w-5 text-red-200" /><div><p className="font-medium">Runtime snapshot unavailable</p><p className="mt-1 text-sm text-white/60">{error}</p><p className="mt-2 text-xs text-white/40">No orchestration action was issued. Retry after confirming the command-centre endpoint and browser origin are enabled.</p></div></CardContent></Card>}

        <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {[
            { label: "Registered agents", value: summary.registered_agents, icon: Bot, note: `${summary.enabled_and_registry_callable ?? "—"} enabled + registry-callable` },
            { label: "Canonical nodes", value: summary.canonical_nodes, icon: Workflow, note: `${summary.worker_agents ?? "—"} worker agents` },
            { label: "Provider routes", value: routes.length, icon: Cable, note: "Registry records; not provider uptime" },
            { label: "Recent audit events", value: summary.tool_gateway_audit_events, icon: ShieldCheck, note: "Latest retained gateway sample" },
          ].map((item) => <Card key={item.label} className="border-rose-100/10 bg-white/[0.035] text-white backdrop-blur-xl"><CardContent className="p-5"><div className="flex items-center justify-between"><p className="text-xs uppercase tracking-[.16em] text-white/45">{item.label}</p><item.icon className="h-4 w-4 text-rose-200" /></div><p className="mt-3 text-3xl font-semibold tabular-nums">{loading ? "—" : item.value ?? "—"}</p><p className="mt-1 text-xs text-white/40">{item.note}</p></CardContent></Card>)}
        </section>

        <section className="grid gap-5 xl:grid-cols-[1.2fr_.8fr]">
          <Card className="border-rose-100/10 bg-white/[0.035] text-white">
            <CardHeader><CardTitle className="flex items-center gap-2"><Bot className="h-5 w-5 text-rose-200" /> Agent registry</CardTitle><CardDescription className="text-white/45">Registry status, health flags and attributable historical activity. Registration is not proof of autonomous runtime execution.</CardDescription></CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-2 sm:grid-cols-3">{[
                ["Enabled", agents.filter((a) => a.enabled && a.status === "ENABLED").length],
                ["Unhealthy", agents.filter((a) => a.health_status === "FAILED").length],
                ["Missing IDs", Array.isArray(summary.missing_agent_ids) ? summary.missing_agent_ids.length : "—"],
              ].map(([label, value]) => <div key={String(label)} className="rounded-xl border border-white/10 bg-black/20 p-3"><p className="text-xs text-white/45">{label}</p><p className="mt-1 text-xl font-semibold">{loading ? "—" : value}</p></div>)}</div>
              <div className="max-h-[520px] space-y-2 overflow-auto pr-1">
                {agents.map((agent) => <div key={agent.agent_id} className="rounded-xl border border-white/10 bg-black/20 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2"><div><p className="text-sm font-semibold">{agent.name || agent.agent_id}</p><p className="mt-0.5 text-[11px] text-white/40">{agent.agent_id} · {agent.domain || "unclassified"} · {agent.model || "model not declared"}</p></div><div className="flex gap-1.5"><Badge variant={statusTone(agent.status)}>{agent.status || "unknown"}</Badge><Badge variant={agent.health_status === "FAILED" ? "destructive" : "secondary"}>{agent.health_status || "health unreported"}</Badge></div></div>
                  <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-white/45"><span>Permission: {agent.permission_level || "not set"}</span><span>Attributed runs: {agent.historical?.matched_runs ?? 0}</span><span>Tasks: {agent.historical?.matched_tasks ?? 0}</span><span>Last run: {dateLabel(agent.historical?.last_run_at)}</span></div>
                  <p className="mt-2 text-[10px] text-white/35">Evidence: {agent.runtime_evidence || "not classified"}{agent.kill_switch_enabled ? " · agent kill switch enabled" : ""}</p>
                </div>)}
                {!loading && agents.length === 0 && <p className="py-8 text-center text-sm text-white/40">No agent records were returned.</p>}
              </div>
            </CardContent>
          </Card>

          <div className="space-y-5">
            <Card className="border-rose-100/10 bg-white/[0.035] text-white">
              <CardHeader><CardTitle className="flex items-center gap-2"><ShieldCheck className="h-5 w-5 text-rose-200" /> Authority & safety</CardTitle><CardDescription className="text-white/45">Read-only view; no kill-switch or provider controls are exposed on this page.</CardDescription></CardHeader>
              <CardContent className="space-y-3">
                <div className="flex items-center justify-between gap-3"><span className="text-sm text-white/60">Global kill switch</span><Badge variant={snapshot?.authority.global_kill_switch ? "destructive" : "secondary"}>{snapshot ? snapshot.authority.global_kill_switch ? "ENABLED" : "not enabled" : "unknown"}</Badge></div>
                <div className="flex items-center justify-between gap-3"><span className="text-sm text-white/60">Current viewer</span><span className="max-w-[55%] truncate text-xs text-white/50">{snapshot?.authority.caller_email || "Not verified"}</span></div>
                <div className="flex items-center justify-between gap-3"><span className="text-sm text-white/60">Control authority</span><Badge variant="secondary">{snapshot?.authority.can_control ? "CEO root" : "read-only"}</Badge></div>
                {snapshot?.authority.global_kill_reason && <p className="rounded-xl border border-red-300/15 bg-red-950/20 p-3 text-xs text-red-100/75">Reason: {snapshot.authority.global_kill_reason}</p>}
                <p className="text-[11px] leading-5 text-white/35">All actions remain governed by server-side authorization, allowlists and explicit CEO approval gates. This dashboard does not elevate privileges.</p>
              </CardContent>
            </Card>

            <Card className="border-rose-100/10 bg-white/[0.035] text-white">
              <CardHeader><CardTitle className="flex items-center gap-2"><GitBranch className="h-5 w-5 text-rose-200" /> Domain distribution</CardTitle></CardHeader>
              <CardContent className="space-y-3">{domains.map(([domain, count]) => <div key={domain}><div className="mb-1 flex justify-between text-xs"><span className="text-white/65">{domain}</span><span className="text-white/40">{count}</span></div><div className="h-1.5 overflow-hidden rounded-full bg-white/10"><div className="h-full rounded-full bg-gradient-to-r from-rose-400 to-amber-200" style={{ width: `${agents.length ? count / agents.length * 100 : 0}%` }} /></div></div>)}{domains.length === 0 && <p className="text-sm text-white/40">No domain records loaded.</p>}</CardContent>
            </Card>
          </div>
        </section>

        <section className="grid gap-5 xl:grid-cols-2">
          <Card className="border-rose-100/10 bg-white/[0.035] text-white">
            <CardHeader><CardTitle className="flex items-center gap-2"><Cable className="h-5 w-5 text-rose-200" /> Provider routes</CardTitle><CardDescription className="text-white/45">Configured routing records; connection and delivery health require separate live probes.</CardDescription></CardHeader>
            <CardContent className="space-y-2">{routes.map((route) => <div key={route.route_id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-black/20 p-3"><div><p className="text-sm font-medium">{route.provider}</p><p className="mt-0.5 text-[11px] text-white/40">{route.route_id} · {route.service_type} · owner {route.owner_node_id || "unassigned"}</p></div><Badge variant={statusTone(route.status)}>{route.status}</Badge></div>)}{routes.length === 0 && <p className="py-5 text-center text-sm text-white/40">No provider route records returned.</p>}</CardContent>
          </Card>
          <Card className="border-rose-100/10 bg-white/[0.035] text-white">
            <CardHeader><CardTitle className="flex items-center gap-2"><Clock3 className="h-5 w-5 text-rose-200" /> Recent orchestration runs</CardTitle><CardDescription className="text-white/45">Latest persisted run records, not inferred agent activity.</CardDescription></CardHeader>
            <CardContent className="space-y-2">{recentRuns.slice(0, 12).map((run) => <div key={run.id} className="rounded-xl border border-white/10 bg-black/20 p-3"><div className="flex items-center justify-between gap-2"><p className="truncate text-sm font-medium">{run.engine}</p><Badge variant={statusTone(run.status)}>{run.status}</Badge></div><p className="mt-1 truncate font-mono text-[10px] text-white/35">{run.run_key}</p><p className="mt-1 text-[11px] text-white/45">{dateLabel(run.started_at)} · {run.completed_at ? "completed" : "completion not recorded"}</p></div>)}{recentRuns.length === 0 && <p className="py-5 text-center text-sm text-white/40">No run records returned.</p>}</CardContent>
          </Card>
        </section>

        <section className="grid gap-5 xl:grid-cols-2">
          <Card className="border-rose-100/10 bg-white/[0.035] text-white">
            <CardHeader><CardTitle>Recent tasks</CardTitle><CardDescription className="text-white/45">Queue metadata from the command-centre snapshot.</CardDescription></CardHeader>
            <CardContent className="space-y-2">{recentTasks.slice(0, 10).map((task) => <div key={task.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-black/20 p-3"><div><p className="text-sm font-medium">{task.task_type}</p><p className="mt-0.5 text-[11px] text-white/40">{task.channel || "No channel"} · {dateLabel(task.created_at)}</p></div><Badge variant={statusTone(task.status)}>{task.status}</Badge></div>)}{recentTasks.length === 0 && <p className="py-5 text-center text-sm text-white/40">No recent tasks returned.</p>}</CardContent>
          </Card>
          <Card className="border-rose-100/10 bg-white/[0.035] text-white">
            <CardHeader><CardTitle>Tool gateway audit</CardTitle><CardDescription className="text-white/45">Recent tool invocation outcomes and latency from the retained audit sample.</CardDescription></CardHeader>
            <CardContent className="space-y-2">{audit.slice(0, 10).map((event, index) => <div key={`${event.request_id || event.created_at}-${index}`} className="rounded-xl border border-white/10 bg-black/20 p-3"><div className="flex flex-wrap items-center justify-between gap-2"><p className="text-sm font-medium">{event.tool_name || event.action}</p><Badge variant={event.outcome === "success" ? "default" : "secondary"}>{event.outcome} · {event.http_status}</Badge></div><p className="mt-1 text-[11px] text-white/40">{event.actor_role} · {dateLabel(event.created_at)} · {event.latency_ms ?? "—"} ms</p></div>)}{audit.length === 0 && <p className="py-5 text-center text-sm text-white/40">No gateway audit events returned.</p>}</CardContent>
          </Card>
        </section>

        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-5 text-xs text-white/35"><span>ChatB2K Omni · Read-only command view · {snapshot?.generated_at ? dateLabel(snapshot.generated_at) : "No verified snapshot"}</span><Link to="/dashboard/elite-media/ceo" className="inline-flex items-center gap-1 hover:text-rose-100">Elite Media governance <ArrowLeft className="h-3 w-3 rotate-180" /></Link></footer>
      </main>
    </div>
  );
}
