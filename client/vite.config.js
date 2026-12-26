import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      // In development the React app (port 5173) calls "/api/...".
      // Vite forwards those requests to the Express server, so no CORS setup is needed locally.
      "/api": process.env.API_PROXY || "http://127.0.0.1:5000",
      "/ws": {
        target: process.env.API_PROXY || "http://127.0.0.1:5000",
        ws: true,
      },
    },
  },
});
