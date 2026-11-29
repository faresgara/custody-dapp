import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// `base: "./"` makes the built site work from any sub-path (GitHub Pages or Vercel).
export default defineConfig({
  plugins: [react()],
  base: "./",
  server: { port: 5173, strictPort: true },
  // ethers.js alone is ~400 kB minified (~150 kB gzipped); a single chunk is fine for this app.
  build: { chunkSizeWarningLimit: 800 },
});
