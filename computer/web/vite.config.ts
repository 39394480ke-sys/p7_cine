import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Development: `npm run dev` on port 5173 hot-reloads and forwards /api and /static to the
// local service on 8001. Normal use: `npm run build`, then the local service serves dist/.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      "/ws/events": { target: "ws://127.0.0.1:8001", ws: true },
      "/ws/track": { target: "ws://127.0.0.1:8001", ws: true },
      "/api": "http://127.0.0.1:8001",
      "/static": "http://127.0.0.1:8001",
    },
  },
  build: { outDir: "dist", chunkSizeWarningLimit: 2000 },
});
