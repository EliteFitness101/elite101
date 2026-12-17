import { supabase } from "@/integrations/supabase/client";

export type PublicBigoClip = {
  id: string;
  src: string;
  poster?: string;
  durationSeconds: number | null;
  width: number | null;
  height: number | null;
  aspectRatio: string | null;
  capturedAt: string | null;
  captionsUrl?: string;
};

export type PublicBigoCreator = {
  id: string;
  displayName: string;
  clips: PublicBigoClip[];
};

export async function getPublicBigoCreators(creatorId?: string): Promise<PublicBigoCreator[]> {
  const { data, error } = await supabase.functions.invoke("public-model-photo-urls", {
    body: creatorId
      ? { action: "bigo_reels", creator_id: creatorId }
      : { action: "bigo_reels" },
  });
  if (error) throw error;
  if (!data?.ok || !Array.isArray(data.creators)) {
    throw new Error(data?.error || "Creator media is temporarily unavailable.");
  }

  return (data.creators as unknown[]).filter((creator): creator is PublicBigoCreator => {
    if (!creator || typeof creator !== "object") return false;
    const candidate = creator as Record<string, unknown>;
    if (typeof candidate.id !== "string" || typeof candidate.displayName !== "string" || !Array.isArray(candidate.clips)) {
      return false;
    }
    return candidate.clips.every((clip) => {
      if (!clip || typeof clip !== "object") return false;
      const item = clip as Record<string, unknown>;
      return typeof item.id === "string" && typeof item.src === "string";
    });
  });
}
