import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import {
  isAllowedUpstreamMediaUrl,
  isPublicReelEligible,
  isVerifiedHostSource,
} from "../public-bigo-reels/policy.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const admin = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, range, if-range, content-type",
  "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
  "Access-Control-Expose-Headers": "Accept-Ranges, Content-Length, Content-Range, Content-Type",
  "Cache-Control": "no-store",
  "Cross-Origin-Resource-Policy": "cross-origin",
  "X-Content-Type-Options": "nosniff",
  "Vary": "Range",
};
const errorResponse = (status: number, code: string) =>
  new Response(JSON.stringify({ ok: false, error: code }), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (req.method !== "GET" && req.method !== "HEAD") return errorResponse(405, "method_not_allowed");

  const url = new URL(req.url);
  const assetId = url.searchParams.get("asset_id") ?? "";
  const kind = url.searchParams.get("kind") ?? "video";
  if (!UUID.test(assetId) || (kind !== "video" && kind !== "cover")) {
    return errorResponse(400, "invalid_media_request");
  }

  try {
    const { data: asset, error: assetError } = await admin
      .from("content_asset_registry")
      .select("id,canonical_url,asset_type,mime_type,qa_status,rights_status,origin_review_status,content_origin,rights_evidence,cover_qa")
      .eq("id", assetId)
      .eq("source_provider", "bigo_live")
      .eq("asset_type", "video")
      .eq("mime_type", "video/mp4")
      .maybeSingle();
    if (assetError) throw assetError;
    if (!asset) return errorResponse(404, "media_not_found");

    const hostId = asset.content_origin?.host_id;
    if (typeof hostId !== "string" || !isPublicReelEligible(asset, hostId)) {
      return errorResponse(404, "media_not_public");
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
      return errorResponse(404, "media_not_public");
    }

    let upstreamUrl: string | null = null;
    if (kind === "video") {
      upstreamUrl = asset.canonical_url;
    } else {
      const cover = asset.cover_qa ?? {};
      const verified = cover.cover_verified === true || cover.cover_verified === "true";
      if (!verified) return errorResponse(404, "cover_not_public");
      upstreamUrl = typeof cover.cover_url === "string" ? cover.cover_url : null;
    }
    if (!isAllowedUpstreamMediaUrl(upstreamUrl)) return errorResponse(404, "media_not_public");

    let upstream = new URL(upstreamUrl);
    // Dropbox shared cover links must resolve to the raw image, not its HTML preview.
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
      if (!location) return errorResponse(502, "media_source_unavailable");
      const next = new URL(location, upstream);
      if (!isAllowedUpstreamMediaUrl(next.toString())) return errorResponse(502, "media_source_unavailable");
      upstream = next;
      upstreamResponse = null;
    }
    if (!upstreamResponse) return errorResponse(502, "media_source_unavailable");
    if (upstreamResponse.status !== 200 && upstreamResponse.status !== 206 && upstreamResponse.status !== 416) {
      await upstreamResponse.body?.cancel();
      return errorResponse(502, "media_source_unavailable");
    }

    const upstreamType = upstreamResponse.headers.get("content-type") ?? "";
    if (kind === "cover" && !upstreamType.toLowerCase().startsWith("image/")) {
      await upstreamResponse.body?.cancel();
      return errorResponse(502, "cover_source_unavailable");
    }

    const headers = new Headers(cors);
    headers.set("Content-Type", kind === "video" ? "video/mp4" : upstreamType.split(";")[0]);
    headers.set("Content-Disposition", kind === "video" ? 'inline; filename="creator-reel.mp4"' : 'inline; filename="creator-cover"');
    const contentLength = upstreamResponse.headers.get("content-length");
    const contentRange = upstreamResponse.headers.get("content-range");
    const acceptRanges = upstreamResponse.headers.get("accept-ranges");
    if (contentLength) headers.set("Content-Length", contentLength);
    if (contentRange) headers.set("Content-Range", contentRange);
    if (acceptRanges) headers.set("Accept-Ranges", acceptRanges);

    return new Response(req.method === "HEAD" ? null : upstreamResponse.body, {
      status: upstreamResponse.status,
      headers,
    });
  } catch (error) {
    console.error("public-bigo-media failed", error);
    return errorResponse(500, "media_unavailable");
  }
});
