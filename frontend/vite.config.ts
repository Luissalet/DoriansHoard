import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
export default defineConfig({
  plugins: [react(), {
    name: "dorian-copilot",
    apply: "serve", // The Python server inserts this module in production.
    transformIndexHtml: () => [{
      tag: "script", attrs: { type: "module", src: "/api/copilot/launcher.js" }, injectTo: "body",
    }],
  }],
  server: { proxy: { "/api": { target: "http://127.0.0.1:8741", changeOrigin: false } } },
});
