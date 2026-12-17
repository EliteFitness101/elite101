import { supabase } from "@/integrations/supabase/client";

export type PublicBigoClip = {
  id: string;
  src: string;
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
  const { data, error } = await supabase.functions.invoke("public-bigo-reels", {
    body: creatorId ? { creator_id: creatorId } : {},
  });
  if (error) throw error;
  if (!data?.ok || !Array.isArray(data.creators)) {
    throw new Error(data?.error || "Creator media is temporarily unavailable.");
  }

  return data.creators.filter((creator: any) =>
    typeof creator?.id === "string"
    && typeof creator?.displayName === "string"
    && Array.isArray(creator?.clips)
    && creator.clips.every((clip: any) =>
      typeof clip?.id === "string" && typeof clip?.src === "string"
    )
  ) as PublicBigoCreator[];
}
