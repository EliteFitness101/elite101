import { describe, expect, it } from "vitest";
import { getSafeEliteCheckoutReturnTo } from "@/lib/elite-checkout-return";

describe("Elite checkout post-auth redirect", () => {
  it("preserves an allowed creator checkout offer", () => {
    expect(getSafeEliteCheckoutReturnTo("/checkout?offer=creator-pro")).toBe("/checkout?offer=creator-pro");
  });

  it("allows the one-time launch pack", () => {
    expect(getSafeEliteCheckoutReturnTo("/checkout?offer=highlight-launch-pack")).toBe("/checkout?offer=highlight-launch-pack");
  });

  it("rejects external, protocol-relative, and non-checkout redirects", () => {
    expect(getSafeEliteCheckoutReturnTo("https://attacker.example")).toBeNull();
    expect(getSafeEliteCheckoutReturnTo("//attacker.example/checkout?offer=creator-pro")).toBeNull();
    expect(getSafeEliteCheckoutReturnTo("/dashboard/elite-media")).toBeNull();
  });

  it("preserves Agency Workspace and Agency Production checkout offers", () => {
    expect(getSafeEliteCheckoutReturnTo("/checkout?offer=agency-workspace")).toBe("/checkout?offer=agency-workspace");
    expect(getSafeEliteCheckoutReturnTo("/checkout?offer=agency-production-retainer")).toBe("/checkout?offer=agency-production-retainer");
  });
});
