import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Two pages: index.html is the window on this PC, deck.html the panel that phones open.
export default defineConfig({
  root: "web",
  plugins: [react()],
  clearScreen: false,
  server: { port: 1433, strictPort: true },
  build: { target: "es2022", outDir: "../dist", emptyOutDir: true, rollupOptions: { input: ["web/index.html", "web/deck.html"] } },
});
