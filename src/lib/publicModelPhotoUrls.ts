import { supabase } from "@/integrations/supabase/client";

export async function getPublicModelPhotoUrls(storagePaths: string[]): Promise<Map<string, string>> {
  const paths = [...new Set(storagePaths.filter((path) => typeof path === "string" && path.length > 0))];
  if (!paths.length) return new Map();

  const { data, error } = await supabase.functions.invoke("public-model-photo-urls", {
    body: { storage_paths: paths },
  });
  if (error) throw error;

  const photos = Array.isArray(data?.photos) ? data.photos : [];
  return new Map(
    photos
      .filter((photo: any) => typeof photo.storage_path === "string" && typeof photo.signed_url === "string")
      .map((photo: any) => [photo.storage_path, photo.signed_url] as [string, string]),
  );
}
