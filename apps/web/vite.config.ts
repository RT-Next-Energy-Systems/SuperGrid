import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // 知識庫編輯器是路由層級延遲載入的大型區塊（design.md 第 12 節）。
  build: { chunkSizeWarningLimit: 700 },
  server: {
    port: 5173,
    proxy: {
      "/api": "http://localhost:3000",
      // OAuth 中繼資料在站台根目錄（ADR 0042）。
      "/.well-known": "http://localhost:3000",
      // 知識庫即時協作（ADR 0003）。
      "/collab": { target: "ws://localhost:3000", ws: true },
    },
  },
});
