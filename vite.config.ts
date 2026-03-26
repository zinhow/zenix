import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";
import { componentTagger } from "lovable-tagger";

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => ({
  define: {
    'import.meta.env.VITE_WORKER_BACKEND_PROJECT_ID': JSON.stringify('imfoyglbcqgglordfqpi'),
    'import.meta.env.VITE_EXTERNAL_SUPABASE_URL': JSON.stringify('https://imfoyglbcqgglordfqpi.supabase.co'),
    'import.meta.env.VITE_EXTERNAL_SUPABASE_PUBLISHABLE_KEY': JSON.stringify('eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImltZm95Z2xiY3FnZ2xvcmRmcXBpIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzM5ODc2ODUsImV4cCI6MjA4OTU2MzY4NX0.6qsp-icW-s1j6bECJohm3ZYp_QR8sLy3HFceOLOZqKg'),
  },
  server: {
    host: "::",
    port: 8080,
    hmr: {
      overlay: false,
    },
  },
  plugins: [react(), mode === "development" && componentTagger()].filter(Boolean),
  build: {
    target: "esnext",
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
}));
