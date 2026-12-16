import { useEffect } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { ArrowRight, Sparkles } from "lucide-react";
import { Navbar } from "@/components/Navbar";
import { supabase } from "@/integrations/supabase/client";

type ShopIntent = "creator" | "digital";

type ShopIntelligenceRedirectProps = {
  intent: ShopIntent;
  collectionSlug: string;
  title: string;
};

type RecommendationResponse = {
  hybrid_collections?: Array<{
    slug?: string;
    path?: string;
    relevance?: number;
  }>;
};

export default function ShopIntelligenceRedirect({
  intent,
  collectionSlug,
  title,
}: ShopIntelligenceRedirectProps) {
  const navigate = useNavigate();
  const location = useLocation();
  const query = location.search;

  useEffect(() => {
    let active = true;

    const resolveDestination = async () => {
      const fallback = `/shop/collection/${collectionSlug}`;
      try {
        const { data, error } = await supabase.functions.invoke<RecommendationResponse>(
          "chatb2k-commerce-recommendations",
          {
            body: {
              domain: "elite.resofit.fit",
              intent,
              limit: 12,
            },
          },
        );

        const recommended = !error
          ? data?.hybrid_collections?.find((entry) =>
              entry.slug === collectionSlug &&
              typeof entry.path === "string" &&
              entry.path.startsWith("/shop/collection/")
            )
          : undefined;
        const destination = recommended?.path || fallback;

        if (active) navigate(`${destination}${query}`, { replace: true });
      } catch {
        if (active) navigate(`${fallback}${query}`, { replace: true });
      }
    };

    void resolveDestination();
    return () => { active = false; };
  }, [collectionSlug, intent, navigate, query]);

  return (
    <main className="elite-page min-h-screen overflow-hidden text-white">
      <Navbar />
      <div className="elite-atmosphere" aria-hidden="true"><span /><span /><span /></div>
      <section className="relative z-10 mx-auto flex min-h-[70vh] max-w-3xl flex-col items-center justify-center px-6 py-20 text-center">
        <Sparkles className="h-8 w-8 text-[#e9c979]" />
        <p className="elite-kicker mt-5">CHATB2K OMNI · COMMERCE INTELLIGENCE</p>
        <h1 className="mt-4 text-3xl font-semibold tracking-tight sm:text-5xl">{title}</h1>
        <p className="mt-4 max-w-xl text-sm leading-7 text-white/60">
          Resolving the current ChatB2K recommendations and the correct product pages.
        </p>
        <div className="mt-7 h-1 w-40 overflow-hidden rounded-full bg-white/10">
          <div className="h-full w-1/2 animate-pulse rounded-full bg-[#e9c979]" />
        </div>
        <Link
          to={`/shop/collection/${collectionSlug}${query}`}
          className="mt-8 inline-flex items-center gap-2 text-sm text-[#f4d58b] hover:text-white"
        >
          Open the curated collection <ArrowRight className="h-4 w-4" />
        </Link>
      </section>
    </main>
  );
}
