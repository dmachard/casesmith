import { defineConfig, type Plugin } from "vite";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

const packageJson: { version: string } = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8"));

const HTML_INCLUDE_RE = /^[ \t]*<!--\s*@include\s+([^\s]+)\s*-->[ \t]*\r?$/gm;

function htmlIncludesPlugin(): Plugin {
  return {
    name: "casesmith-html-includes",
    transformIndexHtml(html) {
      return html.replace(HTML_INCLUDE_RE, (_, relPath: string) =>
        readFileSync(resolve(import.meta.dirname, relPath), "utf8").replace(/\n$/, ""),
      );
    },
    handleHotUpdate({ file, server }) {
      if (file.includes("/src/ui/templates/") && file.endsWith(".html")) {
        server.ws.send({ type: "full-reload" });
      }
    },
  };
}

export default defineConfig({
  base: process.env.PAGES_BASE_PATH ?? "/",
  plugins: [htmlIncludesPlugin()],
  define: {
    __APP_VERSION__: JSON.stringify(packageJson.version),
  },
  worker: {
    format: "es",
  },
  optimizeDeps: {
    exclude: ["manifold-3d"],
  },
  build: {
    chunkSizeWarningLimit: 700,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [{ name: "vendor-three", test: /node_modules\/three\/(?!examples\/jsm\/loaders\/)/ }],
        },
      },
    },
  },
  server: {
    host: "0.0.0.0",
    port: 5173,
    watch: {
      usePolling: process.env.CHOKIDAR_USEPOLLING === "true" || existsSync("/.dockerenv"),
    },
  },
});
