import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Same origin as the API (cookie sessions): in dev and preview, /api is
// proxied to the FastAPI server. No VITE_API_BASE_URL any more.
const apiOrigin = process.env.KINDLING_API_ORIGIN ?? "http://127.0.0.1:8000";
const proxy = { "/api": { target: apiOrigin, changeOrigin: false } };

export default defineConfig({
  plugins: [react()],
  server: { host: "127.0.0.1", port: 5299, strictPort: true, proxy },
  preview: { host: "127.0.0.1", port: 5300, strictPort: true, proxy },
});
