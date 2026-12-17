import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const admin = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const PUBLIC_MEDIA_HOSTS = new Set([
  "vbqjvmnhdtdhmeeudqnn.supabase.co",
  "media.resofit.fit",
  "dl.dropboxusercontent.com",
  "www.dropbox.com",
  "ab2ttlkn9no0tuoa.public.blob.vercel-storage.com",
]);

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, range, if-range, content-type",
  "Access-Control-Allow-Methods": "GET, HEAD, POST, OPTIONS",
  "Access-Control-Expose-Headers": "Accept-Ranges, Content-Length, Content-Range, Content-Type",
  "Content-Type": "application/json",
  "Cache-Control": "no-store",
  "Cross-Origin-Resource-Policy": "cross-origin",
  "X-Content-Type-Options": "nosniff",
  "Vary": "Range",
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: cors });
const mediaError = (status: number, code: string) =>
  reply({ ok: false, error: code }, status);

function isPublicReelEligible(asset: any, hostId: string): boolean {
  const origin = asset.content_origin ?? {};
  const rights = asset.rights_evidence ?? {};
  return asset.qa_status === "approved"
    && asset.rights_status === "verified"
    && asset.origin_review_status === "approved"
    && origin.host_id === hostId
    && origin.reviewed === true
    && origin.verified === true
    && origin.review_basis === "canonical_room_url_and_host_id_match"
    && rights.host_id === hostId
    && rights.publish_rights === true
    && rights.rights_verified === true
    && rights.independent_rights_verified === true
    && rights.ownership_verified === true
    && rights.verified_registry === true
    && rights.rights_manifest_verified === true
    && rights.source_registry_active === true
    && rights.source_registry_capture_enabled === true
    && rights.configured_republication_authorized === true;
}

function isVerifiedHostSource(source: any): boolean {
  return source.active === true
    && source.capture_enabled === true
    && source.metadata?.bigo_verified_host === true;
}

function isAllowedUpstreamMediaUrl(value: unknown): value is string {
  if (typeof value !== "string" || value.length < 12 || value.length > 4096) return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:"
      && PUBLIC_MEDIA_HOSTS.has(url.hostname.toLowerCase())
      && !url.username
      && !url.password
      && !url.port;
  } catch {
    return false;
  }
}

function publicCreatorLabel(sourceId: string): string {
  return \`Creator \${sourceId.replace(/-/g, "").slice(0, 6).toUpperCase()}\`;
}

async function listPublicBigoCreators(requestedCreatorId: unknown) {
  if (requestedCreatorId !== undefined &&
      (typeof requestedCreatorId !== "string" || !UUID.test(requestedCreatorId))) {
    return mediaError(400, "invalid_creator_id");
  }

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

  const sourceByHost = new Map<string, { id: string }>();
  for (const row of sourceRows ?? []) {
    if (typeof row.bigo_id === "string" && typeof row.id === "string" &&
        isVerifiedHostSource(row) && !sourceByHost.has(row.bigo_id)) {
      sourceByHost.set(row.bigo_id, { id: row.id });
    }
  }
  const activeEliteHosts = new Set((activeHostRows ?? []).map((row: any) => row.host_id));
  const creators = new Map<string, { id: string; displayName: string; clips: any[] }>();

  for (const asset of candidateAssets as any[]) {
    const hostId = asset.content_origin.host_id as string;
    const source = sourceByHost.get(hostId);
    if (!source || !activeEliteHosts.has(hostId) || !isAllowedUpstreamMediaUrl(asset.canonical_url)) continue;

    const creatorId = source.id;
    if (requestedCreatorId && creatorId !== requestedCreatorId) continue;
    if (!creators.has(creatorId)) {
      creators.set(creatorId, { id: creatorId, displayName: publicCreatorLabel(creatorId), clips: [] });
    }

    const mediaUrl = new URL("/functions/v1/public-model-photo-urls", SUPABASE_URL);
    mediaUrl.searchParams.set("asset_id", asset.id);
    mediaUrl.searchParams.set("kind", "video");
    const clip: any = {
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
      const posterUrl = new URL("/functions/v1/public-model-photo-urls", SUPABASE_URL);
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
      clips: creator.clips.sort((a, b) =>
        String(b.capturedAt ?? "").localeCompare(String(a.capturedAt ?? ""))),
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
}

async function streamPublicBigoMedia(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const assetId = url.searchParams.get("asset_id") ?? "";
  const kind = url.searchParams.get("kind") ?? "video";
  if (!UUID.test(assetId) || (kind !== "video" && kind !== "cover")) {
    return mediaError(400, "invalid_media_request");
  }

  const { data: asset, error: assetError } = await admin
    .from("content_asset_registry")
    .select("id,canonical_url,asset_type,mime_type,qa_status,rights_status,origin_review_status,content_origin,rights_evidence,cover_qa")
    .eq("id", assetId)
    .eq("source_provider", "bigo_live")
    .eq("asset_type", "video")
    .eq("mime_type", "video/mp4")
    .maybeSingle();
  if (assetError) throw assetError;
  if (!asset) return mediaError(404, "media_not_found");

  const hostId = asset.content_origin?.host_id;
  if (typeof hostId !== "string" || !isPublicReelEligible(asset, hostId)) {
    return mediaError(404, "media_not_public");
  }

  const [{ data: sourceRows, error: sourceError }, { data: activeHost, error: hostError }] = await Promise.all([
    admin.from("bigo_sources")
      .select("id,bigo_id,active,capture_enabled,metadata")
      .eq("bigo_id", hostId)
      .eq("active", true)
      .eq("capture_enabled", true)
      .limit(10),
    admin.from("elite_bigo_host_sources")
      .select("host_id")
      .eq("host_id", hostId)
      .eq("active", true)
      .limit(1)
      .maybeSingle(),
  ]);
  if (sourceError) throw sourceError;
  if (hostError) throw hostError;
  if (!(sourceRows ?? []).some((source: any) => isVerifiedHostSource(source)) || !activeHost) {
    return mediaError(404, "media_not_public");
  }

  let upstreamUrl: string | null = null;
  if (kind === "video") {
    upstreamUrl = asset.canonical_url;
  } else {
    const cover = asset.cover_qa ?? {};
    const verified = cover.cover_verified === true || cover.cover_verified === "true";
    if (!verified) return mediaError(404, "cover_not_public");
    upstreamUrl = typeof cover.cover_url === "string" ? cover.cover_url : null;
  }
  if (!isAllowedUpstreamMediaUrl(upstreamUrl)) return mediaError(404, "media_not_public");

  let upstream = new URL(upstreamUrl);
  if (kind === "cover" && upstream.hostname === "www.dropbox.com") {
    upstream.searchParams.set("raw", "1");
  }

  const upstreamHeaders = new Headers();
  const range = req.headers.get("range");
  if (kind === "video" && range) upstreamHeaders.set("Range", range);
  const ifRange = req.headers.get("if-range");
  if (kind === "video" && ifRange) upstreamHeaders.set("If-Range", ifRange);

  let upstreamResponse: Response | null = null;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    upstreamResponse = await fetch(upstream, {
      method: req.method,
      headers: upstreamHeaders,
      redirect: "manual",
    });
    if (![301, 302, 303, 307, 308].includes(upstreamResponse.status)) break;
    const location = upstreamResponse.headers.get("location");
    await upstreamResponse.body?.cancel();
    if (!location) return mediaError(502, "media_source_unavailable");
    const next = new URL(location, upstream);
    if (!isAllowedUpstreamMediaUrl(next.toString())) return mediaError(502, "media_source_unavailable");
    upstream = next;
    upstreamResponse = null;
  }
  if (!upstreamResponse) return mediaError(502, "media_source_unavailable");
  if (upstreamResponse.status !== 200 && upstreamResponse.status !== 206 && upstreamResponse.status !== 416) {
    await upstreamResponse.body?.cancel();
    return mediaError(502, "media_source_unavailable");
  }

  const upstreamType = upstreamResponse.headers.get("content-type") ?? "";
  if (kind === "cover" && !upstreamType.toLowerCase().startsWith("image/")) {
    await upstreamResponse.body?.cancel();
    return mediaError(502, "cover_source_unavailable");
  }

  const headers = new Headers(cors);
  headers.set("Content-Type", kind === "video" ? "video/mp4" : upstreamType.split(";")[0]);
  headers.set("Content-Disposition", kind === "video"
    ? 'inline; filename="creator-reel.mp4"'
    : 'inline; filename="creator-cover"');
  headers.set("Accept-Ranges", kind === "video" ? "bytes" : "none");
  const contentLength = upstreamResponse.headers.get("content-length");
  const contentRange = upstreamResponse.headers.get("content-range");
  if (contentLength) headers.set("Content-Length", contentLength);
  if (contentRange) headers.set("Content-Range", contentRange);

  return new Response(req.method === "HEAD" ? null : upstreamResponse.body, {
    status: upstreamResponse.status,
    headers,
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });

  try {
    if (req.method === "GET" || req.method === "HEAD") {
      return await streamPublicBigoMedia(req);
    }
    if (req.method !== "POST") return mediaError(405, "method_not_allowed");

    let body: Record<string, unknown>;
    try { body = await req.json(); } catch { return mediaError(400, "invalid_json"); }

    // Additive read-only BIGO listing action; existing photo-signing POST remains intact.
    if (body.action === "bigo_reels") {
      return await listPublicBigoCreators(body.creator_id);
    }

    const requested = body.storage_paths;
    if (!Array.isArray(requested) || requested.length > 40 ||
        requested.some((path) => typeof path !== "string" || path.length < 3 ||
          path.length > 500 || path.includes(".."))) {
      return mediaError(400, "invalid_storage_paths");
    }
    const paths = [...new Set(requested as string[])];
    if (!paths.length) return reply({ ok: true, photos: [] });

    const { data: linkedPhotos, error: photoError } = await admin
      .from("model_photos")
      .select("storage_path,model_id")
      .in("storage_path", paths);
    if (photoError) throw photoError;

    const modelIds = [...new Set((linkedPhotos ?? []).map((photo) => photo.model_id))]
      .filter((id): id is string => typeof id === "string" && UUID.test(id));
    if (!modelIds.length) return reply({ ok: true, photos: [] });

    const { data: approvedModels, error: modelError } = await admin
      .from("models_public")
      .select("id")
      .in("id", modelIds);
    if (modelError) throw modelError;
    const approvedIds = new Set((approvedModels ?? []).map((model) => model.id));
    const approvedPaths = [...new Set((linkedPhotos ?? [])
      .filter((photo) => approvedIds.has(photo.model_id))
      .map((photo) => photo.storage_path))];
    if (!approvedPaths.length) return reply({ ok: true, photos: [] });

    const { data: signed, error: signingError } = await admin.storage
      .from("model-photos")
      .createSignedUrls(approvedPaths, 300);
    if (signingError) throw signingError;

    const photos = (signed ?? [])
      .filter((item) => item.signedUrl && !item.error)
      .map((item) => ({ storage_path: item.path, signed_url: item.signedUrl }));
    return reply({ ok: true, photos });
  } catch (error) {
    console.error("public-model-photo-urls failed", error);
    return mediaError(500, "photo_delivery_unavailable");
  }
});
