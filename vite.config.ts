import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { privateRequestIsLocal } from "./server/private-access.ts";

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      "/api/private-assistant": {
        target: "http://127.0.0.1:3001",
        changeOrigin: false,
        bypass: (req) => (privateRequestIsLocal(req) ? undefined : false),
      },
      "/api": "http://127.0.0.1:3001",
    },
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          "pdf-render": ["pdfjs-dist"],
          "pdf-export": ["pdf-lib"],
          markdown: ["react-markdown", "remark-gfm"],
          archive: ["jszip"],
        },
      },
    },
  },
});
