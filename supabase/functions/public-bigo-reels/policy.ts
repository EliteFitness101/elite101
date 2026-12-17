export type ReelAsset = {
  qa_status?: string | null;
  rights_status?: string | null;
  origin_review_status?: string | null;
  canonical_url?: string | null;
  content_origin?: Record<string, unknown> | null;
  rights_evidence?: Record<string, unknown> | null;
};

const PUBLIC_MEDIA_HOSTS = new Set([
  "vbqjvmnhdtdhmeeudqnn.supabase.co",
  "media.resofit.fit",
  "dl.dropboxusercontent.com",
]);

export function isPublicReelEligible(asset: ReelAsset, hostId: string): boolean {
  const origin = asset.content_origin ?? {};
  const rights = asset.rights_evidence ?? {};
  return asset.qa_status === "approved"
    && asset.rights_status === "verified"
    && asset.origin_review_status === "approved"
    && origin.host_id === hostId
    && origin.reviewed === true
    && origin.verified === true
    && origin.review_basis === "canonical_room_url_and_host_id_match"
    && rights.host_id === hostId
    && rights.publish_rights === true
    && rights.rights_verified === true
    && rights.independent_rights_verified === true
    && rights.ownership_verified === true
    && rights.verified_registry === true
    && rights.rights_manifest_verified === true
    && rights.source_registry_active === true
    && rights.source_registry_capture_enabled === true
    && rights.configured_republication_authorized === true;
}

export function isSafePublicMediaUrl(value: unknown, hostId: string): value is string {
  if (typeof value !== "string" || value.length < 12 || value.length > 2048) return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:"
      && PUBLIC_MEDIA_HOSTS.has(url.hostname.toLowerCase())
      && !value.toLowerCase().includes(hostId.toLowerCase());
  } catch {
    return false;
  }
}

export function publicCreatorLabel(sourceId: string): string {
  return `Creator ${sourceId.replace(/-/g, "").slice(0, 6).toUpperCase()}`;
}

export function isVerifiedHostSource(source: {
  active?: boolean | null;
  capture_enabled?: boolean | null;
  metadata?: Record<string, unknown> | null;
}): boolean {
  return source.active === true
    && source.capture_enabled === true
    && source.metadata?.bigo_verified_host === true;
}

export function isAllowedUpstreamMediaUrl(value: unknown): value is string {
  if (typeof value !== "string" || value.length < 12 || value.length > 4096) return false;
  try {
    const url = new URL(value);
    const allowedHosts = new Set([
      "vbqjvmnhdtdhmeeudqnn.supabase.co",
      "media.resofit.fit",
      "dl.dropboxusercontent.com",
      "www.dropbox.com",
      "ab2ttlkn9no0tuoa.public.blob.vercel-storage.com",
    ]);
    return url.protocol === "https:"
      && allowedHosts.has(url.hostname.toLowerCase())
      && !url.username
      && !url.password
      && !url.port;
  } catch {
    return false;
  }
}
