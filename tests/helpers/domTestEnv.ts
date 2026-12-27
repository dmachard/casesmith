import fs from "node:fs";
import path from "node:path";

const HTML_INCLUDE_RE = /^[ \t]*<!--\s*@include\s+([^\s]+)\s*-->[ \t]*\r?$/gm;

/** Reads `index.html` with `<!-- @include ... -->` template partials expanded. */
export function loadIndexHtml(): string {
  return fs
    .readFileSync(path.resolve("index.html"), "utf8")
    .replace(HTML_INCLUDE_RE, (_, relPath: string) =>
      fs.readFileSync(path.resolve(relPath), "utf8").replace(/\n$/, ""),
    );
}

const sanitizedIndexHtml = loadIndexHtml()
  .replace(/<link\b[^>]*rel=["']stylesheet["'][^>]*>/gi, "")
  .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "");

/**
 * Loads `index.html` into the active `happy-dom` `document` (stripping external `<link rel="stylesheet">`
 * and `<script>` tags) and installs a deterministic `requestAnimationFrame` queue plus 2D canvas context stub.
 */
export function mountIndexHtml() {
  const parsed = new DOMParser().parseFromString(sanitizedIndexHtml, "text/html");
  document.documentElement.lang = parsed.documentElement.lang || "en";
  document.head.replaceChildren(...Array.from(parsed.head.childNodes));
  document.body.replaceChildren(...Array.from(parsed.body.childNodes));

  if (typeof HTMLCanvasElement !== "undefined") {
    HTMLCanvasElement.prototype.getContext = (() =>
      ({
        clearRect() {},
        fillRect() {},
        drawImage() {},
        strokeRect() {},
        beginPath() {},
        moveTo() {},
        lineTo() {},
        stroke() {},
        arc() {},
        fill() {},
        save() {},
        restore() {},
        setLineDash() {},
        fillText() {},
        measureText: () => ({ width: 10 }),
      }) as unknown as CanvasRenderingContext2D) as unknown as typeof HTMLCanvasElement.prototype.getContext;
  }

  const animationFrames = new Map<number, FrameRequestCallback>();
  let nextFrameId = 1;
  globalThis.requestAnimationFrame = (cb: FrameRequestCallback) => {
    const id = nextFrameId++;
    animationFrames.set(id, cb);
    return id;
  };
  globalThis.cancelAnimationFrame = (id: number) => {
    animationFrames.delete(id);
  };

  return {
    getById: <T extends HTMLElement = HTMLElement>(id: string): T => {
      const el = document.getElementById(id);
      if (!el) throw new Error(`Missing element #${id}`);
      return el as T;
    },
    pendingAnimationFrames: () => animationFrames.size,
    flushAnimationFrames: () => {
      const callbacks = [...animationFrames.values()];
      animationFrames.clear();
      for (const cb of callbacks) cb(0);
    },
  };
}
