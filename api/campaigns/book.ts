import { randomUUID } from "node:crypto";
import { HttpError, ownedCampaign, requestBody, restQuery, sendCampaignError, supabaseConfig } from "../../lib/server/campaign-api.js";

export default async function handler(req: any, res: any) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "method_not_allowed" });
  }
  let bookingId: string | null = null;
  try {
    const body = requestBody(req);
    const campaignId = typeof body.campaign_id === "string" ? body.campaign_id : "";
    const modelId = typeof body.model_id === "string" ? body.model_id : "";
    if (!/^[0-9a-f-]{36}$/i.test(campaignId) || !/^[0-9a-f-]{36}$/i.test(modelId)) {
      throw new HttpError(400, "Valid campaign_id and model_id are required.");
    }
    const { actor, campaign, brand } = await ownedCampaign(req, campaignId);
    const models = await restQuery("models", {
      id: `eq.${modelId}`, select: "id,status,rate_ngn", limit: "1",
    }) as Array<{ id: string; status: string; rate_ngn: number | null }>;
    const model = models?.[0];
    if (!model || model.status !== "approved") throw new HttpError(409, "This model is not currently bookable.");
    if (model.rate_ngn == null) throw new HttpError(409, "The model must set a campaign rate before booking.");
    const amountNgn = Number(model.rate_ngn);
    if (!Number.isSafeInteger(amountNgn) || amountNgn < 1 || amountNgn > Number(campaign.budget_ngn)) {
      throw new HttpError(409, "The model's rate is outside this campaign's per-model budget.");
    }

    const matches = await restQuery("matches", {
      campaign_id: `eq.${campaignId}`, model_id: `eq.${modelId}`, select: "id", limit: "1",
    });
    if (!matches?.length) throw new HttpError(409, "This model is no longer matched to the campaign. Refresh matches first.");

    if (campaign.shoot_date) {
      const conflicts = await restQuery("bookings", {
        select: "id,campaigns!inner(shoot_date)",
        model_id: `eq.${modelId}`,
        status: "in.(pending,paid,accepted)",
        "campaigns.shoot_date": `eq.${campaign.shoot_date}`,
      });
      if (conflicts?.length) throw new HttpError(409, "This model already has a booking on the shoot date.");
    }

    const activeBookings = await restQuery("bookings", {
      campaign_id: `eq.${campaignId}`,
      status: "in.(pending,paid,accepted)",
      select: "id",
    });
    if ((activeBookings?.length || 0) >= Number(campaign.slots)) {
      throw new HttpError(409, "All campaign slots are currently reserved.");
    }

    const reference = `ELITECAMP-${randomUUID().replaceAll("-", "")}`;
    const created = await restQuery("bookings", {}, {
      method: "POST",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify({
        brand_id: brand.id,
        campaign_id: campaignId,
        model_id: modelId,
        amount_ngn: amountNgn,
        commission_ngn: 0,
        paystack_ref: reference,
        status: "pending",
      }),
    });
    const booking = created?.[0];
    if (!booking?.id) throw new Error("Booking reservation could not be saved.");
    bookingId = booking.id;

    const secret = process.env.PAYSTACK_SECRET_KEY;
    if (!secret) throw new HttpError(503, "Paystack booking initialization is not configured.");
    const siteUrl = (process.env.ELITE_PUBLIC_URL || "https://elite.resofit.fit").replace(/\/$/, "");
    const response = await fetch("https://api.paystack.co/transaction/initialize", {
      method: "POST",
      headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        email: actor.email,
        amount: amountNgn * 100,
        currency: "NGN",
        reference,
        callback_url: `${siteUrl}/booking/success`,
        metadata: {
          booking_id: booking.id,
          campaign_id: campaignId,
          model_id: modelId,
          brand_id: brand.id,
        },
      }),
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok || payload?.status !== true || payload?.data?.reference !== reference || !payload?.data?.authorization_url) {
      throw new Error("Paystack could not initialize the campaign booking.");
    }
    return res.status(200).json({
      booking_id: booking.id,
      reference,
      authorization_url: payload.data.authorization_url,
      amount_ngn: amountNgn,
    });
  } catch (error) {
    if (bookingId) {
      try {
        await restQuery("bookings", { id: `eq.${bookingId}`, status: "eq.pending" }, {
          method: "PATCH",
          body: JSON.stringify({ status: "cancelled" }),
          headers: { Prefer: "return=minimal" },
        });
      } catch (cleanupError) {
        console.error("Campaign booking cleanup failed:", cleanupError);
      }
    }
    return sendCampaignError(res, error);
  }
}
