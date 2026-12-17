import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  Aperture, Camera, Check, CircleStop, Download, FlipHorizontal,
  MonitorPlay, ShieldCheck, SlidersHorizontal, Sparkles, Video,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { Badge } from "@/components/ui/badge";

type Look = {
  id: string;
  label: string;
  description: string;
  filter: string;
  glow: number;
};

const LOOKS: Look[] = [
  { id: "natural", label: "Everyday Natural", description: "Balanced colour and soft contrast.", filter: "none", glow: 0 },
  { id: "studio", label: "Premium Studio", description: "Bright, clean creator lighting.", filter: "brightness(1.08) contrast(1.04) saturate(1.08)", glow: 18 },
  { id: "warm", label: "Warm Glow", description: "A warmer editorial finish.", filter: "brightness(1.04) sepia(.08) saturate(1.12)", glow: 28 },
  { id: "cinema", label: "Cinematic", description: "Deeper contrast and restrained colour.", filter: "contrast(1.12) saturate(.84)", glow: 8 },
  { id: "mono", label: "Monochrome", description: "Classic black and white.", filter: "grayscale(1) contrast(1.08)", glow: 0 },
];

export default function CreatorCameraStudio() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [active, setActive] = useState(false);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState("");
  const [facingMode, setFacingMode] = useState<"user" | "environment">("user");
  const [lookId, setLookId] = useState("natural");
  const [tone, setTone] = useState([28]);
  const [light, setLight] = useState([50]);
  const [selectedDevice, setSelectedDevice] = useState("");
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const look = LOOKS.find((item) => item.id === lookId) ?? LOOKS[0];

  const stopCamera = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setActive(false);
  }, []);

  const startCamera = useCallback(async (deviceId?: string) => {
    if (!navigator.mediaDevices?.getUserMedia) {
      setError("Camera access is unavailable in this browser. Use a secure HTTPS page and a supported browser.");
      return;
    }
    setStarting(true);
    setError("");
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: deviceId
          ? { deviceId: { exact: deviceId }, width: { ideal: 1920 }, height: { ideal: 1080 } }
          : { facingMode: { ideal: facingMode }, width: { ideal: 1920 }, height: { ideal: 1080 } },
      });
      streamRef.current = stream;
      setActive(true);
      const available = await navigator.mediaDevices.enumerateDevices();
      setDevices(available.filter((device) => device.kind === "videoinput"));
      const currentTrack = stream.getVideoTracks()[0];
      const actualDevice = currentTrack?.getSettings().deviceId;
      if (actualDevice) setSelectedDevice(actualDevice);
    } catch (cause) {
      const name = cause instanceof DOMException ? cause.name : "";
      setError(name === "NotAllowedError"
        ? "Camera permission was denied. Allow camera access in your browser settings, then try again."
        : name === "NotFoundError"
          ? "No available camera was found on this device."
          : "The camera could not be started. Check device access and try again.");
      setActive(false);
    } finally {
      setStarting(false);
    }
  }, [facingMode]);

  useEffect(() => {
    if (videoRef.current && streamRef.current) {
      videoRef.current.srcObject = streamRef.current;
      void videoRef.current.play().catch(() => undefined);
    }
  }, [active]);

  useEffect(() => () => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
  }, []);

  const switchCamera = async () => {
    const next = facingMode === "user" ? "environment" : "user";
    setFacingMode(next);
    if (!active) return;
    stopCamera();
    window.setTimeout(() => {
      void navigator.mediaDevices?.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: next }, width: { ideal: 1920 }, height: { ideal: 1080 } },
      }).then(async (stream) => {
        streamRef.current = stream;
        setActive(true);
        const available = await navigator.mediaDevices.enumerateDevices();
        setDevices(available.filter((device) => device.kind === "videoinput"));
      }).catch(() => setError("Could not switch cameras. Your current camera is stopped; start it again to retry."));
    }, 0);
  };

  const captureFrame = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) return;
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const context = canvas.getContext("2d");
    if (!context) return;
    context.filter = look.filter === "none" ? "none" : look.filter;
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    const link = document.createElement("a");
    link.download = `creator-studio-${new Date().toISOString().replace(/[:.]/g, "-")}.jpg`;
    link.href = canvas.toDataURL("image/jpeg", 0.92);
    link.click();
  };

  const previewFilter = `${look.filter === "none" ? "" : look.filter} brightness(${0.9 + light[0] / 500}) saturate(${0.85 + tone[0] / 100})`.trim();

  return (
    <main className="min-h-screen bg-[#09070b] text-white">
      <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
        <header className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <div>
            <Link to="/dashboard/model" className="text-xs text-white/45 transition hover:text-rose-100">← Back to dashboard</Link>
            <div className="mt-3 flex items-center gap-2">
              <span className="grid h-10 w-10 place-items-center rounded-2xl border border-rose-200/20 bg-rose-300/10 text-rose-100"><Aperture className="h-5 w-5" /></span>
              <div><p className="text-[10px] uppercase tracking-[.24em] text-rose-200/65">Elite Creator Tools</p><h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Camera Studio</h1></div>
            </div>
          </div>
          <Badge className="border border-emerald-200/20 bg-emerald-300/10 text-emerald-100 hover:bg-emerald-300/10"><ShieldCheck className="mr-1 h-3.5 w-3.5" /> Camera off until you start</Badge>
        </header>

        <div className="grid gap-5 xl:grid-cols-[minmax(0,1.45fr)_minmax(320px,.75fr)]">
          <section className="overflow-hidden rounded-[2rem] border border-rose-100/15 bg-[radial-gradient(circle_at_15%_0%,rgba(244,63,94,.18),transparent_40%),linear-gradient(145deg,#1a1118,#0c0b10_62%,#08090d)] p-3 shadow-2xl shadow-black/40 sm:p-5">
            <div className="mb-3 flex items-center justify-between gap-3 px-1">
              <div><p className="text-sm font-semibold">Live preview</p><p className="text-xs text-white/40">Your camera stream stays in this browser tab.</p></div>
              <Badge variant="secondary" className="border border-white/10 bg-black/30 text-white/60">{active ? "LIVE PREVIEW" : "STANDBY"}</Badge>
            </div>
            <div className="relative aspect-[4/5] max-h-[760px] overflow-hidden rounded-[1.5rem] border border-white/10 bg-[radial-gradient(circle_at_50%_38%,rgba(244,63,94,.12),transparent_42%),#050507] sm:aspect-video">
              <video ref={videoRef} autoPlay muted playsInline className="h-full w-full object-cover" style={{ filter: previewFilter, transform: facingMode === "user" ? "scaleX(-1)" : undefined }} />
              {look.glow > 0 && active && <div className="pointer-events-none absolute inset-0" style={{ background: `radial-gradient(ellipse at 50% 35%,rgba(255,220,210,${look.glow / 500}),transparent 62%)` }} />}
              {!active && <div className="absolute inset-0 flex flex-col items-center justify-center px-6 text-center">
                <div className="mb-4 grid h-16 w-16 place-items-center rounded-3xl border border-rose-100/20 bg-rose-200/10 text-rose-100"><Camera className="h-7 w-7" /></div>
                <p className="text-lg font-semibold">Your creator frame, your control.</p>
                <p className="mt-2 max-w-sm text-sm leading-6 text-white/45">Start the camera when you are ready. No camera or microphone is activated automatically.</p>
                <Button onClick={() => void startCamera()} disabled={starting} className="mt-6 min-h-12 rounded-full bg-gradient-to-r from-rose-300 to-amber-200 px-7 font-semibold text-[#190d13] hover:brightness-105">{starting ? "Requesting permission…" : "Enable camera preview"} <Video className="ml-2 h-4 w-4" /></Button>
              </div>}
              {active && <div className="absolute bottom-3 left-3 right-3 flex flex-wrap items-center justify-between gap-2">
                <span className="rounded-full border border-white/15 bg-black/55 px-3 py-1.5 text-[11px] text-white/80 backdrop-blur-xl">● Camera active · microphone off</span>
                <Button size="sm" variant="secondary" onClick={captureFrame} className="rounded-full border border-white/15 bg-black/55 text-white hover:bg-black/75"><Download className="mr-1.5 h-3.5 w-3.5" /> Capture frame</Button>
              </div>}
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button onClick={() => active ? stopCamera() : void startCamera()} disabled={starting} variant="outline" className="min-h-11 flex-1 rounded-full border-rose-100/20 bg-white/[0.04] text-white hover:bg-white/10">{active ? <><CircleStop className="mr-2 h-4 w-4" /> Stop camera</> : <><Camera className="mr-2 h-4 w-4" /> Start camera</>}</Button>
              <Button onClick={() => void switchCamera()} disabled={starting} variant="outline" className="min-h-11 rounded-full border-white/10 bg-white/[0.04] text-white hover:bg-white/10"><FlipHorizontal className="mr-2 h-4 w-4" /> Flip</Button>
              {devices.length > 1 && <select aria-label="Choose camera" value={selectedDevice} onChange={(event) => { setSelectedDevice(event.target.value); void startCamera(event.target.value); }} className="min-h-11 max-w-full rounded-full border border-white/10 bg-[#17121a] px-4 text-sm text-white">{devices.map((device, index) => <option key={device.deviceId} value={device.deviceId}>{device.label || `Camera ${index + 1}`}</option>)}</select>}
            </div>
            {error && <p role="alert" className="mt-3 rounded-xl border border-red-300/20 bg-red-950/25 p-3 text-sm text-red-100/85">{error}</p>}
          </section>

          <aside className="space-y-5">
            <section className="rounded-[1.75rem] border border-white/10 bg-white/[0.035] p-5 backdrop-blur-xl">
              <div className="mb-4 flex items-center gap-2"><Sparkles className="h-4 w-4 text-rose-200" /><h2 className="font-semibold">Creator looks</h2></div>
              <div className="grid grid-cols-2 gap-2">
                {LOOKS.map((item) => <button key={item.id} type="button" onClick={() => setLookId(item.id)} className={`min-h-[76px] rounded-2xl border p-3 text-left transition ${lookId === item.id ? "border-rose-200/55 bg-rose-300/10 shadow-[0_0_24px_rgba(244,63,94,.08)]" : "border-white/10 bg-black/20 hover:border-white/20"}`}>
                  <span className="flex items-center justify-between gap-2 text-xs font-semibold">{item.label}{lookId === item.id && <Check className="h-3.5 w-3.5 text-rose-200" />}</span>
                  <span className="mt-1 block text-[10px] leading-4 text-white/40">{item.description}</span>
                </button>)}
              </div>
            </section>

            <section className="rounded-[1.75rem] border border-white/10 bg-white/[0.035] p-5 backdrop-blur-xl">
              <div className="mb-5 flex items-center gap-2"><SlidersHorizontal className="h-4 w-4 text-rose-200" /><h2 className="font-semibold">Fine tune</h2></div>
              <div className="space-y-6">
                <div><div className="mb-3 flex justify-between text-sm"><label htmlFor="tone-slider" className="text-white/75">Tone & colour</label><span className="text-xs tabular-nums text-white/40">{tone[0]}%</span></div><Slider id="tone-slider" value={tone} onValueChange={setTone} min={0} max={100} step={1} /></div>
                <div><div className="mb-3 flex justify-between text-sm"><label htmlFor="light-slider" className="text-white/75">Exposure & light</label><span className="text-xs tabular-nums text-white/40">{light[0]}%</span></div><Slider id="light-slider" value={light} onValueChange={setLight} min={0} max={100} step={1} /></div>
              </div>
              <p className="mt-5 rounded-xl border border-amber-100/10 bg-amber-200/[0.04] p-3 text-[11px] leading-5 text-white/45">These are browser-level preview adjustments. Face tracking, skin retouching, background segmentation and GPU AR effects require a separate effects engine and are not represented as active here.</p>
            </section>

            <section className="rounded-[1.75rem] border border-white/10 bg-white/[0.035] p-5 backdrop-blur-xl">
              <div className="mb-3 flex items-center gap-2"><MonitorPlay className="h-4 w-4 text-rose-200" /><h2 className="font-semibold">Studio readiness</h2></div>
              <ul className="space-y-2 text-xs text-white/55">
                <li className="flex items-center justify-between"><span>Camera preview</span><Badge variant={active ? "default" : "secondary"}>{active ? "Active" : "Off"}</Badge></li>
                <li className="flex items-center justify-between"><span>Microphone capture</span><Badge variant="secondary">Off</Badge></li>
                <li className="flex items-center justify-between"><span>Cloud upload / publishing</span><Badge variant="secondary">Not enabled</Badge></li>
                <li className="flex items-center justify-between"><span>Saved cross-device presets</span><Badge variant="secondary">Not connected</Badge></li>
              </ul>
            </section>
          </aside>
        </div>
        <p className="mt-6 text-center text-[10px] leading-5 text-white/30">Camera Studio · Browser-local preview · Camera permission is requested only after you tap Enable camera preview. Stop the camera before leaving a shared device.</p>
      </div>
    </main>
  );
}
