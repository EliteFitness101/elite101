import { useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams, Link } from "react-router-dom";
import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "sonner";
import { Eye, EyeOff, Sparkles } from "lucide-react";
import { getSafeEliteCheckoutReturnTo } from "@/lib/elite-checkout-return";

const signUpSchema = z.object({
  email: z.string().trim().email().max(255),
  password: z.string().min(8).max(72),
  displayName: z.string().trim().min(1).max(80),
  role: z.enum(["model", "brand"]),
});
const signInSchema = z.object({
  email: z.string().trim().email().max(255),
  password: z.string().min(1).max(72),
});

const Auth = () => {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const initialRole = (params.get("role") === "brand" ? "brand" : "model") as "model" | "brand";
  const allowedIntents = ["start-earning", "earn-from-home", "work-from-home", "student-support", "soft-loan-enquiry", "become-model", "book-talent", "elite-media-free-trial", "elite-highlight-launch-pack", "elite-creator-starter", "elite-creator-pro", "elite-agency-workspace", "elite-agency-production-retainer"] as const;
  const hasExplicitIntent = params.has("intent");
  const requestedIntent = params.get("intent") ?? "become-model";
  const interestIntent = (allowedIntents as readonly string[]).includes(requestedIntent) ? requestedIntent : "become-model";
  const checkoutReturnTo = getSafeEliteCheckoutReturnTo(params.get("returnTo"));
  const intentLabels: Record<string, string> = {
    "start-earning": "Start earning as a creator",
    "earn-from-home": "Explore earning from home",
    "work-from-home": "Explore creator work from home",
    "student-support": "Student support enquiry",
    "soft-loan-enquiry": "Soft-loan enquiry",
    "become-model": "Become a model or creator",
    "book-talent": "Book talent for a brand",
    "elite-media-free-trial": "Request the free 7-day Elite Media pilot",
    "elite-highlight-launch-pack": "Elite Media Highlight Launch Pack",
    "elite-creator-starter": "Elite Media Starter plan",
    "elite-creator-pro": "Elite Media Pro plan",
    "elite-agency-workspace": "Elite Media Agency Workspace",
    "elite-agency-production-retainer": "Elite Media Agency Production",
  };
  const { user, roles, refreshRoles } = useAuth();

  const [tab, setTab] = useState<"signup" | "signin">("signup");
  const [role, setRole] = useState<"model" | "brand">(initialRole);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [resetMode, setResetMode] = useState(params.get("mode") === "reset");
  const [resetRequested, setResetRequested] = useState(false);
  const [verificationEmail, setVerificationEmail] = useState<string | null>(null);

  const handledEliteIntent = useRef<string | null>(null);

  useEffect(() => {
    if (resetMode || !user || roles.length === 0) return;
    let cancelled = false;
    let destination = checkoutReturnTo ?? (interestIntent.startsWith("elite-") ? "/dashboard/elite-media" : (roles.includes("brand") ? "/dashboard/brand" : "/dashboard/model"));

    const continueSignedInUser = async () => {
      // An already-approved, currently entitled Elite Media request takes priority
      // over generic signup/callback intents such as "become-model".
      const { data: existingMediaRequests } = await supabase.from("elite_media_requests")
        .select("id,intent,status,subscription_status,trial_starts_at,trial_ends_at")
        .eq("user_id", user.id)
        .in("status", ["approved", "in_progress"])
        .order("created_at", { ascending: false })
        .limit(10);
      if (cancelled) return;
      const now = Date.now();
      const hasActiveEliteAccess = ((existingMediaRequests ?? []) as Array<{ intent: string; status: string; subscription_status: string | null; trial_starts_at: string | null; trial_ends_at: string | null }>).some((request) =>
        (request.subscription_status === "trial" && request.trial_starts_at && request.trial_ends_at &&
          new Date(request.trial_starts_at).getTime() <= now && new Date(request.trial_ends_at).getTime() > now) ||
        ["active", "paid", "subscribed"].includes(String(request.subscription_status || "").toLowerCase())
      );
      const hasMatchingIntent = ((existingMediaRequests ?? []) as Array<{ intent: string }>).some((request) => request.intent === interestIntent);
      if (hasActiveEliteAccess && !checkoutReturnTo) destination = "/dashboard/elite-media";
      const shouldRecordIntent = interestIntent.startsWith("elite-") &&
        !hasMatchingIntent &&
        (interestIntent !== "elite-media-free-trial" || !hasActiveEliteAccess);
      if (shouldRecordIntent && handledEliteIntent.current !== user.id + ":" + interestIntent) {
        handledEliteIntent.current = user.id + ":" + interestIntent;
        const { error } = await supabase.functions.invoke("elite-media-request", {
          body: { intent: interestIntent },
        });
        if (cancelled) return;
        if (error) {
          handledEliteIntent.current = null;
          toast.error("Your account is signed in, but the Elite Media request could not be submitted. Return to the offer and retry.");
        } else {
          toast.success(interestIntent === "elite-media-free-trial"
            ? "Your 7-day pilot request is recorded. Complete your brief and required consents; access begins after approval and activation."
            : "Your Elite Media offer request is recorded. Paid features activate after verified checkout.");
        }
      }
      if (!cancelled) navigate(destination, { replace: true });
    };

    void continueSignedInUser();
    return () => { cancelled = true; };
  }, [user, roles, navigate, resetMode, interestIntent, hasExplicitIntent, checkoutReturnTo]);

  const onSignUp = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = signUpSchema.safeParse({ email, password, displayName, role });
    if (!parsed.success) {
      toast.error(parsed.error.issues[0].message);
      return;
    }
    setLoading(true);
    try {
      const emailRedirect = new URL("/auth", window.location.origin);
      emailRedirect.searchParams.set("role", parsed.data.role);
      emailRedirect.searchParams.set("intent", interestIntent);
      if (checkoutReturnTo) emailRedirect.searchParams.set("returnTo", checkoutReturnTo);
      const { data, error } = await supabase.auth.signUp({
        email: parsed.data.email,
        password: parsed.data.password,
        options: {
          emailRedirectTo: emailRedirect.toString(),
          data: { display_name: parsed.data.displayName, app_role: parsed.data.role, interest_intent: interestIntent },
        },
      });
      if (error) {
        toast.error(error.message);
        return;
      }
      if (data.user && !data.session) {
        setVerificationEmail(parsed.data.email);
        toast.success("Account created. Check your email for a verification link before signing in.");
        setTab("signin");
      } else if (data.user && data.session) {
        if (interestIntent.startsWith("elite-")) {
          // Persist the selected offer before leaving Auth. The auth-state callback
          // and role lookup are asynchronous; navigating first can unmount this
          // screen before the signed-in-user effect records the request.
          const intentKey = data.user.id + ":" + interestIntent;
          handledEliteIntent.current = intentKey;
          const { error: requestError } = await supabase.functions.invoke("elite-media-request", {
            body: { intent: interestIntent },
          });
          if (requestError) {
            handledEliteIntent.current = null;
            toast.error("Your account was created, but the Elite request was not recorded. Stay signed in and retry.");
            return;
          }
          toast.success(interestIntent === "elite-media-free-trial"
            ? "Your 7-day pilot request is recorded. Complete your brief and required consents; access begins after approval and activation."
            : "Your Elite Media offer request is recorded. Paid features activate after verified checkout.");
        } else {
          toast.success("Welcome to Elite NG!");
        }
        await refreshRoles();
        navigate(checkoutReturnTo ?? (interestIntent.startsWith("elite-") ? "/dashboard/elite-media" : (parsed.data.role === "brand" ? "/onboarding/brand" : "/onboarding/model")), { replace: true });
      } else {
        toast.error("The account service returned no account confirmation. Please retry.");
      }
    } catch (error) {
      console.error("[auth] signup request failed", error);
      toast.error("Could not reach the account service. Check your connection and retry.");
    } finally {
      setLoading(false);
    }
  };

  const onForgotPassword = async () => {
    const parsed = z.string().trim().email().safeParse(email);
    if (!parsed.success) {
      toast.error("Enter your email address first.");
      return;
    }
    setLoading(true);
    const { error } = await supabase.auth.resetPasswordForEmail(parsed.data, {
      redirectTo: `${window.location.origin}/auth?mode=reset`,
    });
    if (error) toast.error(error.message);
    else {
      setResetRequested(true);
      toast.success("If an account exists for that email, a password reset link has been sent.");
    }
    setLoading(false);
  };

  const onUpdatePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password.length < 8 || password.length > 72) {
      toast.error("Password must be between 8 and 72 characters.");
      return;
    }
    setLoading(true);
    const { error } = await supabase.auth.updateUser({ password });
    if (error) toast.error(error.message);
    else {
      toast.success("Password updated. You can now continue securely.");
      setResetMode(false);
      setTab("signin");
      setPassword("");
      navigate("/auth", { replace: true });
    }
    setLoading(false);
  };

  const onSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = signInSchema.safeParse({ email, password });
    if (!parsed.success) {
      toast.error(parsed.error.issues[0].message);
      return;
    }
    setLoading(true);
    try {
      const { error } = await supabase.auth.signInWithPassword({
        email: parsed.data.email,
        password: parsed.data.password,
      });
      if (error) {
        toast.error(error.message === "Invalid login credentials"
          ? "Email or password is incorrect. If you just registered, verify your email first or use Forgot password."
          : error.message);
      }
    } catch (error) {
      console.error("[auth] signin request failed", error);
      toast.error("Could not reach the account service. Check your connection and retry.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="relative min-h-screen overflow-hidden bg-[#08080b] px-4 py-24 text-[#f7f3e8] sm:px-6 lg:px-10">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0">
        <div className="absolute -left-40 top-10 h-96 w-96 rounded-full bg-[#c9a64b]/10 blur-[110px]" />
        <div className="absolute -right-32 bottom-0 h-[30rem] w-[30rem] rounded-full bg-[#8b6d2d]/10 blur-[130px]" />
        <div className="absolute inset-0 opacity-[0.12]" style={{ backgroundImage: "linear-gradient(rgba(212,175,55,.12) 1px, transparent 1px), linear-gradient(90deg, rgba(212,175,55,.12) 1px, transparent 1px)", backgroundSize: "64px 64px", maskImage: "linear-gradient(to bottom, black, transparent 85%)" }} />
      </div>

      <header className="absolute inset-x-0 top-0 z-10 mx-auto flex max-w-7xl items-center justify-between px-5 py-6 sm:px-8">
        <Link to="/" className="group flex items-center gap-3" aria-label="Elite NG home">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#d4af37]/40 bg-[#d4af37]/10 text-[#e2c36b] shadow-[0_0_30px_rgba(212,175,55,.12)]">
            <Sparkles className="h-5 w-5" />
          </span>
          <span className="leading-none">
            <span className="block font-display text-2xl tracking-[.12em]">ELITE <span className="text-[#d4af37]">NG</span></span>
            <span className="mt-1 block text-[9px] uppercase tracking-[.28em] text-white/40">Talent • Media • Growth</span>
          </span>
        </Link>
        <Link to="/" className="rounded-full border border-white/10 px-4 py-2 text-xs font-medium text-white/65 transition hover:border-[#d4af37]/50 hover:text-[#e2c36b]">Back to Elite</Link>
      </header>

      <div className="relative z-[1] mx-auto grid w-full max-w-7xl items-stretch gap-6 lg:grid-cols-[1.02fr_.98fr] lg:gap-8">
        <section className="relative hidden min-h-[720px] overflow-hidden rounded-[2rem] border border-[#d4af37]/20 bg-[linear-gradient(145deg,rgba(28,25,19,.98),rgba(10,10,13,.98)_58%,rgba(18,16,12,.98))] p-10 shadow-[0_35px_100px_rgba(0,0,0,.45)] lg:flex lg:flex-col lg:justify-between xl:p-14">
          <div aria-hidden="true" className="absolute -right-28 top-24 h-96 w-96 rounded-full border border-[#d4af37]/20">
            <div className="absolute inset-8 rounded-full border border-[#d4af37]/15" />
            <div className="absolute inset-16 rounded-full border border-[#d4af37]/10" />
            <div className="absolute inset-24 rounded-full bg-[#d4af37]/[.06] blur-2xl" />
          </div>
          <div className="relative">
            <span className="inline-flex items-center gap-2 rounded-full border border-[#d4af37]/30 bg-[#d4af37]/[.07] px-4 py-2 text-[10px] font-semibold uppercase tracking-[.24em] text-[#e2c36b]">
              <span className="h-1.5 w-1.5 rounded-full bg-[#d4af37]" /> Africa's ResoFlex™ powered talent marketplace
            </span>
            <p className="mt-12 max-w-xl font-display text-6xl leading-[.98] tracking-wide xl:text-7xl">Make your next move <span className="text-[#d4af37]">count.</span></p>
            <p className="mt-6 max-w-lg text-base leading-8 text-white/55">A considered space for talent, brands and ambitious teams to connect, create and grow with purpose.</p>
          </div>

          <div className="relative my-10 grid grid-cols-2 gap-3">
            <div className="rounded-2xl border border-white/10 bg-white/[.035] p-5 backdrop-blur-xl">
              <span className="text-[10px] uppercase tracking-[.2em] text-[#d4af37]">For talent</span>
              <p className="mt-3 text-lg font-semibold">Build your presence.</p>
              <p className="mt-2 text-xs leading-6 text-white/45">Showcase your profile, discover opportunities and develop your creator journey.</p>
            </div>
            <div className="rounded-2xl border border-[#d4af37]/25 bg-[#d4af37]/[.06] p-5 backdrop-blur-xl">
              <span className="text-[10px] uppercase tracking-[.2em] text-[#d4af37]">For brands</span>
              <p className="mt-3 text-lg font-semibold">Move your brand forward.</p>
              <p className="mt-2 text-xs leading-6 text-white/45">Find talent and explore managed media support for your next campaign.</p>
            </div>
          </div>
          <div className="relative flex items-center justify-between border-t border-white/10 pt-6 text-[10px] uppercase tracking-[.18em] text-white/35">
            <span>ResoFlex™ ecosystem</span><span>Connect · Create · Elevate</span>
          </div>
        </section>

        <section className="mx-auto w-full max-w-2xl rounded-[2rem] border border-[#d4af37]/20 bg-[linear-gradient(155deg,rgba(24,23,22,.96),rgba(11,11,14,.98)_60%)] p-5 shadow-[0_35px_100px_rgba(0,0,0,.55)] backdrop-blur-2xl sm:p-8 lg:my-auto lg:p-10">
          <div className="mb-7 text-center lg:text-left">
            <p className="text-[10px] font-semibold uppercase tracking-[.25em] text-[#d4af37]">Your next chapter starts here</p>
            <h1 className="mt-3 font-display text-4xl tracking-wide sm:text-5xl">Welcome to <span className="text-[#d4af37]">Elite.</span></h1>
            <p className="mx-auto mt-3 max-w-lg text-sm leading-6 text-white/50 lg:mx-0">
              {intentLabels[interestIntent]} · Africa's ResoFlex™ powered talent marketplace
            </p>
          </div>

          {interestIntent.startsWith("elite-") && !resetMode && (
            <section aria-label="Selected Elite Media offer" className="mb-7 rounded-2xl border border-[#d4af37]/35 bg-[linear-gradient(120deg,rgba(212,175,55,.11),rgba(255,255,255,.025))] p-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-[.22em] text-[#d4af37]">Selected service</p>
                  <h2 className="mt-2 text-lg font-semibold text-white">{intentLabels[interestIntent]}</h2>
                </div>
                <span className="rounded-full border border-[#d4af37]/30 px-3 py-1 text-[9px] uppercase tracking-[.15em] text-[#e2c36b]">Request attached</span>
              </div>
              {interestIntent === "elite-media-free-trial" ? (
                <>
                  <p className="mt-3 text-sm leading-6 text-white/60">Request the free 7-day pilot. After account verification, complete your customer brief and required consents. The team reviews the request and activates the trial; no paid subscription is created.</p>
                  <p className="mt-2 text-xs leading-5 text-white/40">No automatic paid subscription. Trial access begins only after the brief and required consents are complete, the request is approved, and the team activates the 7-day trial. Social publishing is available only where a supported integration is connected and verified.</p>
                </>
              ) : (
                <>
                  <p className="mt-3 text-sm leading-6 text-white/60">Your selected offer is attached to this signup request so the team can follow up about scope, availability and applicable checkout terms.</p>
                  <div className="mt-4 grid grid-cols-2 gap-2">
                    <div className="rounded-xl border border-white/10 bg-black/20 p-3"><span className="block text-[9px] uppercase tracking-[.15em] text-white/35">Payment</span><span className="mt-1 block text-xs font-medium text-white/75">Not collected here</span></div>
                    <div className="rounded-xl border border-white/10 bg-black/20 p-3"><span className="block text-[9px] uppercase tracking-[.15em] text-white/35">Next step</span><span className="mt-1 block text-xs font-medium text-white/75">Review & checkout</span></div>
                  </div>
                  <p className="mt-3 text-[11px] leading-5 text-white/40">Price, deliverables, taxes and cancellation terms must be confirmed before checkout.</p>
                </>
              )}
            </section>
          )}

          {verificationEmail && !resetMode && (
            <div role="status" aria-live="polite" className="mb-6 rounded-2xl border border-[#d4af37]/40 bg-[#d4af37]/10 p-4 text-sm">
              <h2 className="mb-1 font-semibold text-white">Verify your email address</h2>
              <p className="text-white/60">We sent a verification link to <strong className="break-all text-white">{verificationEmail}</strong>. Open it before signing in. Check your spam or junk folder if it does not appear.</p>
              <button type="button" onClick={() => { setTab("signin"); setVerificationEmail(null); }} className="mt-3 text-[#e2c36b] underline underline-offset-4">I have verified my email — continue</button>
            </div>
          )}

          {resetMode ? (
            <form onSubmit={onUpdatePassword} className="space-y-5">
              <h2 className="text-center text-xl font-semibold">Set a new password</h2>
              <p className="text-center text-sm text-white/45">Choose a strong password of at least 8 characters.</p>
              <div>
                <Label className="mb-2 block text-xs uppercase tracking-[.14em] text-white/60">New password</Label>
                <div className="relative">
                  <Input type={showPassword ? "text" : "password"} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Minimum 8 characters" autoComplete="new-password" required className="h-12 rounded-xl border-white/10 bg-black/30 text-white placeholder:text-white/25" />
                  <button type="button" aria-label={showPassword ? "Hide password" : "Show password"} onClick={() => setShowPassword(!showPassword)} className="absolute right-3 top-1/2 -translate-y-1/2 text-white/45">{showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}</button>
                </div>
              </div>
              <Button type="submit" disabled={loading} className="h-12 w-full rounded-xl bg-[#d4af37] font-semibold text-[#11100c] hover:bg-[#e5c65e]">{loading ? "Updating…" : "Update password"}</Button>
            </form>
          ) : (
            <Tabs value={tab} onValueChange={(v) => setTab(v as "signup" | "signin")} className="w-full">
              <TabsList className="mb-6 grid h-12 w-full grid-cols-2 rounded-xl border border-white/10 bg-black/30 p-1">
                <TabsTrigger value="signup" className="rounded-lg text-sm data-[state=active]:bg-[#d4af37] data-[state=active]:text-[#11100c]">Create account</TabsTrigger>
                <TabsTrigger value="signin" className="rounded-lg text-sm data-[state=active]:bg-[#d4af37] data-[state=active]:text-[#11100c]">Sign in</TabsTrigger>
              </TabsList>

              <TabsContent value="signup">
                <form onSubmit={onSignUp} className="space-y-5">
                  <div>
                    <div className="mb-3 flex items-center justify-between"><Label className="text-xs uppercase tracking-[.14em] text-white/60">I am joining as</Label><span className="text-[10px] text-white/35">Choose your account type</span></div>
                    <div className="grid grid-cols-2 gap-3">
                      {(["model", "brand"] as const).map((r) => (
                        <button key={r} type="button" aria-pressed={role === r} onClick={() => setRole(r)} className={"group rounded-2xl border p-4 text-left transition duration-200 " + (role === r ? "border-[#d4af37]/70 bg-[#d4af37]/[.12] shadow-[0_0_28px_rgba(212,175,55,.10)]" : "border-white/10 bg-white/[.025] hover:border-white/25")}>
                          <span className={"mb-3 flex h-9 w-9 items-center justify-center rounded-xl text-sm " + (role === r ? "bg-[#d4af37] text-black" : "bg-white/10 text-white/65")}>{r === "brand" ? "B" : "M"}</span>
                          <span className="block text-sm font-semibold capitalize text-white">{r === "brand" ? "I'm a Brand" : "I'm a Model"}</span>
                          <span className="mt-1 block text-[11px] leading-5 text-white/40">{r === "brand" ? "For businesses, agencies and campaign teams" : "For models, creators and emerging talent"}</span>
                          <span className={"mt-3 block text-[9px] font-semibold uppercase tracking-[.16em] " + (role === r ? "text-[#e2c36b]" : "text-white/25")}>{role === r ? "Selected" : "Select account"}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="space-y-2">
                    <Label className="text-xs uppercase tracking-[.14em] text-white/60">Display name</Label>
                    <Input value={displayName} onChange={(e) => setDisplayName(e.target.value)} placeholder="Your name or business name" required autoComplete="name" className="h-12 rounded-xl border-white/10 bg-black/30 text-white placeholder:text-white/25" />
                  </div>
                  <div className="space-y-2">
                    <Label className="text-xs uppercase tracking-[.14em] text-white/60">Email address</Label>
                    <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@company.com" required autoComplete="email" className="h-12 rounded-xl border-white/10 bg-black/30 text-white placeholder:text-white/25" />
                  </div>
                  <div className="space-y-2">
                    <Label className="text-xs uppercase tracking-[.14em] text-white/60">Password</Label>
                    <div className="relative">
                      <Input type={showPassword ? "text" : "password"} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="At least 8 characters" autoComplete="new-password" required className="h-12 rounded-xl border-white/10 bg-black/30 pr-11 text-white placeholder:text-white/25" />
                      <button type="button" aria-label={showPassword ? "Hide password" : "Show password"} onClick={() => setShowPassword(!showPassword)} className="absolute right-3 top-1/2 -translate-y-1/2 text-white/45">{showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}</button>
                    </div>
                    <p className="text-[10px] text-white/35">Use 8–72 characters. Keep your password private.</p>
                  </div>
                  <Button type="submit" disabled={loading} className="h-13 w-full rounded-xl bg-[linear-gradient(110deg,#b99535,#e5c65e)] py-6 text-sm font-bold text-[#11100c] shadow-[0_10px_35px_rgba(212,175,55,.18)] transition hover:brightness-110">
                    {loading ? "Creating your account…" : "Create " + role + " account"}
                  </Button>
                  <p className="text-center text-[10px] leading-5 text-white/35">By creating an account, you agree to use the platform responsibly. Your selected offer remains subject to review and the terms shown before checkout.</p>
                </form>
              </TabsContent>

              <TabsContent value="signin">
                <form onSubmit={onSignIn} className="space-y-5">
                  <div className="space-y-2"><Label className="text-xs uppercase tracking-[.14em] text-white/60">Email address</Label><Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@company.com" required autoComplete="email" className="h-12 rounded-xl border-white/10 bg-black/30 text-white placeholder:text-white/25" /></div>
                  <div className="space-y-2">
                    <Label className="text-xs uppercase tracking-[.14em] text-white/60">Password</Label>
                    <div className="relative">
                      <Input type={showPassword ? "text" : "password"} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required className="h-12 rounded-xl border-white/10 bg-black/30 pr-11 text-white" />
                      <button type="button" aria-label={showPassword ? "Hide password" : "Show password"} onClick={() => setShowPassword(!showPassword)} className="absolute right-3 top-1/2 -translate-y-1/2 text-white/45">{showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}</button>
                    </div>
                  </div>
                  <Button type="submit" disabled={loading} className="h-12 w-full rounded-xl bg-[#d4af37] font-semibold text-[#11100c] hover:bg-[#e5c65e]">{loading ? "Signing in…" : "Sign in securely"}</Button>
                  <div className="flex items-center justify-between text-xs">
                    <button type="button" onClick={onForgotPassword} disabled={loading || resetRequested} className="text-[#e2c36b] underline-offset-4 hover:underline disabled:opacity-60">{resetRequested ? "Reset link requested" : "Forgot password?"}</button>
                    <button type="button" onClick={() => { setTab("signup"); setResetRequested(false); }} className="text-white/45 hover:text-white">Create account</button>
                  </div>
                </form>
              </TabsContent>
            </Tabs>
          )}
          <div className="mt-7 flex items-center justify-center gap-2 border-t border-white/10 pt-5 text-[10px] text-white/35">
            <span className="h-1 w-1 rounded-full bg-[#d4af37]" /> Secure account access <span className="text-white/15">•</span> Offer terms confirmed before checkout
          </div>
        </section>
      </div>
    </main>
  );
};

export default Auth;
