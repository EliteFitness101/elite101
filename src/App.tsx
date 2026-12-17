import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { lazy, Suspense, useEffect } from "react";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import { MotionConfig } from "framer-motion";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AuthProvider } from "@/contexts/AuthContext";
import { ProtectedRoute } from "@/components/ProtectedRoute";
import Index from "./pages/Index";
import { captureEliteAttribution } from "@/lib/eliteAttribution";

const Pathways = lazy(() => import("./pages/Pathways"));
const Auth = lazy(() => import("./pages/Auth"));
const Privacy = lazy(() => import("./pages/Privacy"));
const NotFound = lazy(() => import("./pages/NotFound"));
const Marketplace = lazy(() => import("./pages/Marketplace"));
const CreatorCollection = lazy(() => import("./pages/CreatorCollection"));
const CreatorProfile = lazy(() => import("./pages/CreatorProfile"));
const ShopCollection = lazy(() => import("./pages/ShopCollection"));
const ModelProfile = lazy(() => import("./pages/ModelProfile"));
const ModelOnboarding = lazy(() => import("./pages/onboarding/ModelOnboarding"));
const BrandOnboarding = lazy(() => import("./pages/onboarding/BrandOnboarding"));
const ModelDashboard = lazy(() => import("./pages/dashboard/ModelDashboard"));
const BrandDashboard = lazy(() => import("./pages/dashboard/BrandDashboard"));
const AdminDashboard = lazy(() => import("./pages/dashboard/AdminDashboard"));
const NewCampaign = lazy(() => import("./pages/campaigns/NewCampaign"));
const CampaignMatches = lazy(() => import("./pages/campaigns/CampaignMatches"));
const BookingSuccess = lazy(() => import("./pages/BookingSuccess"));
const Questionnaire = lazy(() => import("./pages/Questionnaire"));
const SupporterGrowth = lazy(() => import("./pages/SupporterGrowth"));
const EliteGrowthDashboard = lazy(() => import("./pages/dashboard/EliteGrowthDashboard"));
const EliteCheckout = lazy(() => import("./pages/EliteCheckout"));
const EliteManageSubscription = lazy(() => import("./pages/EliteManageSubscription"));
const BrandGrowth = lazy(() => import("./pages/BrandGrowth"));
const Explore = lazy(() => import("./pages/Explore"));
const EliteMediaDashboard = lazy(() => import("./pages/dashboard/EliteMediaDashboard"));
const EliteMediaCeoDashboard = lazy(() => import("./pages/dashboard/EliteMediaCeoDashboard"));
const OmniOrchestratorDashboard = lazy(() => import("./pages/dashboard/OmniOrchestratorDashboard"));
const CreatorCameraStudio = lazy(() => import("./pages/CreatorCameraStudio"));
const Monetization = lazy(() => import("./pages/Monetization"));
const ChatB2KConcierge = lazy(() => import("@/components/ChatB2KConcierge").then((module) => ({ default: module.ChatB2KConcierge })));

const AttributionCapture = () => {
  useEffect(() => { captureEliteAttribution(); }, []);
  return null;
};

const queryClient = new QueryClient();

const App = () => (
  <QueryClientProvider client={queryClient}>
    <MotionConfig reducedMotion="user">
    <TooltipProvider>
      <Toaster />
      <Sonner theme="dark" />
      <BrowserRouter>
        <AttributionCapture />
        <AuthProvider>
          <Suspense fallback={<div className="min-h-screen bg-[#08080b] p-8 text-sm text-white/60">Loading Elite NG…</div>}>
          <Routes>
            <Route path="/" element={<Index />} />
            <Route path="/explore" element={<Suspense fallback={<div className="min-h-screen bg-[#08080b] p-8 text-sm text-white/60">Preparing your Elite experience…</div>}><Explore /></Suspense>} />
            <Route path="/pathways" element={<Pathways />} />
            <Route path="/auth" element={<Auth />} />
            <Route path="/privacy" element={<Privacy />} />
            <Route path="/marketplace" element={<Marketplace />} />
            <Route path="/creators" element={<CreatorCollection />} />
            <Route path="/creators/:id" element={<CreatorProfile />} />
            <Route path="/shop/collection/:slug" element={<ShopCollection />} />
            <Route path="/models/:id" element={<ModelProfile />} />
            <Route path="/booking/success" element={<BookingSuccess />} />
            <Route path="/questionnaire" element={<Questionnaire />} />
            <Route path="/support" element={<SupporterGrowth />} />
            <Route path="/monetization" element={<Suspense fallback={<div className="min-h-screen bg-[#08080b] p-8 text-sm text-white/60">Loading Elite offers…</div>}><Monetization /></Suspense>} />
            <Route path="/checkout" element={<EliteCheckout />} />
            <Route path="/manage-subscription" element={<EliteManageSubscription />} />
            <Route path="/brand-growth" element={<BrandGrowth />} />
            <Route path="/offers/:slug" element={<Suspense fallback={<div className="min-h-screen bg-[#08080b] p-8 text-sm text-white/60">Loading offer details…</div>}><Monetization /></Suspense>} />

            <Route path="/onboarding/model" element={<ProtectedRoute requireRole="model"><ModelOnboarding /></ProtectedRoute>} />
            <Route path="/onboarding/brand" element={<ProtectedRoute requireRole="brand"><BrandOnboarding /></ProtectedRoute>} />
            <Route path="/dashboard/model" element={<ProtectedRoute requireRole="model"><ModelDashboard /></ProtectedRoute>} />
            <Route path="/dashboard/brand" element={<ProtectedRoute requireRole="brand"><BrandDashboard /></ProtectedRoute>} />
            <Route path="/dashboard/admin" element={<ProtectedRoute requireRole="admin"><AdminDashboard /></ProtectedRoute>} />
            <Route path="/dashboard/growth" element={<ProtectedRoute requireRole="admin"><EliteGrowthDashboard /></ProtectedRoute>} />
            <Route path="/dashboard/elite-media" element={<ProtectedRoute><Suspense fallback={<div className="min-h-screen bg-[#08080b] p-8 text-sm text-white/60">Loading your Elite Media workspace…</div>}><EliteMediaDashboard /></Suspense></ProtectedRoute>} />
            <Route path="/dashboard/elite-media/ceo" element={<ProtectedRoute requireRole="admin"><Suspense fallback={<div className="min-h-screen bg-[#08080b] p-8 text-sm text-white/60">Loading Elite Media CEO controls…</div>}><EliteMediaCeoDashboard /></Suspense></ProtectedRoute>} />
            <Route path="/dashboard/omni-orchestrator" element={<ProtectedRoute requireRole="admin"><Suspense fallback={<div className="min-h-screen bg-[#08080b] p-8 text-sm text-white/60">Loading ChatB2K Omni command centre…</div>}><OmniOrchestratorDashboard /></Suspense></ProtectedRoute>} />
            <Route path="/creator-studio" element={<ProtectedRoute><CreatorCameraStudio /></ProtectedRoute>} />
            <Route path="/campaigns/new" element={<ProtectedRoute requireRole="brand"><NewCampaign /></ProtectedRoute>} />
            <Route path="/campaigns/:id/matches" element={<ProtectedRoute requireRole="brand"><CampaignMatches /></ProtectedRoute>} />

            <Route path="*" element={<NotFound />} />
          </Routes>
          </Suspense>
          <Suspense fallback={null}><ChatB2KConcierge /></Suspense>
        </AuthProvider>
      </BrowserRouter>
    </TooltipProvider>
    </MotionConfig>
  </QueryClientProvider>
);

export default App;
