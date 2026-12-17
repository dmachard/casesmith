import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

function extractMediaBlock(css: string, query: string): string {
  const idx = css.indexOf(query);
  if (idx === -1) return "";
  const open = css.indexOf("{", idx);
  if (open === -1) return "";
  let depth = 0;
  for (let i = open; i < css.length; i++) {
    if (css[i] === "{") depth++;
    else if (css[i] === "}") {
      depth--;
      if (depth === 0) return css.slice(open + 1, i);
    }
  }
  return "";
}

function extractRule(block: string, selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(`${escaped}\\s*\\{([^}]*)\\}`);
  const match = block.match(re);
  return match ? match[1] : "";
}

describe("mobile view-bar CSS", () => {
  const css = readFileSync(resolve(process.cwd(), "src/style.css"), "utf8");
  const mobileBlock = extractMediaBlock(css, "@media (max-width: 768px) {");

  it("keeps .view-bar on one scrollable line constrained within the viewport", () => {
    const viewBarRule = extractRule(mobileBlock, ".view-bar");
    expect(viewBarRule).toMatch(/max-width\s*:\s*calc\(100%\s*-\s*16px\)/);
    expect(viewBarRule).toMatch(/overflow-x\s*:\s*auto/);
    expect(viewBarRule).not.toMatch(/flex-wrap\s*:\s*wrap/);
  });

  it("prevents .view-pill buttons from shrinking or wrapping on mobile", () => {
    const pillRule = extractRule(mobileBlock, ".view-pill");
    expect(pillRule).toMatch(/flex-shrink\s*:\s*0/);
    expect(pillRule).toMatch(/white-space\s*:\s*nowrap/);
  });

  it("keeps .export-dock on one scrollable line without vertical button stacking", () => {
    const dockRule = extractRule(mobileBlock, ".export-dock");
    expect(dockRule).toMatch(/max-width\s*:\s*calc\(100%\s*-\s*16px\)/);
    expect(dockRule).toMatch(/overflow-x\s*:\s*auto/);
    expect(mobileBlock).not.toMatch(/\.export-dock button[^{]*\{[^}]*flex-direction\s*:\s*column/);
  });

  it("keeps .btn-ico visible inside primary buttons", () => {
    expect(css).toMatch(/button\.primary\s+\.btn-ico\s*\{[^}]*color\s*:\s*(currentColor|#fff)/);
  });
});
