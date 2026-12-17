import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/AuthContext";
import { Menu, Sparkles, X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";

type NavbarProps = { variant?: "default" | "elite-media"; brandTo?: string };

export const Navbar = ({ variant = "default", brandTo }: NavbarProps) => {
  const { user, roles, signOut } = useAuth();
  const navigate = useNavigate();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const dashboardPath = roles.includes("admin")
    ? "/dashboard/admin"
    : roles.includes("brand")
    ? "/dashboard/brand"
    : "/dashboard/model";

  const openDashboard = async () => {
    if (!user) return navigate("/auth");
    if (variant === "elite-media") return navigate("/dashboard/elite-media");
    const { data } = await supabase.from("elite_media_requests")
      .select("status,subscription_status,trial_starts_at,trial_ends_at")
      .eq("user_id", user.id)
      .in("status", ["approved", "in_progress"])
      .order("created_at", { ascending: false })
      .limit(10);
    const now = Date.now();
    const hasActiveEliteAccess = (data ?? []).some((request: any) =>
      (request.subscription_status === "trial" && request.trial_starts_at && request.trial_ends_at &&
        new Date(request.trial_starts_at).getTime() <= now && new Date(request.trial_ends_at).getTime() > now) ||
      ["active", "paid", "subscribed"].includes(String(request.subscription_status || "").toLowerCase())
    );
    navigate(hasActiveEliteAccess ? "/dashboard/elite-media" : dashboardPath);
  };

  const closeMobileMenu = () => setMobileMenuOpen(false);

  return (
    <header className="sticky top-0 z-40 glass-strong border-b border-gold/20">
      <div className="container flex items-center justify-between h-16">
        <Link to={brandTo ?? "/"} onClick={closeMobileMenu} className="flex items-center gap-2 group">
          <div className="relative">
            <Sparkles className="h-6 w-6 text-gold" />
            <div className="absolute inset-0 blur-md bg-gold opacity-50 group-hover:opacity-80 transition" />
          </div>
          <span className="font-display text-2xl tracking-wider">
            ELITE <span className="text-gradient-gold">NG</span>
          </span>
        </Link>
        {variant === "elite-media" ? (
          <nav aria-label="Elite Media navigation" className="hidden md:flex items-center gap-5">
            <Link to="/monetization#offers" className="text-sm text-white/70 hover:text-amber-200 transition">Offers</Link>
            <Link to="/monetization#how-it-works" className="text-sm text-white/70 hover:text-amber-200 transition">Workflow</Link>
            <Link to="/monetization#faq" className="text-sm text-white/70 hover:text-amber-200 transition">FAQs</Link>
            <Link to="/questionnaire" className="text-sm text-amber-200 hover:text-white transition">Get started</Link>
          </nav>
        ) : (
          <nav aria-label="Primary navigation" className="hidden md:flex items-center gap-4">
            <Link to="/explore" className="text-sm text-amber-200 hover:text-foreground transition">Explore Elite Media</Link>
            <Link to="/marketplace" className="text-sm text-muted-foreground hover:text-foreground transition">Marketplace</Link>
            <Link to="/creators" className="text-sm text-muted-foreground hover:text-rose-200 transition">Creator Reels</Link>
            <a href="/#how" className="text-sm text-muted-foreground hover:text-foreground transition">How it works</a>
          </nav>
        )}
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="icon"
            className="md:hidden border-gold/30 text-gold"
            aria-label={mobileMenuOpen ? "Close navigation menu" : "Open navigation menu"}
            aria-expanded={mobileMenuOpen}
            aria-controls="elite-mobile-navigation"
            onClick={() => setMobileMenuOpen((open) => !open)}
          >
            {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </Button>
          {user ? (
            <div className="hidden sm:flex items-center gap-2">
              <Button variant="ghost" size="sm" onClick={() => void openDashboard()}>
                Dashboard
              </Button>
              <Button variant="outline" size="sm" onClick={() => signOut().then(() => navigate("/"))}>
                Sign out
              </Button>
            </div>
          ) : (
            <div className="hidden sm:flex items-center gap-2">
              <Button variant="ghost" size="sm" onClick={() => navigate("/auth")}>
                Sign in
              </Button>
              <Button
                size="sm"
                className="bg-gold text-primary-foreground hover:opacity-90 glow-gold"
                onClick={() => navigate(variant === "elite-media" ? "/questionnaire" : "/auth?role=model")}
              >
                Get started
              </Button>
            </div>
          )}
        </div>
      </div>

      {mobileMenuOpen && (
        <nav id="elite-mobile-navigation" aria-label="Mobile navigation" className="md:hidden border-t border-gold/20 bg-[#0b0b0f]/95 px-4 py-4 shadow-2xl backdrop-blur-xl">
          <div className="container flex flex-col gap-1">
            {variant === "elite-media" ? (
              <>
                <Link onClick={closeMobileMenu} to="/monetization#offers" className="rounded-xl px-3 py-3 text-sm text-white/80 hover:bg-white/5">Offers</Link>
                <Link onClick={closeMobileMenu} to="/monetization#how-it-works" className="rounded-xl px-3 py-3 text-sm text-white/80 hover:bg-white/5">Workflow</Link>
                <Link onClick={closeMobileMenu} to="/monetization#faq" className="rounded-xl px-3 py-3 text-sm text-white/80 hover:bg-white/5">FAQs</Link>
                <Link onClick={closeMobileMenu} to="/questionnaire" className="rounded-xl px-3 py-3 text-sm text-gold hover:bg-white/5">Get started</Link>
              </>
            ) : (
              <>
                <Link onClick={closeMobileMenu} to="/explore" className="rounded-xl px-3 py-3 text-sm text-white/80 hover:bg-white/5">Explore Elite Media</Link>
                <Link onClick={closeMobileMenu} to="/marketplace" className="rounded-xl px-3 py-3 text-sm text-white/80 hover:bg-white/5">Marketplace</Link>
                <Link onClick={closeMobileMenu} to="/creators" className="rounded-xl px-3 py-3 text-sm text-rose-100 hover:bg-white/5">Creator Reels</Link>
                <a onClick={closeMobileMenu} href="/#how" className="rounded-xl px-3 py-3 text-sm text-white/80 hover:bg-white/5">How it works</a>
              </>
            )}
            {user ? (
              <button type="button" onClick={() => { closeMobileMenu(); void openDashboard(); }} className="rounded-xl px-3 py-3 text-left text-sm text-white/80 hover:bg-white/5">Dashboard</button>
            ) : (
              <>
                <button type="button" onClick={() => { closeMobileMenu(); navigate("/auth"); }} className="rounded-xl px-3 py-3 text-left text-sm text-white/80 hover:bg-white/5">Sign in</button>
                <button type="button" onClick={() => { closeMobileMenu(); navigate(variant === "elite-media" ? "/questionnaire" : "/auth?role=model"); }} className="rounded-xl px-3 py-3 text-left text-sm font-semibold text-gold hover:bg-white/5">Get started</button>
              </>
            )}
          </div>
        </nav>
      )}

      {variant !== "elite-media" && (
      <div className="border-t border-gold/10">
        <nav aria-label="Quick paths" className="container flex gap-2 overflow-x-auto py-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <a href="https://slink.bigovideo.tv/dpQ6ls?new_source=5" target="_blank" rel="noreferrer" className="shrink-0 rounded-full border border-gold/40 bg-gold/10 px-3 py-1.5 text-xs font-semibold text-gold hover:bg-gold/20">Join BIGO Agency ↗</a>
          <Link to="/pathways?intent=start-earning" className="shrink-0 rounded-full border border-white/15 px-3 py-1.5 text-xs hover:border-gold/50 hover:text-gold">Start Earning</Link>
          <Link to="/pathways?intent=earn-from-home" className="shrink-0 rounded-full border border-white/15 px-3 py-1.5 text-xs hover:border-gold/50 hover:text-gold">Earn From Home</Link>
          <Link to="/pathways?intent=work-from-home" className="shrink-0 rounded-full border border-white/15 px-3 py-1.5 text-xs hover:border-gold/50 hover:text-gold">Work From Home</Link>
          <Link to="/pathways?intent=student-support" title="Enquiry only; support eligibility is not guaranteed" className="shrink-0 rounded-full border border-white/15 px-3 py-1.5 text-xs hover:border-gold/50 hover:text-gold">Student Support Enquiry</Link>
          <Link to="/pathways?intent=soft-loan-enquiry" title="Enquiry only; loan availability and approval are not guaranteed" className="shrink-0 rounded-full border border-white/15 px-3 py-1.5 text-xs hover:border-gold/50 hover:text-gold">Soft Loan Enquiry</Link>
          <Link to="/shop/collection/elite-creator-fitness" className="shrink-0 rounded-full border border-neon/30 px-3 py-1.5 text-xs text-neon hover:bg-neon/10">Shop Gadgets ↗</Link>
        </nav>
      </div>
      )}
    </header>
  );
};
