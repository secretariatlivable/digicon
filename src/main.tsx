import { StrictMode, Component, type ReactNode } from "react";
import { BrowserRouter } from "react-router-dom";
import { QueryClientProvider } from "@tanstack/react-query";
import { createRoot } from "react-dom/client";
import { SpeedInsights } from "@vercel/speed-insights/react";
import App from "./App.tsx";
import { AuthProvider } from "@/lib/auth";
import { I18nProvider } from "@/lib/i18nContext";
import { NotificationsRoot } from "@/hooks/useNotifications";
import { ThemeProfileSync, ThemeProvider, ThemeRouteScope } from "@/components/theme-provider";
import { useAuth } from "@/lib/auth";
import { A11yProvider } from "@/lib/a11y";
// The one shared client: AuthProvider.signOut clears this same instance.
import { queryClient } from "@/lib/queryClient";
import "./index.css";


class RootErrorBoundary extends Component<
  { children: ReactNode },
  { hasError: boolean; error?: Error }
> {
  constructor(props: { children: ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error("[DigiCon Fatal]", error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-black text-white p-6">
          <div className="text-center max-w-md">
            <h1 className="text-2xl font-bold mb-4">Something went wrong</h1>
            <p className="text-white/60 mb-6">
              {this.state.error?.message || "An unexpected error occurred."}
            </p>
            <button
              onClick={() => window.location.reload()}
              className="px-6 py-3 rounded-xl bg-[#007AFF] text-white font-semibold hover:bg-[#0051D5] transition-colors"
            >
              Reload App
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

const rootEl = document.getElementById("root");
if (!rootEl) throw new Error("Root element #root not found");

// Vercel Speed Insights (real-user Core Web Vitals). Only Vercel serves its
// /_vercel/speed-insights endpoint, so the GitHub Pages mirror skips it.
const onVercelHost = typeof window !== "undefined" && !window.location.hostname.endsWith("github.io");

/** Applies the theme saved on the profile when someone signs in on a new device. */
function ThemeFromProfile() {
  const { user } = useAuth();
  return <ThemeProfileSync theme={user?.theme} />;
}

createRoot(rootEl!).render(
  <StrictMode>
    <RootErrorBoundary>
      {/* Visitor accessibility preferences (useA11y): AuthPage, AmbientVideo, AccessibilityTools. */}
      <ThemeProvider scopeToApp>
      <A11yProvider>
        <QueryClientProvider client={queryClient}>
          <BrowserRouter basename={import.meta.env.BASE_URL.replace(/\/$/, "") || "/"}>
            <AuthProvider>
              <ThemeRouteScope />
              <ThemeFromProfile />
              <I18nProvider>
                {/* One live notification feed for the whole signed-in session. */}
                <NotificationsRoot>
                  <App />
                </NotificationsRoot>
              </I18nProvider>
            </AuthProvider>
          </BrowserRouter>
        </QueryClientProvider>
      </A11yProvider>
      </ThemeProvider>
    </RootErrorBoundary>
    {onVercelHost && <SpeedInsights />}
  </StrictMode>,
);
