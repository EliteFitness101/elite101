import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { getPublicModelPhotoUrls } from "@/lib/publicModelPhotoUrls";
import { Navbar } from "@/components/Navbar";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ArrowRight, Clapperboard, Loader2, MapPin } from "lucide-react";

type MarketplaceModel = {
  id: string;
  full_name: string;
  city: string | null;
  score: number | null;
  category: string | null;
  photoUrl: string;
};

const Marketplace = () => {
  const [models, setModels] = useState<MarketplaceModel[]>([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState("");
  const [cat, setCat] = useState<string>("all");

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const { data, error } = await supabase
          .from("models_public")
          .select("id, full_name, city, score, category")
          .order("score", { ascending: false, nullsFirst: false });
        if (error) throw error;
        const ids = (data ?? []).flatMap((model) => model.id ? [model.id] : []);
        const { data: photoRows, error: photoError } = ids.length
          ? await supabase.from("model_photos").select("model_id, storage_path, position").in("model_id", ids).order("position", { ascending: true })
          : { data: [] as Array<{ model_id: string; storage_path: string; position: number }>, error: null };
        if (photoError) throw photoError;
        const firstPathByModel = new Map<string, string>();
        (photoRows ?? []).forEach((photo) => {
          if (!firstPathByModel.has(photo.model_id)) firstPathByModel.set(photo.model_id, photo.storage_path);
        });
        const urls = await getPublicModelPhotoUrls([...firstPathByModel.values()]);
        const enriched: MarketplaceModel[] = (data ?? []).flatMap((model) => {
          if (!model.id || !model.full_name) return [];
          const storagePath = firstPathByModel.get(model.id) ?? "";
          return [{
            id: model.id,
            full_name: model.full_name,
            city: model.city,
            score: model.score,
            category: model.category,
            photoUrl: urls.get(storagePath) ?? "",
          }];
        });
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
    <main className="min-h-screen bg-[#fffdfd] text-[#2b2028]">
      <Navbar variant="luxe" />
      <div className="mx-auto max-w-7xl space-y-8 px-4 py-8 sm:px-6 sm:py-12">
        <div>
          <div className="inline-flex items-center gap-2 rounded-full border border-rose-200 bg-rose-50 px-3.5 py-1.5 text-[11px] font-bold uppercase tracking-[.22em] text-rose-700">Elite NG · Talent marketplace</div>
          <h1 className="mt-4 text-4xl font-semibold tracking-tight text-[#2b2028] sm:text-5xl">Discover exceptional talent<span className="text-rose-400">.</span></h1>
          <p className="mt-3 max-w-2xl text-base leading-7 text-[#806d79] sm:text-lg">Find approved models and creative professionals for campaigns, collaborations and brand experiences.</p>
        </div>

        <Link to="/creators" className="group relative flex flex-wrap items-center justify-between gap-4 overflow-hidden rounded-[1.75rem] border border-rose-200/80 bg-gradient-to-r from-[#fff5f8] via-white to-[#fff8ee] p-5 shadow-[0_18px_55px_rgba(116,63,87,.09)] transition hover:-translate-y-0.5 hover:border-rose-300 sm:p-7">
          <div className="flex items-center gap-4">
            <div className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl border border-rose-200 bg-white text-rose-600 shadow-sm"><Clapperboard className="h-6 w-6" /></div>
            <div>
              <p className="text-[10px] font-bold uppercase tracking-[.22em] text-rose-600">Creator Collection</p>
              <h2 className="mt-1 text-xl font-semibold text-[#352630] sm:text-2xl">Explore creator Reels</h2>
              <p className="mt-1 text-sm text-[#806d79]">Separate BIGO host media collection · rights-filtered clips</p>
            </div>
          </div>
          <span className="inline-flex items-center gap-2 rounded-full border border-rose-200 bg-gradient-to-r from-rose-200 to-amber-100 px-4 py-2.5 text-sm font-semibold text-[#432b38] shadow-sm">Explore Reels <ArrowRight className="h-4 w-4 transition group-hover:translate-x-1" /></span>
        </Link>

        <div className="flex flex-wrap gap-3 rounded-2xl border border-rose-100 bg-white p-3 shadow-[0_8px_30px_rgba(116,63,87,.05)]">
          <Input placeholder="Search by name or city" value={q} onChange={(event) => setQ(event.target.value)} className="h-11 max-w-xs rounded-full border-rose-100 bg-[#fffafb] text-[#382b34] placeholder:text-[#a28d99] focus-visible:ring-rose-300" />
          <Select value={cat} onValueChange={setCat}>
            <SelectTrigger className="h-11 max-w-[180px] rounded-full border-rose-100 bg-[#fffafb] text-[#382b34]"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All categories</SelectItem>
              {["Platinum", "Commercial", "Influencer", "Training"].map((category) => <SelectItem key={category} value={category}>{category}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>

        {loading ? (
          <div className="flex justify-center py-20"><Loader2 className="h-8 w-8 animate-spin text-gold" /></div>
        ) : filtered.length === 0 ? (
          <div className="rounded-3xl border border-rose-100 bg-white p-10 text-center shadow-sm">
            <p className="text-[#786674]">No approved models are currently listed. Check back soon or apply to join the marketplace.</p>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-4 sm:gap-5 md:grid-cols-3 lg:grid-cols-4">
            {filtered.map((model) => (
              <Link key={model.id} to={`/models/${model.id}`} className="group overflow-hidden rounded-[1.4rem] border border-rose-100 bg-white shadow-[0_12px_36px_rgba(116,63,87,.07)] transition duration-300 hover:-translate-y-1 hover:border-rose-300 hover:shadow-[0_20px_45px_rgba(116,63,87,.13)]">
                <div className="relative aspect-[4/5] bg-gradient-to-br from-rose-50 to-amber-50">
                  {model.photoUrl ? (
                    <img src={model.photoUrl} alt={model.full_name} className="h-full w-full object-cover transition duration-500 group-hover:scale-105" />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center px-3 text-center text-xs text-[#a08b98]">Portfolio image unavailable</div>
                  )}
                  {model.score != null && (
                    <div className="absolute right-3 top-3 rounded-full border border-white/70 bg-white/90 px-3 py-1 shadow-sm backdrop-blur">
                      <span className="text-sm font-semibold text-rose-700">{model.score}</span>
                    </div>
                  )}
                </div>
                <div className="p-3.5 sm:p-4">
                  <div className="truncate text-sm font-semibold text-[#332630] sm:text-base">{model.full_name}</div>
                  <div className="flex items-center justify-between mt-1">
                    <span className="flex items-center gap-1 text-xs text-[#8c7985]">
                      <MapPin className="h-3 w-3" />{model.city}
                    </span>
                    {model.category && <Badge variant="outline" className="rounded-full border-rose-200 bg-rose-50 text-[10px] text-rose-700">{model.category}</Badge>}
                  </div>
                </div>
              </Link>
            ))}
          </div>
        )}
      </div>
    </main>
  );
};

export default Marketplace;
