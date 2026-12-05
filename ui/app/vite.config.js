import { defineConfig } from "vite";
export default defineConfig({
  server: { proxy: { "/api": "http://127.0.0.1:8990" } },
  build: { outDir: "../../src/excludarr/web/static", emptyOutDir: true },
});
