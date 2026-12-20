import { defineConfig } from "vite";

// In production nginx proxies /api to the backend container; in dev Vite
// proxies to the locally running backend on port 3000.
export default defineConfig({
  server: {
    port: 5173,
    proxy: {
      "/api": "http://localhost:3000",
    },
  },
});
