import { HttpError, requireUser, supabaseConfig } from "./buffer-oauth.js";

export { HttpError, requireUser, supabaseConfig };

export async function serviceRest(path: string | URL, init: RequestInit = {}) {
  const { url, serviceRoleKey } = supabaseConfig();
  const target = path instanceof URL ? path.toString() : path.startsWith("http") ? path : `${url}/rest/v1/${path}`;
  const headers = new Headers(init.headers || {});
  headers.set("apikey", serviceRoleKey);
  headers.set("Authorization", `Bearer ${serviceRoleKey}`);
  if (init.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  const response = await fetch(target, { ...init, headers });
  const raw = await response.text();
  let payload: any = null;
  if (raw) {
    try { payload = JSON.parse(raw); } catch { payload = { message: raw.slice(0, 500) }; }
  }
  if (!response.ok) {
    const message = payload?.message || payload?.hint || "Campaign data request failed.";
    throw new HttpError(response.status, String(message));
  }
  return payload;
}

export async function restQuery(table: string, params: Record<string, string>, init: RequestInit = {}) {
  const { url } = supabaseConfig();
  const target = new URL(`${url}/rest/v1/${table}`);
  for (const [key, value] of Object.entries(params)) target.searchParams.set(key, value);
  return serviceRest(target, init);
}

export function requestBody(req: any) {
  if (typeof req.body === "string") {
    try { return JSON.parse(req.body); } catch { throw new HttpError(400, "Request body must be valid JSON."); }
  }
  return req.body && typeof req.body === "object" ? req.body : {};
}

export async function ownedCampaign(req: any, campaignId: string) {
  const actor = await requireUser(req);
  const rows = await restQuery("campaigns", {
    id: `eq.${campaignId}`,
    select: "id,brand_id,title,category,city,state,shoot_date,budget_ngn,slots,status",
    limit: "1",
  });
  const campaign = rows?.[0];
  if (!campaign) throw new HttpError(404, "Campaign not found.");
  const brands = await restQuery("brands", {
    id: `eq.${campaign.brand_id}`,
    user_id: `eq.${actor.id}`,
    select: "id",
    limit: "1",
  });
  if (!brands?.length) throw new HttpError(403, "You cannot manage this campaign.");
  return { actor, campaign, brand: brands[0] };
}

export function sendCampaignError(res: any, error: unknown) {
  const status = error instanceof HttpError ? error.status : 500;
  const message = error instanceof Error ? error.message : "Campaign request failed.";
  if (status >= 500) console.error("ELITE NG campaign API error:", error);
  return res.status(status).json({ error: message });
}
