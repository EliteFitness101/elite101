import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { getPublicModelPhotoUrls } from "@/lib/publicModelPhotoUrls";
import { Navbar } from "@/components/Navbar";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Loader2, MapPin } from "lucide-react";

const Marketplace = () => {
  const [models, setModels] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState("");
  const [cat, setCat] = useState<string>("all");

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const { data, error } = await (supabase as any)
          .from("models_public")
          .select("id, full_name, city, score, category")
          .order("score", { ascending: false, nullsFirst: false });
        if (error) throw error;
        const ids = (data ?? []).map((model: any) => model.id);
        const { data: photoRows, error: photoError } = ids.length
          ? await supabase.from("model_photos").select("model_id, storage_path, position").in("model_id", ids).order("position", { ascending: true })
          : { data: [] as any[], error: null };
        if (photoError) throw photoError;
        const firstPathByModel = new Map<string, string>();
        (photoRows ?? []).forEach((photo: any) => {
          if (!firstPathByModel.has(photo.model_id)) firstPathByModel.set(photo.model_id, photo.storage_path);
        });
        const urls = await getPublicModelPhotoUrls([...firstPathByModel.values()]);
        const enriched = (data ?? []).map((model: any) => ({
          ...model,
          photoUrl: urls.get(firstPathByModel.get(model.id) ?? "") ?? "",
        }));
        if (active) setModels(enriched);
      } catch (error) {
        console.error("Unable to load approved model marketplace:", error);
        if (active) setModels([]);
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, []);

  const filtered = models.filter((model) => {
    if (cat !== "all" && model.category !== cat) return false;
    if (q && !`${model.full_name} ${model.city}`.toLowerCase().includes(q.toLowerCase())) return false;
    return true;
  });

  return (
    <div className="min-h-screen">
      <Navbar />
      <div className="container py-10 space-y-6">
        <div>
          <div className="text-xs uppercase tracking-[0.3em] text-gold">Marketplace</div>
          <h1 className="font-display text-4xl mt-1">Discover talent</h1>
        </div>
        <div className="flex gap-3 flex-wrap">
          <Input placeholder="Search by name or city" value={q} onChange={(event) => setQ(event.target.value)} className="max-w-xs" />
          <Select value={cat} onValueChange={setCat}>
            <SelectTrigger className="max-w-[180px]"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All categories</SelectItem>
              {["Platinum", "Commercial", "Influencer", "Training"].map((category) => <SelectItem key={category} value={category}>{category}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>

        {loading ? (
          <div className="flex justify-center py-20"><Loader2 className="h-8 w-8 animate-spin text-gold" /></div>
        ) : filtered.length === 0 ? (
          <div className="glass-strong rounded-3xl p-10 text-center">
            <p className="text-muted-foreground">No approved models yet. Be the first — apply now.</p>
          </div>
        ) : (
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
            {filtered.map((model) => (
              <Link key={model.id} to={`/models/${model.id}`} className="glass-strong rounded-2xl overflow-hidden hover:border-gold transition group">
                <div className="aspect-[4/5] bg-muted relative">
                  {model.photoUrl ? (
                    <img src={model.photoUrl} alt={model.full_name} className="h-full w-full object-cover group-hover:scale-105 transition" />
                  ) : (
                    <div className="h-full w-full flex items-center justify-center text-xs text-muted-foreground">Portfolio image unavailable</div>
                  )}
                  {model.score != null && (
                    <div className="absolute top-2 right-2 glass-strong rounded-full px-2.5 py-0.5">
                      <span className="font-display text-sm text-gradient-gold">{model.score}</span>
                    </div>
                  )}
                </div>
                <div className="p-3">
                  <div className="font-medium truncate">{model.full_name}</div>
                  <div className="flex items-center justify-between mt-1">
                    <span className="text-xs text-muted-foreground flex items-center gap-1">
                      <MapPin className="h-3 w-3" />{model.city}
                    </span>
                    {model.category && <Badge variant="outline" className="text-[10px]">{model.category}</Badge>}
                  </div>
                </div>
              </Link>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export default Marketplace;
