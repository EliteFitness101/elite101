import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const admin = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });

// The endpoint returns only short-lived URLs for already-approved public portfolio
// images, so it is safe for anonymous marketplace and preview-origin requests.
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

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (req.method !== "POST") return reply({ ok: false, error: "method_not_allowed" }, 405);

  try {
    let body: Record<string, unknown>;
    try { body = await req.json(); } catch { return reply({ ok: false, error: "invalid_json" }, 400); }
    const requested = body.storage_paths;
    if (!Array.isArray(requested) || requested.length > 40 ||
        requested.some((path) => typeof path !== "string" || path.length < 3 || path.length > 500 || path.includes(".."))) {
      return reply({ ok: false, error: "invalid_storage_paths" }, 400);
    }
    const paths = [...new Set(requested as string[])];
    if (!paths.length) return reply({ ok: true, photos: [] });

    // Never sign arbitrary bucket paths: require a persisted photo link to an
    // approved public model. Drafts and pending/rejected profiles remain private.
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
    return reply({ ok: false, error: "photo_delivery_unavailable" }, 500);
  }
});
