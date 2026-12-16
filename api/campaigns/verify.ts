import { HttpError, requestBody, restQuery, sendCampaignError } from "../../lib/server/campaign-api.js";

export default async function handler(req: any, res: any) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ success: false, error: "method_not_allowed" });
  }
  try {
    const body = requestBody(req);
    const reference = typeof body.reference === "string" ? body.reference : "";
    if (!/^ELITECAMP-[0-9a-f]{32}$/i.test(reference)) throw new HttpError(400, "A valid campaign booking reference is required.");

    const bookings = await restQuery("bookings", {
      paystack_ref: `eq.${reference}`,
      select: "id,amount_ngn,status,paystack_ref",
      limit: "1",
    });
    const existing = bookings?.[0];
    if (!existing) throw new HttpError(404, "Booking reference not found.");
    if (["paid", "accepted", "completed"].includes(existing.status)) {
      return res.status(200).json({ success: true, booking: existing });
    }

    const secret = process.env.PAYSTACK_SECRET_KEY;
    if (!secret) throw new HttpError(503, "Paystack verification is not configured.");
    const response = await fetch(`https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`, {
      headers: { Authorization: `Bearer ${secret}` },
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok || payload?.status !== true) throw new Error(payload?.message || "Paystack verification failed.");

    const transaction = payload.data;
    const amountMatches = Number(transaction?.amount) === Number(existing.amount_ngn) * 100;
    const currencyMatches = transaction?.currency === "NGN";
    const referenceMatches = transaction?.reference === reference;
    if (!amountMatches || !currencyMatches || !referenceMatches) {
      throw new HttpError(409, "Payment details do not match this booking.");
    }

    const success = transaction.status === "success";
    const updated = await restQuery("bookings", {
      id: `eq.${existing.id}`, paystack_ref: `eq.${reference}`,
    }, {
      method: "PATCH",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify({ status: success ? "paid" : "cancelled" }),
    });
    return res.status(200).json({ success, booking: updated?.[0] || null });
  } catch (error) {
    return sendCampaignError(res, error);
  }
}
