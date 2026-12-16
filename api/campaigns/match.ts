import { HttpError, ownedCampaign, requestBody, restQuery, sendCampaignError } from "../../lib/server/campaign-api.js";

export default async function handler(req: any, res: any) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "method_not_allowed" });
  }
  try {
    const body = requestBody(req);
    const campaignId = typeof body.campaign_id === "string" ? body.campaign_id : "";
    if (!/^[0-9a-f-]{36}$/i.test(campaignId)) throw new HttpError(400, "A valid campaign_id is required.");
    const { campaign } = await ownedCampaign(req, campaignId);

    const models = await restQuery("models", {
      status: "eq.approved",
      select: "id,city,state,score,category,rate_ngn",
    }) as Array<{ id: string; city: string | null; state: string | null; score: number | null; category: string | null; rate_ngn: number | null }>;

    const unavailable = new Set<string>();
    if (campaign.shoot_date) {
      const conflicts = await restQuery("bookings", {
        select: "model_id,campaigns!inner(shoot_date)",
        status: "in.(pending,paid,accepted)",
        "campaigns.shoot_date": `eq.${campaign.shoot_date}`,
        campaign_id: `neq.${campaignId}`,
      }) as Array<{ model_id: string }>;
      for (const row of conflicts || []) unavailable.add(row.model_id);
    }

    const budget = Number(campaign.budget_ngn || 0);
    const ranked = (models || [])
      .filter((model) => {
        if (unavailable.has(model.id)) return false;
        if (campaign.category && model.category && model.category !== campaign.category) return false;
        if (model.rate_ngn != null && Number(model.rate_ngn) > budget) return false;
        return true;
      })
      .map((model) => {
        const category_fit = model.category === campaign.category ? 35 : 0;
        let location = 0;
        if (model.city && campaign.city && model.city.trim().toLowerCase() === campaign.city.trim().toLowerCase()) location = 20;
        else if (model.state && campaign.state && model.state.trim().toLowerCase() === campaign.state.trim().toLowerCase()) location = 10;
        const ai_score = Math.round(Math.max(0, Math.min(100, Number(model.score || 0))) * 0.3);
        const budget_fit = model.rate_ngn == null ? 0 : 15;
        return {
          campaign_id: campaignId,
          model_id: model.id,
          total_score: Math.min(100, category_fit + location + ai_score + budget_fit),
          breakdown: {
            category_fit, location, ai_score, budget_fit, category_status: model.category == null ? "not_set" : "matched",
            rate_ngn: model.rate_ngn == null ? null : Number(model.rate_ngn),
            rate_status: model.rate_ngn == null ? "not_set" : "within_budget",
            availability_status: "no_conflicting_booking_found",
          },
        };
      })
      .sort((a, b) => b.total_score - a.total_score)
      .slice(0, 30);

    if (ranked.length) {
      await restQuery("matches", { on_conflict: "campaign_id,model_id" }, {
        method: "POST",
        headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
        body: JSON.stringify(ranked),
      });
    }
    const staleParams: Record<string, string> = { campaign_id: `eq.${campaignId}` };
    if (ranked.length) staleParams.model_id = `not.in.(${ranked.map((row) => row.model_id).join(",")})`;
    await restQuery("matches", staleParams, { method: "DELETE", headers: { Prefer: "return=minimal" } });

    return res.status(200).json({
      ok: true,
      count: ranked.length,
      unavailable_count: unavailable.size,
      budget_unconfirmed_count: ranked.filter((row) => row.breakdown.rate_status === "not_set").length,
    });
  } catch (error) {
    return sendCampaignError(res, error);
  }
}
