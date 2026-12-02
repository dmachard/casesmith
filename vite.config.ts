import { defineConfig } from "vite";

export default defineConfig({
  worker: {
    format: "es",
  },
  optimizeDeps: {
    exclude: ["manifold-3d"],
  },
  server: {
    host: "0.0.0.0",
    port: 5173,
  },
});
