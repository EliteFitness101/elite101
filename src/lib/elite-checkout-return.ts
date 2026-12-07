const checkoutOffers = new Set(["highlight-launch-pack", "creator-starter", "creator-pro", "agency-workspace", "agency-production-retainer"]);

export function getSafeEliteCheckoutReturnTo(candidate: string | null): string | null {
  if (!candidate || !candidate.startsWith("/")) return null;
  try {
    const parsed = new URL(candidate, "https://elite.resofit.fit");
    if (parsed.origin !== "https://elite.resofit.fit" || parsed.pathname !== "/checkout") return null;
    const offer = parsed.searchParams.get("offer");
    if (!offer || !checkoutOffers.has(offer)) return null;
    return `/checkout?offer=${offer}`;
  } catch {
    return null;
  }
}
