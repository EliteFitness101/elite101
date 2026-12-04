import { describe, expect, it } from "vitest";
import { persistedAttributionIdentity } from "../../supabase/functions/paystack-init/attribution";

describe("checkout attribution persistence identifiers", () => {
  it("preserves anonymous ID and RSID for conversion and campaign records", () => {
    expect(persistedAttributionIdentity({
      anonymous_id: "anon-elite-test-01",
      rsid: "RSID-ELITE-TEST-01",
    })).toEqual({
      anonymous_id: "anon-elite-test-01",
      rsid: "RSID-ELITE-TEST-01",
    });
  });

  it("normalizes absent identifiers to null rather than dropping the fields", () => {
    expect(persistedAttributionIdentity({ anonymous_id: "", rsid: undefined })).toEqual({
      anonymous_id: null,
      rsid: null,
    });
  });
});
