import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  ArrowLeft, Captions, Clapperboard, Expand, LoaderCircle, MessageCircle,
  Pause, Play, Volume2, VolumeX,
} from "lucide-react";
import { Navbar } from "@/components/Navbar";
import { getPublicBigoCreators, type PublicBigoClip, type PublicBigoCreator } from "@/lib/publicBigoReels";

function openCreatorChat(creator: PublicBigoCreator, intent: "message" | "follow") {
  const request = intent === "follow" ? "Help me follow this creator or find their verified public follow options."
    : "Help me contact this creator or find their verified public contact options.";
  window.dispatchEvent(new CustomEvent("elite:chatb2k:open", {
    detail: {
      message: `${request} Creator: ${creator.displayName}. Public creator ID: ${creator.id}. This is a concierge enquiry, not a direct host message.`,
    },
  }));
}

type ReelSlideProps = {
  clip: PublicBigoClip;
  creator: PublicBigoCreator;
  index: number;
  total: number;
  active: boolean;
  shouldLoad: boolean;
  soundEnabled: boolean;
  onVisibility: (clipId: string, ratio: number) => void;
  onToggleSound: (clipId: string) => void;
  onSoundRejected: () => void;
};

function ReelSlide({
  clip, creator, index, total, active, shouldLoad, soundEnabled,
  onVisibility, onToggleSound, onSoundRejected,
}: ReelSlideProps) {
  const sectionRef = useRef<HTMLElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [paused, setPaused] = useState(false);
  const [captionsEnabled, setCaptionsEnabled] = useState(false);
  const [playbackBlocked, setPlaybackBlocked] = useState(false);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    Array.from(video.textTracks).forEach((track) => {
      track.mode = captionsEnabled ? "showing" : "disabled";
    });
  }, [captionsEnabled, shouldLoad]);

  useEffect(() => {
    const node = sectionRef.current;
    if (!node || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver((entries) => {
      const entry = entries[0];
      onVisibility(clip.id, entry.isIntersecting ? entry.intersectionRatio : 0);
    }, { threshold: [0, 0.35, 0.55, 0.75, 1] });
    observer.observe(node);
    return () => {
      observer.disconnect();
      onVisibility(clip.id, 0);
    };
  }, [clip.id, onVisibility]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    if (shouldLoad) video.load();
    else video.pause();
  }, [shouldLoad, clip.src]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    if (!active || paused || !shouldLoad) {
      video.pause();
      return;
    }
    video.muted = !soundEnabled;
    video.volume = soundEnabled ? 0.33 : 0;
    video.play().then(() => setPlaybackBlocked(false)).catch(() => {
      // Mobile Safari may reject audible playback. Retry muted; never promise sound autoplay.
      video.muted = true;
      video.volume = 0;
      if (soundEnabled) onSoundRejected();
      video.play().then(() => setPlaybackBlocked(false)).catch(() => setPlaybackBlocked(true));
    });
  }, [active, paused, shouldLoad, soundEnabled, onSoundRejected]);

  const toggleFullscreen = async () => {
    const video = videoRef.current as (HTMLVideoElement & { webkitEnterFullscreen?: () => void }) | null;
    if (!video) return;
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else if (video.requestFullscreen) await video.requestFullscreen();
      else video.webkitEnterFullscreen?.();
    } catch {
      setPlaybackBlocked(true);
    }
  };

  return (
    <section ref={sectionRef} className="relative flex min-h-[calc(100svh-3.5rem)] snap-start items-center justify-center overflow-hidden bg-[#fff9fb] px-3 py-4 sm:px-6">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_20%_20%,rgba(225,116,153,.18),transparent_45%),radial-gradient(ellipse_at_80%_90%,rgba(226,190,137,.18),transparent_40%)]" />
      <div className="relative h-[min(82svh,850px)] w-full max-w-[480px] overflow-hidden rounded-[2rem] border border-rose-100/20 bg-[#141017] shadow-[0_24px_100px_rgba(0,0,0,.55)]">
        {shouldLoad ? (
          <video
            ref={videoRef}
            data-clip-id={clip.id}
            src={clip.src}
            poster={clip.poster}
            aria-label={`Reel ${index + 1} from ${creator.displayName}`}
            className="absolute inset-0 h-full w-full bg-black object-contain"
            loop
            playsInline
            muted={!soundEnabled}
            preload={active ? "auto" : "metadata"}
            onError={() => setPlaybackBlocked(true)}
          >
            {clip.captionsUrl && (
              <track kind="captions" src={clip.captionsUrl} srcLang="en" label="English" default={captionsEnabled} />
            )}
          </video>
        ) : (
          <div className="absolute inset-0 bg-gradient-to-br from-[#3b1b2a] via-[#19131d] to-[#08070b]" />
        )}
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-black/45 via-transparent to-black/75" />
        <div className="absolute left-4 right-4 top-4 flex items-center justify-between gap-3">
          <Link to="/creators" className="pointer-events-auto inline-flex h-10 items-center gap-2 rounded-full border border-rose-100 bg-white/90 px-3 text-xs font-semibold text-[#4a3441] shadow-sm backdrop-blur-xl">
            <ArrowLeft className="h-4 w-4" /> Collection
          </Link>
          <span className="rounded-full border border-rose-100 bg-white/90 px-3 py-2 text-[10px] font-bold uppercase tracking-[.18em] text-rose-700 shadow-sm backdrop-blur-xl">
            Reel {index + 1} / {total}
          </span>
        </div>

        <div className="absolute bottom-5 left-4 right-4 flex items-end justify-between gap-3">
          <div className="min-w-0 max-w-[72%]">
            <p className="text-[10px] font-semibold uppercase tracking-[.24em] text-rose-100/80">Creator Collection</p>
            <h1 className="mt-2 truncate text-2xl font-semibold tracking-tight text-white">{creator.displayName}</h1>
            <p className="mt-1 text-[11px] text-white/55">Public creator ID · {creator.id.slice(0, 8).toUpperCase()}</p>
            <div className="mt-4 flex flex-wrap gap-2">
              <button type="button" onClick={() => openCreatorChat(creator, "follow")} className="rounded-full border border-rose-200 bg-gradient-to-r from-rose-200 to-amber-100 px-4 py-2.5 text-xs font-semibold text-[#432b38] shadow-sm">
                Follow options
              </button>
              <button type="button" onClick={() => openCreatorChat(creator, "message")} className="inline-flex items-center gap-2 rounded-full border border-white/40 bg-black/55 px-4 py-2.5 text-xs font-semibold text-white backdrop-blur-xl">
                <MessageCircle className="h-3.5 w-3.5" /> Message
              </button>
            </div>
          </div>

          <div className="flex shrink-0 flex-col items-center gap-3">
            <button type="button" onClick={() => setPaused((value) => !value)} aria-label={paused ? "Play Reel" : "Pause Reel"} className="grid h-11 w-11 place-items-center rounded-full border border-rose-100/70 bg-gradient-to-br from-rose-200/90 to-amber-100/90 text-[#432b38] shadow-[0_8px_22px_rgba(0,0,0,.18)] backdrop-blur-xl">
              {paused ? <Play className="h-5 w-5" /> : <Pause className="h-5 w-5" />}
            </button>
            <button type="button" onClick={() => onToggleSound(clip.id)} aria-label={soundEnabled ? "Mute Reel audio" : "Enable Reel audio"} className="grid h-11 w-11 place-items-center rounded-full border border-rose-100/70 bg-gradient-to-br from-rose-200/90 to-amber-100/90 text-[#432b38] shadow-[0_8px_22px_rgba(0,0,0,.18)] backdrop-blur-xl">
              {soundEnabled ? <Volume2 className="h-5 w-5" /> : <VolumeX className="h-5 w-5" />}
            </button>
            {clip.captionsUrl && (
              <button type="button" onClick={() => setCaptionsEnabled((value) => !value)} aria-label={captionsEnabled ? "Turn captions off" : "Turn captions on"} aria-pressed={captionsEnabled} className="grid h-11 w-11 place-items-center rounded-full border border-rose-100/70 bg-gradient-to-br from-rose-200/90 to-amber-100/90 text-[#432b38] shadow-[0_8px_22px_rgba(0,0,0,.18)] backdrop-blur-xl">
                <Captions className="h-5 w-5" />
              </button>
            )}
            <button type="button" onClick={() => void toggleFullscreen()} aria-label="View Reel fullscreen" className="grid h-11 w-11 place-items-center rounded-full border border-rose-100/70 bg-gradient-to-br from-rose-200/90 to-amber-100/90 text-[#432b38] shadow-[0_8px_22px_rgba(0,0,0,.18)] backdrop-blur-xl">
              <Expand className="h-5 w-5" />
            </button>
          </div>
        </div>

        {playbackBlocked && (
          <div className="absolute left-4 right-4 top-1/2 -translate-y-1/2 rounded-2xl border border-white/20 bg-black/65 p-4 text-center text-xs text-white/80 backdrop-blur-xl">
            Playback needs a tap. Use Play to start this Reel.
            <button type="button" onClick={() => { setPaused(false); setPlaybackBlocked(false); }} className="mt-3 inline-flex items-center gap-2 rounded-full bg-rose-100 px-4 py-2 font-semibold text-[#24131b]">
              <Play className="h-3.5 w-3.5" /> Play Reel
            </button>
          </div>
        )}
        <div className="pointer-events-none absolute inset-x-4 bottom-1 text-center text-[9px] leading-4 text-white/35">
          ChatB2K concierge entry only · direct creator DMs and end-to-end encryption are not connected.
        </div>
      </div>
    </section>
  );
}

export default function CreatorProfile() {
  const { id } = useParams();
  const [creator, setCreator] = useState<PublicBigoCreator | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [activeClipId, setActiveClipId] = useState<string | null>(null);
  const [lastActiveClipId, setLastActiveClipId] = useState<string | null>(null);
  const [soundEnabled, setSoundEnabled] = useState(false);
  const visibilityRatios = useRef(new Map<string, number>());

  useEffect(() => {
    let active = true;
    setLoading(true);
    setFailed(false);
    getPublicBigoCreators(id)
      .then((items) => {
        if (!active) return;
        const next = items[0] ?? null;
        setCreator(next);
        setActiveClipId(next?.clips[0]?.id ?? null);
        setLastActiveClipId(next?.clips[0]?.id ?? null);
      })
      .catch((error) => {
        console.error("Unable to load public creator Reels:", error);
        if (active) { setCreator(null); setFailed(true); }
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [id]);

  const disableSound = useCallback(() => setSoundEnabled(false), []);

  const toggleSound = useCallback((clipId: string) => {
    const video = Array.from(document.querySelectorAll<HTMLVideoElement>("video[data-clip-id]"))
      .find((candidate) => candidate.dataset.clipId === clipId);
    if (soundEnabled) {
      if (video) { video.muted = true; video.volume = 0; }
      setSoundEnabled(false);
      return;
    }
    if (!video) return;
    // Unmute and request playback synchronously inside the user's tap gesture.
    video.muted = false;
    video.volume = 0.33;
    void video.play().then(() => setSoundEnabled(true)).catch(() => {
      video.muted = true;
      video.volume = 0;
      setSoundEnabled(false);
    });
  }, [soundEnabled]);

  // A real user scroll/touch gesture is the first opportunity to request audible playback.
  // Browsers may still reject it; the player then falls back to muted autoplay with a clear control.
  useEffect(() => {
    let activated = false;
    const activateAudio = () => {
      if (activated) return;
      const visible = [...visibilityRatios.current.values()].some((ratio) => ratio >= 0.35);
      if (!visible) return;
      const bestEntry = [...visibilityRatios.current.entries()]
        .filter(([, ratio]) => ratio >= 0.35)
        .sort((a, b) => b[1] - a[1])[0];
      const visibleVideo = bestEntry
        ? document.querySelector<HTMLVideoElement>(`video[data-clip-id="${bestEntry[0]}"]`)
        : null;
      if (!visibleVideo) return;
      activated = true;
      visibleVideo.muted = false;
      visibleVideo.volume = 0.33;
      void visibleVideo.play().catch(() => {
        visibleVideo.muted = true;
        visibleVideo.volume = 0;
        setSoundEnabled(false);
      });
      setSoundEnabled(true);
      window.removeEventListener("touchstart", activateAudio);
      window.removeEventListener("wheel", activateAudio);
      window.removeEventListener("pointerdown", activateAudio);
      window.removeEventListener("keydown", activateAudio);
    };
    window.addEventListener("touchstart", activateAudio, { passive: true });
    window.addEventListener("wheel", activateAudio, { passive: true });
    window.addEventListener("pointerdown", activateAudio, { passive: true });
    window.addEventListener("keydown", activateAudio);
    return () => {
      window.removeEventListener("touchstart", activateAudio);
      window.removeEventListener("wheel", activateAudio);
      window.removeEventListener("pointerdown", activateAudio);
      window.removeEventListener("keydown", activateAudio);
    };
  }, []);

  const updateVisibility = useCallback((clipId: string, ratio: number) => {
    visibilityRatios.current.set(clipId, ratio);
    let bestId: string | null = null;
    let bestRatio = 0;
    visibilityRatios.current.forEach((value, key) => {
      if (value > bestRatio) { bestRatio = value; bestId = key; }
    });
    if (bestRatio >= 0.55 && bestId) {
      setActiveClipId(bestId);
      setLastActiveClipId(bestId);
    } else {
      setActiveClipId(null);
    }
  }, []);

  const activeIndex = useMemo(() => {
    if (!creator) return 0;
    const index = creator.clips.findIndex((clip) => clip.id === lastActiveClipId);
    return index < 0 ? 0 : index;
  }, [creator, lastActiveClipId]);

  if (loading) {
    return <main className="min-h-screen bg-[#fffdfd] text-[#2b2028]"><Navbar variant="luxe" /><div className="flex min-h-[70vh] items-center justify-center gap-3 text-sm text-[#8a7783]"><LoaderCircle className="h-5 w-5 animate-spin text-rose-200" /> Loading creator Reels…</div></main>;
  }

  if (failed || !creator) {
    return (
      <main className="min-h-screen bg-[#fffdfd] text-[#2b2028]"><Navbar variant="luxe" />
        <div className="mx-auto max-w-xl px-5 py-24 text-center">
          <Clapperboard className="mx-auto h-9 w-9 text-rose-500" />
          <h1 className="mt-5 text-2xl font-semibold text-[#30232d]">Creator profile unavailable</h1>
          <p className="mt-2 text-sm leading-6 text-[#806d79]">This public creator ID may be invalid or may no longer have rights-approved Reels.</p>
          <Link to="/creators" className="mt-6 inline-flex items-center gap-2 rounded-full border border-rose-200 bg-white px-5 py-3 text-sm font-semibold text-rose-700 shadow-sm"><ArrowLeft className="h-4 w-4" /> Creator Collection</Link>
        </div>
      </main>
    );
  }

  return (
    <main className="h-[100svh] overflow-y-auto snap-y snap-mandatory bg-[#fffdfd] text-[#2b2028]">
      <Navbar variant="luxe" />
      <div className="mx-auto max-w-7xl">
        {creator.clips.map((clip, index) => (
          <ReelSlide
            key={clip.id}
            clip={clip}
            creator={creator}
            index={index}
            total={creator.clips.length}
            active={activeClipId === clip.id}
            shouldLoad={index === activeIndex || index === activeIndex + 1}
            soundEnabled={soundEnabled}
            onVisibility={updateVisibility}
            onToggleSound={toggleSound}
            onSoundRejected={disableSound}
          />
        ))}
      </div>
    </main>
  );
}
