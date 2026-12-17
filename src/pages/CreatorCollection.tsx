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
    <main className="min-h-screen overflow-hidden bg-[#09080c] text-white">
      <Navbar />
      <section className="relative isolate overflow-hidden border-b border-rose-200/10 px-4 pb-12 pt-14 sm:px-6 sm:pb-16 sm:pt-20">
        <div className="pointer-events-none absolute -right-24 -top-24 h-96 w-96 rounded-full bg-rose-400/15 blur-[110px]" />
        <div className="pointer-events-none absolute -bottom-36 left-1/4 h-80 w-80 rounded-full bg-amber-200/10 blur-[100px]" />
        <div className="relative mx-auto max-w-7xl">
          <div className="inline-flex items-center gap-2 rounded-full border border-rose-200/25 bg-white/[0.045] px-4 py-2 text-[11px] font-semibold uppercase tracking-[.24em] text-rose-100 shadow-[inset_0_1px_0_rgba(255,255,255,.16)] backdrop-blur-xl">
            <Sparkles className="h-4 w-4" /> Creator Collection
          </div>
          <h1 className="mt-6 max-w-4xl text-5xl font-semibold leading-[.98] tracking-tight sm:text-6xl lg:text-7xl">
            A world of creators<span className="text-rose-200">.</span>
          </h1>
          <p className="mt-5 max-w-2xl text-base leading-7 text-white/65 sm:text-lg">
            Discover. Connect. Experience. Explore rights-approved creator Reels from the Elite NG community.
          </p>
          <div className="mt-7 flex flex-wrap items-center gap-3 text-xs text-white/55">
            <span className="rounded-full border border-white/10 bg-white/[0.04] px-3 py-2">Rose-gold glass</span>
            <span className="rounded-full border border-white/10 bg-white/[0.04] px-3 py-2">Vertical Reels</span>
            <span className="rounded-full border border-white/10 bg-white/[0.04] px-3 py-2">Rights-filtered media</span>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-4 py-10 sm:px-6 sm:py-14">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[.28em] text-rose-200/80">Explore Reels</p>
            <h2 className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">The creator collection</h2>
            <p className="mt-2 text-sm text-white/50">Public creator IDs are masked. Private BIGO identifiers are never sent to the browser.</p>
          </div>
          {!loading && !failed && <span className="rounded-full border border-rose-200/20 bg-rose-200/[0.06] px-3 py-1.5 text-xs text-rose-100">{creators.length} creators</span>}
        </div>

        {loading ? (
          <div className="flex min-h-64 items-center justify-center gap-3 text-sm text-white/55">
            <LoaderCircle className="h-5 w-5 animate-spin text-rose-200" /> Loading approved creator media…
          </div>
        ) : failed ? (
          <div className="rounded-3xl border border-rose-200/15 bg-white/[0.035] p-8 text-center">
            <p className="text-white/75">Creator media could not be loaded right now.</p>
            <button type="button" onClick={() => void loadCreators()} className="mt-4 inline-flex items-center gap-2 rounded-full border border-rose-200/30 px-4 py-2.5 text-sm text-rose-100 hover:bg-rose-200/10">
              <RefreshCw className="h-4 w-4" /> Try again
            </button>
          </div>
        ) : creators.length === 0 ? (
          <div className="rounded-3xl border border-white/10 bg-white/[0.035] p-10 text-center">
            <Clapperboard className="mx-auto h-8 w-8 text-rose-200/70" />
            <p className="mt-4 text-white/75">No rights-approved public Reels are currently available.</p>
            <p className="mt-2 text-sm text-white/45">Captured media remains private until its host association, rights evidence and delivery URL pass the public-media checks.</p>
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {creators.map((creator, index) => (
              <Link
                key={creator.id}
                to={`/creators/${creator.id}`}
                className="group relative isolate min-h-64 overflow-hidden rounded-[1.75rem] border border-white/10 bg-gradient-to-br from-[#291722] via-[#17131d] to-[#111116] p-5 shadow-xl shadow-black/20 transition duration-300 hover:-translate-y-1 hover:border-rose-200/40"
              >
                {creator.clips[0]?.poster && (
                  <img
                    src={creator.clips[0].poster}
                    alt=""
                    aria-hidden="true"
                    loading="lazy"
                    decoding="async"
                    className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-25 transition duration-500 group-hover:opacity-40"
                  />
                )}
                <div className="pointer-events-none absolute -right-12 -top-16 h-48 w-48 rounded-full bg-rose-300/15 blur-3xl transition group-hover:bg-rose-300/25" />
                <div className="pointer-events-none absolute -bottom-20 -left-12 h-48 w-48 rounded-full bg-amber-100/10 blur-3xl" />
                <div className="relative flex h-full min-h-52 flex-col">
                  <div className="flex items-start justify-between">
                    <span className="rounded-full border border-rose-100/25 bg-white/[0.07] px-3 py-1.5 text-[10px] font-semibold uppercase tracking-[.2em] text-rose-100">Creator {String(index + 1).padStart(2, "0")}</span>
                    <Clapperboard className="h-5 w-5 text-rose-100/80" />
                  </div>
                  <div className="mt-auto">
                    <h3 className="text-2xl font-semibold tracking-tight">{creator.displayName}</h3>
                    <p className="mt-2 text-sm text-white/55">{creator.clips.length} approved {creator.clips.length === 1 ? "Reel" : "Reels"}</p>
                    <span className="mt-5 inline-flex items-center gap-2 rounded-full border border-rose-100/30 bg-gradient-to-r from-rose-200/20 to-amber-100/10 px-4 py-2.5 text-sm font-semibold text-rose-50 shadow-[inset_0_1px_0_rgba(255,255,255,.18)]">
                      Explore Reels <ArrowRight className="h-4 w-4 transition group-hover:translate-x-1" />
                    </span>
                  </div>
                </div>
              </Link>
            ))}
          </div>
        )}
      </section>
      <footer className="border-t border-white/10 px-4 py-6 text-center text-xs leading-5 text-white/40">
        Creator identity is pseudonymous until a verified public profile and identity-consent record are connected. LIVE and ONLINE presence are not displayed without a verified presence signal.
      </footer>
    </main>
  );
}
