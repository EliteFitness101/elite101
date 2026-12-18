import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Clapperboard, LoaderCircle, RefreshCw, Sparkles } from "lucide-react";
import { Navbar } from "@/components/Navbar";
import { getPublicBigoCreators, type PublicBigoCreator } from "@/lib/publicBigoReels";

export default function CreatorCollection() {
  const [creators, setCreators] = useState<PublicBigoCreator[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  const loadCreators = useCallback(async () => {
    setLoading(true);
    setFailed(false);
    try {
      setCreators(await getPublicBigoCreators());
    } catch (error) {
      console.error("Unable to load rights-approved BIGO creator Reels:", error);
      setCreators([]);
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void loadCreators(); }, [loadCreators]);

  return (
    <main className="min-h-screen overflow-hidden bg-[#fffdfd] text-[#2b2028]">
      <Navbar variant="luxe" />
      <section className="relative isolate overflow-hidden border-b border-rose-100 bg-gradient-to-br from-[#fff6f8] via-white to-[#fff8ee] px-4 pb-12 pt-12 sm:px-6 sm:pb-16 sm:pt-16">
        <div className="pointer-events-none absolute -right-24 -top-24 h-96 w-96 rounded-full bg-rose-300/30 blur-[110px]" />
        <div className="pointer-events-none absolute -bottom-36 left-1/4 h-80 w-80 rounded-full bg-amber-200/35 blur-[100px]" />
        <div className="relative mx-auto max-w-7xl">
          <div className="inline-flex items-center gap-2 rounded-full border border-rose-200 bg-white/85 px-4 py-2 text-[11px] font-bold uppercase tracking-[.24em] text-rose-700 shadow-sm backdrop-blur-xl">
            <Sparkles className="h-4 w-4" /> Creator Collection
          </div>
          <h1 className="mt-6 max-w-4xl text-4xl font-semibold leading-[1.02] tracking-tight text-[#30232d] sm:text-6xl lg:text-7xl">
            A world of creators<span className="text-rose-200">.</span>
          </h1>
          <p className="mt-5 max-w-2xl text-base leading-7 text-[#786674] sm:text-lg">
            Discover. Connect. Experience. Explore rights-approved creator Reels from the Elite NG community.
          </p>
          <div className="mt-7 flex flex-wrap items-center gap-3 text-xs text-[#806d79]">
            <span className="rounded-full border border-rose-100 bg-white/80 px-3 py-2 shadow-sm">Rose-gold glass</span>
            <span className="rounded-full border border-rose-100 bg-white/85 px-3 py-2 shadow-sm">Vertical Reels</span>
            <span className="rounded-full border border-rose-100 bg-white/85 px-3 py-2 shadow-sm">Rights-filtered media</span>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-4 py-9 sm:px-6 sm:py-12">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[.28em] text-rose-600">Explore Reels</p>
            <h2 className="mt-2 text-2xl font-semibold tracking-tight text-[#30232d] sm:text-3xl">The creator collection</h2>
            <p className="mt-2 text-sm text-[#8a7783]">Public creator IDs are masked. Private BIGO identifiers are never sent to the browser.</p>
          </div>
          {!loading && !failed && <span className="rounded-full border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700">{creators.length} creators</span>}
        </div>

        {loading ? (
          <div className="flex min-h-64 items-center justify-center gap-3 text-sm text-[#8a7783]">
            <LoaderCircle className="h-5 w-5 animate-spin text-rose-200" /> Loading approved creator media…
          </div>
        ) : failed ? (
          <div className="rounded-3xl border border-rose-100 bg-white p-8 text-center shadow-sm">
            <p className="text-[#51404b]">Creator media could not be loaded right now.</p>
            <button type="button" onClick={() => void loadCreators()} className="mt-4 inline-flex items-center gap-2 rounded-full border border-rose-200 bg-white px-4 py-2.5 text-sm font-semibold text-rose-700 hover:bg-rose-50">
              <RefreshCw className="h-4 w-4" /> Try again
            </button>
          </div>
        ) : creators.length === 0 ? (
          <div className="rounded-3xl border border-rose-100 bg-white p-10 text-center shadow-sm">
            <Clapperboard className="mx-auto h-8 w-8 text-rose-400" />
            <p className="mt-4 text-[#51404b]">No rights-approved public Reels are currently available.</p>
            <p className="mt-2 text-sm text-[#8a7783]">Captured media remains private until its host association, rights evidence and delivery URL pass the public-media checks.</p>
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 sm:gap-5 lg:grid-cols-3">
            {creators.map((creator, index) => (
              <Link
                key={creator.id}
                to={`/creators/${creator.id}`}
                className="group relative isolate min-h-72 overflow-hidden rounded-[1.75rem] border border-rose-100 bg-gradient-to-br from-white via-[#fff8fa] to-[#fff8ee] p-5 shadow-[0_14px_42px_rgba(116,63,87,.08)] transition duration-300 hover:-translate-y-1 hover:border-rose-300 hover:shadow-[0_22px_52px_rgba(116,63,87,.14)]"
              >
                {creator.clips[0]?.poster && (
                  <img
                    src={creator.clips[0].poster}
                    alt=""
                    aria-hidden="true"
                    loading="lazy"
                    decoding="async"
                    className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-[.16] transition duration-500 group-hover:opacity-[.24]"
                  />
                )}
                <div className="pointer-events-none absolute -right-12 -top-16 h-48 w-48 rounded-full bg-rose-300/25 blur-3xl transition group-hover:bg-rose-300/40" />
                <div className="pointer-events-none absolute -bottom-20 -left-12 h-48 w-48 rounded-full bg-amber-200/35 blur-3xl" />
                <div className="relative flex h-full min-h-52 flex-col">
                  <div className="flex items-start justify-between">
                    <span className="rounded-full border border-rose-200 bg-white/90 px-3 py-1.5 text-[10px] font-bold uppercase tracking-[.2em] text-rose-700 shadow-sm">Creator {String(index + 1).padStart(2, "0")}</span>
                    <Clapperboard className="h-5 w-5 text-rose-500" />
                  </div>
                  <div className="mt-auto">
                    <h3 className="text-2xl font-semibold tracking-tight text-[#30232d]">{creator.displayName}</h3>
                    <p className="mt-2 text-sm text-[#806d79]">{creator.clips.length} approved {creator.clips.length === 1 ? "Reel" : "Reels"}</p>
                    <span className="mt-5 inline-flex items-center gap-2 rounded-full border border-rose-200 bg-gradient-to-r from-rose-200 to-amber-100 px-4 py-2.5 text-sm font-semibold text-[#432b38] shadow-sm">
                      Explore Reels <ArrowRight className="h-4 w-4 transition group-hover:translate-x-1" />
                    </span>
                  </div>
                </div>
              </Link>
            ))}
          </div>
        )}
      </section>
      <footer className="border-t border-rose-100 bg-white px-4 py-6 text-center text-xs leading-5 text-[#8a7783]">
        Creator identity is pseudonymous until a verified public profile and identity-consent record are connected. LIVE and ONLINE presence are not displayed without a verified presence signal.
      </footer>
    </main>
  );
}
