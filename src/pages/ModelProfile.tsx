import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { getPublicModelPhotoUrls } from "@/lib/publicModelPhotoUrls";
import { Navbar } from "@/components/Navbar";
import { Badge } from "@/components/ui/badge";
import { Loader2, MapPin, Instagram } from "lucide-react";

const ModelProfile = () => {
  const { id } = useParams();
  const [model, setModel] = useState<any>(null);
  const [photos, setPhotos] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    (async () => {
      if (!id) { setLoading(false); return; }
      try {
        const { data, error } = await (supabase as any).from("models_public").select("*").eq("id", id).maybeSingle();
        if (error) throw error;
        if (!active) return;
        setModel(data);
        if (data) {
          const { data: photoRows, error: photoError } = await supabase
            .from("model_photos").select("storage_path, position").eq("model_id", id).order("position", { ascending: true });
          if (photoError) throw photoError;
          const urls = await getPublicModelPhotoUrls((photoRows ?? []).map((photo) => photo.storage_path));
          if (!active) return;
          setPhotos((photoRows ?? []).map((photo) => urls.get(photo.storage_path) ?? "").filter(Boolean));
        }
      } catch (error) {
        console.error("Unable to load approved model profile:", error);
        if (active) setPhotos([]);
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, [id]);

  if (loading) return <div className="min-h-screen"><Navbar /><div className="container py-20 flex justify-center"><Loader2 className="h-8 w-8 animate-spin text-gold" /></div></div>;
  if (!model) return <div className="min-h-screen"><Navbar /><div className="container py-20 text-center text-muted-foreground">Model not found</div></div>;

  return (
    <div className="min-h-screen">
      <Navbar />
      <div className="container py-10 grid md:grid-cols-3 gap-6">
        <div className="md:col-span-2 space-y-3">
          {photos[0] && <img src={photos[0]} alt={model.full_name} className="w-full rounded-3xl object-cover aspect-[4/5]" />}
          {photos.length > 1 && (
            <div className="grid grid-cols-3 gap-2">
              {photos.slice(1).map((url, index) => <img key={index} src={url} className="aspect-square object-cover rounded-xl" alt="" />)}
            </div>
          )}
          {!photos.length && <div className="rounded-2xl bg-muted p-8 text-center text-sm text-muted-foreground">Portfolio images are temporarily unavailable.</div>}
        </div>
        <div className="space-y-4">
          <div>
            <h1 className="font-display text-4xl">{model.full_name}</h1>
            <div className="flex flex-wrap gap-2 mt-2">
              {model.category && <Badge variant="outline">{model.category}</Badge>}
              {model.score != null && <Badge variant="outline" className="border-gold text-gold">Score {model.score}</Badge>}
            </div>
            <div className="text-sm text-muted-foreground mt-3 space-y-1">
              {model.city && <div className="flex items-center gap-1.5"><MapPin className="h-3.5 w-3.5" />{model.city}, {model.state}</div>}
              {model.instagram && <div className="flex items-center gap-1.5"><Instagram className="h-3.5 w-3.5" />@{model.instagram}</div>}
            </div>
          </div>
          {model.bio && (
            <div className="glass rounded-2xl p-4">
              <div className="text-xs uppercase tracking-wider text-gold mb-2">About</div>
              <p className="text-sm">{model.bio}</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default ModelProfile;
