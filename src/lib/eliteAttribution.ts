const STORAGE_KEY = "elite-growth-attribution-v1";

export type EliteAttribution = {
  utm_source?: string;
  utm_medium?: string;
  utm_campaign?: string;
  utm_content?: string;
  utm_term?: string;
  referral_code?: string;
  campaign_id?: string;
  session_id?: string;
  source?: string;
};

export function captureEliteAttribution(): void {
  if (typeof window === "undefined") return;
  try {
    const params = new URLSearchParams(window.location.search);
    const current: EliteAttribution = {
      utm_source: params.get("utm_source") || undefined,
      utm_medium: params.get("utm_medium") || undefined,
      utm_campaign: params.get("utm_campaign") || undefined,
      utm_content: params.get("utm_content") || undefined,
      utm_term: params.get("utm_term") || undefined,
      referral_code: params.get("ref") || params.get("referral_code") || undefined,
      campaign_id: params.get("campaign_id") || undefined,
      source: window.location.pathname,
    };
    const previous = JSON.parse(sessionStorage.getItem(STORAGE_KEY) || "{}") as EliteAttribution;
    const merged = Object.fromEntries(
      Object.entries({ ...current, ...previous }).filter(([, value]) => Boolean(value)),
    ) as EliteAttribution;
    if (!merged.session_id) merged.session_id = crypto.randomUUID();
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(merged));
  } catch {
    // Attribution must never block the visitor journey.
  }
}

export function getEliteAttribution(): EliteAttribution {
  if (typeof window === "undefined") return {};
  captureEliteAttribution();
  try {
    return JSON.parse(sessionStorage.getItem(STORAGE_KEY) || "{}") as EliteAttribution;
  } catch {
    return {};
  }
}
