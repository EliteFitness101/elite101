import {
  isAllowedUpstreamMediaUrl,
  isPublicReelEligible,
  isVerifiedHostSource,
  isSafePublicMediaUrl,
  publicCreatorLabel,
} from "./policy.ts";

const eligibleAsset = (hostId: string) => ({
  qa_status: "approved",
  rights_status: "verified",
  origin_review_status: "approved",
  canonical_url: "https://vbqjvmnhdtdhmeeudqnn.supabase.co/storage/v1/object/public/resofit-social-media/bigo-highlights/asset-uuid.mp4",
  content_origin: {
    host_id: hostId,
    reviewed: true,
    verified: true,
    review_basis: "canonical_room_url_and_host_id_match",
  },
  rights_evidence: {
    host_id: hostId,
    publish_rights: true,
    rights_verified: true,
    independent_rights_verified: true,
    ownership_verified: true,
    verified_registry: true,
    rights_manifest_verified: true,
    source_registry_active: true,
    source_registry_capture_enabled: true,
    configured_republication_authorized: true,
  },
});

Deno.test("public Reel requires host-matched independent rights and QA", () => {
  const hostId = "1043719016";
  const asset = eligibleAsset(hostId);
  if (!isPublicReelEligible(asset, hostId)) throw new Error("Expected approved asset to pass");
  asset.rights_evidence.ownership_verified = false;
  if (isPublicReelEligible(asset, hostId)) throw new Error("Ownership failure must block public delivery");
});

Deno.test("public Reel rejects host identity mismatch", () => {
  const asset = eligibleAsset("1043719016");
  if (isPublicReelEligible(asset, "1102883606")) throw new Error("Host mismatch must be rejected");
});

Deno.test("media URL must use an approved HTTPS host and must not expose BIGO ID", () => {
  const hostId = "1043719016";
  if (!isSafePublicMediaUrl("https://media.resofit.fit/assets/asset-uuid.mp4", hostId)) {
    throw new Error("Expected safe media URL to pass");
  }
  if (isSafePublicMediaUrl("https://dl.dropboxusercontent.com/1043719016-clip.mp4", hostId)) {
    throw new Error("URL containing private BIGO ID must be rejected");
  }
  if (isSafePublicMediaUrl("http://media.resofit.fit/assets/asset.mp4", hostId)) {
    throw new Error("Non-HTTPS URL must be rejected");
  }
});

Deno.test("public creator label is derived from opaque source UUID", () => {
  const label = publicCreatorLabel("7ae90aba-e045-4e86-9edb-0438b7b4343a");
  if (label !== "Creator 7AE90A") throw new Error(`Unexpected label: ${label}`);
});

Deno.test("public creator mapping requires an active BIGO-verified source", () => {
  if (!isVerifiedHostSource({ active: true, capture_enabled: true, metadata: { bigo_verified_host: true } })) {
    throw new Error("Expected verified active source to pass");
  }
  if (isVerifiedHostSource({ active: true, capture_enabled: true, metadata: { bigo_verified_host: false } })) {
    throw new Error("Unverified source must not map to a public creator");
  }
});

Deno.test("private media proxy accepts only approved HTTPS upstream hosts", () => {
  if (!isAllowedUpstreamMediaUrl("https://www.dropbox.com/s/example/cover.jpg?dl=0")) {
    throw new Error("Expected approved Dropbox host to pass");
  }
  if (!isAllowedUpstreamMediaUrl("https://ab2ttlkn9no0tuoa.public.blob.vercel-storage.com/cover.jpg")) {
    throw new Error("Expected approved Vercel Blob host to pass");
  }
  if (isAllowedUpstreamMediaUrl("https://evil.example/asset.mp4")) {
    throw new Error("Unapproved host must be rejected");
  }
  if (isAllowedUpstreamMediaUrl("http://media.resofit.fit/asset.mp4")) {
    throw new Error("Non-HTTPS upstream must be rejected");
  }
});
