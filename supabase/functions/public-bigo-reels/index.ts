import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { isAllowedUpstreamMediaUrl, isPublicReelEligible, isVerifiedHostSource, publicCreatorLabel } from "./policy.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const admin = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
  "Cache-Control": "no-store",
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: cors });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

type PublicClip = {
  id: string;
  src: string;
  durationSeconds: number | null;
  width: number | null;
  height: number | null;
  aspectRatio: string | null;
  capturedAt: string | null;
  poster?: string;
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (req.method !== "POST") return reply({ ok: false, error: "method_not_allowed" }, 405);

  try {
    let body: Record<string, unknown> = {};
    try { body = await req.json(); } catch { return reply({ ok: false, error: "invalid_json" }, 400); }
    const requestedCreatorId = body.creator_id;
    if (requestedCreatorId !== undefined &&
        (typeof requestedCreatorId !== "string" || !UUID.test(requestedCreatorId))) {
      return reply({ ok: false, error: "invalid_creator_id" }, 400);
    }

    // This is a public read path only. Capture, archive, rights, and publishing
    // records are never mutated by this endpoint.
    const { data: assets, error: assetError } = await admin
      .from("content_asset_registry")
      .select("id,canonical_url,asset_type,mime_type,width,height,duration_seconds,aspect_ratio,qa_status,rights_status,origin_review_status,content_origin,rights_evidence,cover_qa,created_at")
      .eq("source_provider", "bigo_live")
      .eq("asset_type", "video")
      .eq("mime_type", "video/mp4")
      .eq("qa_status", "approved")
      .eq("rights_status", "verified")
      .eq("origin_review_status", "approved")
      .order("created_at", { ascending: false })
      .limit(300);
    if (assetError) throw assetError;

    const candidateAssets = (assets ?? []).filter((asset: any) => {
      const hostId = asset.content_origin?.host_id;
      return typeof hostId === "string" && hostId.length > 0 && isPublicReelEligible(asset, hostId);
    });
    const hostIds = [...new Set(candidateAssets.map((asset: any) => asset.content_origin.host_id as string))];
    if (!hostIds.length) return reply({ ok: true, creators: [], counts: { creators: 0, clips: 0 } });

    const [{ data: sourceRows, error: sourceError }, { data: activeHostRows, error: hostError }] = await Promise.all([
      admin.from("bigo_sources")
        .select("id,bigo_id,active,capture_enabled,metadata,created_at")
        .in("bigo_id", hostIds)
        .eq("active", true)
        .eq("capture_enabled", true)
        .order("created_at", { ascending: true }),
      admin.from("elite_bigo_host_sources")
        .select("host_id,active")
        .in("host_id", hostIds)
        .eq("active", true),
    ]);
    if (sourceError) throw sourceError;
    if (hostError) throw hostError;

    // The oldest active source row is the stable opaque public key when legacy
    // duplicate source rows exist. Raw BIGO IDs are used only server-side.
    const sourceByHost = new Map<string, { id: string }>();
    for (const row of sourceRows ?? []) {
      if (typeof row.bigo_id === "string" && typeof row.id === "string" && isVerifiedHostSource(row) && !sourceByHost.has(row.bigo_id)) {
        sourceByHost.set(row.bigo_id, { id: row.id });
      }
    }
    const activeEliteHosts = new Set((activeHostRows ?? []).map((row: any) => row.host_id));
    const creators = new Map<string, { id: string; displayName: string; clips: PublicClip[] }>();

    for (const asset of candidateAssets as any[]) {
      const hostId = asset.content_origin.host_id as string;
      const source = sourceByHost.get(hostId);
      if (!source || !activeEliteHosts.has(hostId)) continue;
      if (!isAllowedUpstreamMediaUrl(asset.canonical_url)) continue;

      const creatorId = source.id;
      if (requestedCreatorId && creatorId !== requestedCreatorId) continue;
      if (!creators.has(creatorId)) {
        creators.set(creatorId, {
          id: creatorId,
          displayName: publicCreatorLabel(creatorId),
          clips: [],
        });
      }

      const mediaUrl = new URL("/functions/v1/public-bigo-media", SUPABASE_URL);
      mediaUrl.searchParams.set("asset_id", asset.id);
      mediaUrl.searchParams.set("kind", "video");
      const clip: PublicClip = {
        id: asset.id,
        src: mediaUrl.toString(),
        durationSeconds: asset.duration_seconds == null ? null : Number(asset.duration_seconds),
        width: asset.width ?? null,
        height: asset.height ?? null,
        aspectRatio: asset.aspect_ratio ?? null,
        capturedAt: typeof asset.content_origin?.captured_at === "string" ? asset.content_origin.captured_at : null,
      };
      const cover = asset.cover_qa ?? {};
      const coverVerified = cover.cover_verified === true || cover.cover_verified === "true";
      if (coverVerified && isAllowedUpstreamMediaUrl(cover.cover_url)) {
        const posterUrl = new URL("/functions/v1/public-bigo-media", SUPABASE_URL);
        posterUrl.searchParams.set("asset_id", asset.id);
        posterUrl.searchParams.set("kind", "cover");
        clip.poster = posterUrl.toString();
      }
      creators.get(creatorId)!.clips.push(clip);
    }

    const result = [...creators.values()]
      .filter((creator) => creator.clips.length > 0)
      .map((creator) => ({
        ...creator,
        clips: creator.clips.sort((a, b) => String(b.capturedAt ?? "").localeCompare(String(a.capturedAt ?? ""))),
      }))
      .sort((a, b) => a.displayName.localeCompare(b.displayName));

    return reply({
      ok: true,
      creators: result,
      counts: {
        creators: result.length,
        clips: result.reduce((sum, creator) => sum + creator.clips.length, 0),
      },
    });
  } catch (error) {
    console.error("public-bigo-reels failed", error);
    return reply({ ok: false, error: "creator_media_unavailable" }, 500);
  }
});
