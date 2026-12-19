// Import the route primitives used by the DigiCon single-page application.
import { lazy, Suspense } from "react";
import { Routes, Route } from "react-router-dom";
// Import the global notification component.
import { Toaster } from "@/components/ui/sonner";
// Import the progressive web application installation prompt.
import InstallPrompt from "@/pwa/InstallPrompt";
// Import the protected and public layout primitives.
import { Protected } from "@/components/layout/Layouts";
// Import the shared loading state used while lazy route chunks download.
import { LoadingState } from "@/components/kit";
// Import the global accessibility and privacy interfaces.
import AccessibilityBar from "@/a11y/AccessibilityBar";
import CookieConsent from "@/a11y/CookieConsent";
// Keep the first-paint public and authentication pages in the entry bundle.
import Landing from "@/pages/Landing";
import Login from "@/pages/Login";
import Signup from "@/pages/Signup";
import PublicCard from "@/pages/PublicCard";

// Lazy-load every other page so each route downloads on demand.
const Onboarding = lazy(() => import("@/pages/Onboarding"));
const Dashboard = lazy(() => import("@/pages/DashboardPage"));
const MyCards = lazy(() => import("@/pages/MyCards"));
const CardBuilder = lazy(() => import("@/pages/CardBuilder"));
const Share = lazy(() => import("@/pages/Share"));
const Contacts = lazy(() => import("@/pages/Contacts"));
const ContactDetail = lazy(() => import("@/pages/ContactDetail"));
const FollowUps = lazy(() => import("@/pages/FollowUps"));
const Notifications = lazy(() => import("@/pages/Notifications"));
const Crm = lazy(() => import("@/pages/Crm"));
const Analytics = lazy(() => import("@/pages/Analytics"));
const WalletExport = lazy(() => import("@/pages/WalletExport"));
const LandingPwa = lazy(() => import("@/pages/LandingPwa"));
const Settings = lazy(() => import("@/pages/Settings"));
const Admin = lazy(() => import("@/pages/Admin"));
const Pricing = lazy(() => import("@/pages/Pricing"));
const InfoPage = lazy(() => import("@/pages/InfoPage"));
const About = lazy(() => import("@/pages/About"));
const SupportPage = lazy(() => import("@/pages/SupportPage"));
// "Sign in with DigiCon" consent screen for Supabase's OAuth 2.1 server. Public:
// the page sends signed-out visitors to /login and back.
const OAuthConsent = lazy(() => import("@/pages/OAuthConsent"));
const Blog = lazy(() => import("@/pages/Blog").then((m) => ({ default: m.Blog })));
const BlogArticle = lazy(() => import("@/pages/Blog").then((m) => ({ default: m.BlogArticle })));
const Tools = lazy(() => import("@/pages/Tools"));
const NetworkingTracker = lazy(() => import("@/pages/NetworkingTracker"));
const Billing = lazy(() => import("@/pages/Billing").then((m) => ({ default: m.Billing })));
const Checkout = lazy(() => import("@/pages/Billing").then((m) => ({ default: m.Checkout })));
const PaymentCancel = lazy(() => import("@/pages/Billing").then((m) => ({ default: m.PaymentCancel })));
const PaymentSuccess = lazy(() => import("@/pages/Billing").then((m) => ({ default: m.PaymentSuccess })));

// Define every public informational route served by the shared information page.
const INFO_PATHS = [
  "/faq",
  "/use-cases",
  "/resources",
  "/terms",
  "/privacy",
  "/cookies",
  "/accessibility",
];

// Export the application route tree.
export default function App() {
  // Render the complete DigiCon application.
  return (
    <>
      {/* Render every route; lazy pages show a shared loading state while they load. */}
      <Suspense
        fallback={
          <div className="min-h-screen px-4 pb-24 pt-24">
            <div className="mx-auto max-w-md">
              <LoadingState testId="route-loading" />
            </div>
          </div>
        }
      >
      <Routes>
        {/* Render the public landing experience. */}
        <Route path="/" element={<Landing />} />
        {/* Render authentication routes. */}
        <Route path="/login" element={<Login />} />
        <Route path="/signup" element={<Signup />} />
        {/* Render public commercial content. */}
        <Route path="/pricing" element={<Pricing />} />
        <Route path="/about" element={<About />} />
        <Route path="/support" element={<SupportPage />} />
        <Route path="/blog" element={<Blog />} />
        <Route path="/blog/:slug" element={<BlogArticle />} />
        <Route path="/resources/five-minute-networking-tracker" element={<NetworkingTracker />} />
        <Route path="/tools" element={<Protected adminOnly><Tools /></Protected>} />
        <Route path="/c/:slug" element={<PublicCard />} />
        <Route path="/oauth/consent" element={<OAuthConsent />} />

        {/* Render shared public informational pages. */}
        {INFO_PATHS.map((path) => (
          <Route key={path} path={path} element={<InfoPage />} />
        ))}

        {/* Render the authenticated onboarding experience without the main shell. */}
        <Route
          path="/onboarding"
          element={<Protected bare><Onboarding /></Protected>}
        />
        {/* Render authenticated application pages through the protected shell. */}
        <Route
          path="/dashboard"
          element={<Protected><Dashboard /></Protected>}
        />
        <Route
          path="/cards"
          element={<Protected><MyCards /></Protected>}
        />
        <Route
          path="/cards/new"
          element={<Protected><CardBuilder /></Protected>}
        />
        <Route
          path="/cards/:cardId"
          element={<Protected><CardBuilder /></Protected>}
        />
        <Route
          path="/share"
          element={<Protected><Share /></Protected>}
        />
        <Route
          path="/contacts"
          element={<Protected><Contacts /></Protected>}
        />
        <Route
          path="/contacts/:relId"
          element={<Protected><ContactDetail /></Protected>}
        />
        <Route
          path="/followups"
          element={<Protected><FollowUps /></Protected>}
        />
        <Route
          path="/notifications"
          element={<Protected><Notifications /></Protected>}
        />
        <Route
          path="/crm"
          element={<Protected><Crm /></Protected>}
        />
        <Route
          path="/analytics"
          element={<Protected><Analytics /></Protected>}
        />
        <Route
          path="/wallet"
          element={<Protected><WalletExport /></Protected>}
        />
        <Route
          path="/landing-pwa"
          element={<Protected><LandingPwa /></Protected>}
        />
        <Route
          path="/settings"
          element={<Protected><Settings /></Protected>}
        />
        <Route
          path="/billing"
          element={<Protected><Billing /></Protected>}
        />
        <Route
          path="/checkout"
          element={<Protected><Checkout /></Protected>}
        />
        <Route
          path="/payment/success"
          element={<Protected><PaymentSuccess /></Protected>}
        />
        <Route
          path="/payment/cancel"
          element={<Protected><PaymentCancel /></Protected>}
        />

        {/* Render super-administrator functionality only for authorized users. */}
        <Route
          path="/admin"
          element={<Protected adminOnly><Admin /></Protected>}
        />

        {/* Send unknown routes to the public landing page. */}
        <Route path="*" element={<Landing />} />
      </Routes>
      </Suspense>

      {/* Render global application notifications. */}
      <Toaster position="top-center" richColors />

      {/* Render the existing progressive web application installation prompt. */}
      <InstallPrompt />

      {/* Render the privacy-choice interface globally on public and protected pages. */}
      <CookieConsent />

      {/* Render accessibility controls globally on public and protected pages. */}
      <AccessibilityBar />
    </>
  );
}
