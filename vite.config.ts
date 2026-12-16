import path from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import type { PluginOption, UserConfig } from "vite";

const hotReloadDisabled = process.env.DISABLE_HOT_RELOAD === "true";
const visualEditsDisabled = process.env.DISABLE_VISUAL_EDITS === "true";

if (!hotReloadDisabled) {
  process.env.CHOKIDAR_USEPOLLING = "true";
}

// @emergentbase/visual-edits is a dev-only editor plugin served from a private
// tarball host. It is intentionally NOT in package.json: production builds and
// CI must not depend on it. If it happens to be installed locally, it loads
// during `vite serve` only.
async function loadVisualEdits(command: string): Promise<PluginOption[]> {
  if (command !== "serve" || visualEditsDisabled) return [];
  try {
    const moduleName = "@emergentbase/visual-edits/vite";
    const mod = (await import(/* @vite-ignore */ moduleName)) as {
      visualEdits: () => PluginOption;
    };
    return [mod.visualEdits()];
  } catch {
    return [];
  }
}

export default defineConfig(async ({ command }): Promise<UserConfig> => ({
  // GitHub Pages hosts this project below /digicon/. Other deployments remain at /.
  base: process.env.GITHUB_ACTIONS ? "/digicon/" : "/",
  plugins: [
    react(),
    tailwindcss(),
    ...(await loadVisualEdits(command)),
  ],
  build: {
    rolldownOptions: {
      output: {
        // Long-lived vendor code in its own chunks: a deploy that only changes
        // app code leaves these hashes (and visitors' cached copies) untouched,
        // and the entry chunk stays small. Only libraries every route already
        // loads are grouped, so nothing extra is downloaded up front.
        codeSplitting: {
          groups: [
            { name: "vendor-react", test: /node_modules[\\/](react|react-dom|scheduler|react-router|react-router-dom|@remix-run)[\\/]/ },
            { name: "vendor-supabase", test: /node_modules[\\/]@supabase[\\/]/ },
            { name: "vendor-query", test: /node_modules[\\/]@tanstack[\\/]/ },
          ],
        },
      },
    },
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  optimizeDeps: {
    include: [
      "@base-ui/react/button",
      "@base-ui/react/checkbox",
      "@base-ui/react/dialog",
      "@base-ui/react/input",
      "@base-ui/react/menu",
      "@base-ui/react/merge-props",
      "@base-ui/react/popover",
      "@base-ui/react/select",
      "@base-ui/react/tabs",
      "@base-ui/react/use-render",
      "@tanstack/react-query",
      "class-variance-authority",
      "clsx",
      "date-fns",
      "lucide-react",
      "motion/react",
      "next-themes",
      "react",
      "react-day-picker",
      "react-dom/client",
      "react-is",
      "react-router-dom",
      "recharts",
      "sonner",
      "tailwind-merge",
    ],
  },
  server: {
    host: true,
    port: 3000,
    allowedHosts: true,
    hmr: !hotReloadDisabled,
    watch: hotReloadDisabled ? null : { usePolling: true, interval: 300 },
  },
}));
