import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const base = process.env.PLOA_WEB_BASE ?? "/";
if (!/^\/(?:[a-zA-Z0-9_-]+\/)*$/.test(base)) throw new Error("PLOA_WEB_BASE deve começar e terminar com /");
const proxy = {
  [base + "api/"]: {
    target: process.env.PLOA_API_TARGET ?? "http://127.0.0.1:8080",
    rewrite: (path: string) => "/api/" + path.slice((base + "api/").length),
  },
};
export default defineConfig({
  base,
  plugins: [react()],
  server: { host: "127.0.0.1", proxy },
  preview: { host: "127.0.0.1", proxy },
});
