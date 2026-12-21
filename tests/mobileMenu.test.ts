// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { readBundledCss } from "./helpers/readCss";
import { initMobileMenus } from "../src/ui/mobileMenus";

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
  const re = new RegExp(`(?:^|\\n)\\s*${escaped}\\s*\\{([^}]*)\\}`);
  const match = block.match(re);
  return match ? match[1] : "";
}

describe("mobile menus CSS", () => {
  const css = readBundledCss();
  const tabletBlock = extractMediaBlock(css, "@media (max-width: 860px) {");
  const mobileBlock = extractMediaBlock(css, "@media (max-width: 768px) {");
  const phoneBlock = extractMediaBlock(css, "@media (max-width: 520px) {");

  it("keeps .brand-tagline visible as a compact subtitle stacked under the brand name on narrow viewports", () => {
    const taglineRule = extractRule(tabletBlock, ".brand-tagline");
    expect(taglineRule).toMatch(/display\s*:\s*block/);
    expect(taglineRule).toMatch(/text-overflow\s*:\s*ellipsis/);
    expect(taglineRule).toMatch(/line-height\s*:\s*1\.35/);
    expect(extractRule(tabletBlock, ".brand-text")).toMatch(/flex-direction\s*:\s*column/);
  });

  it("hides .header-more-btn on desktop with higher specificity than .hdr-btn", () => {
    expect(css).toMatch(/\.hdr-btn\.header-more-btn\s*\{[^}]*display\s*:\s*none/);
  });

  it("keeps header on one line and collapses .header-menu behind .header-more-btn on phones", () => {
    const headerRule = extractRule(phoneBlock, "header");
    expect(headerRule).toMatch(/flex-wrap\s*:\s*nowrap/);
    const actionsRule = extractRule(phoneBlock, ".header-actions");
    expect(actionsRule).toMatch(/flex-wrap\s*:\s*nowrap/);
    expect(extractRule(phoneBlock, ".hdr-btn.header-more-btn")).toMatch(/display\s*:\s*inline-flex/);
    expect(extractRule(phoneBlock, ".header-menu")).toMatch(/display\s*:\s*none/);
    expect(extractRule(phoneBlock, ".header-menu.open")).toMatch(/display\s*:\s*flex/);
  });

  it("collapses #view-bar behind .view-menu-btn on mobile", () => {
    expect(extractRule(mobileBlock, ".view-menu-btn")).toMatch(/display\s*:\s*inline-flex/);
    expect(extractRule(mobileBlock, "#view-bar:not(.mobile-open)")).toMatch(/display\s*:\s*none/);
    expect(extractRule(mobileBlock, "#view-bar.mobile-open")).toMatch(/display\s*:\s*flex/);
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

  it("compacts .export-dock and hides #metrics on narrow phone screens", () => {
    expect(extractRule(phoneBlock, ".export-dock #metrics")).toMatch(/display\s*:\s*none/);
    expect(extractRule(phoneBlock, ".export-dock")).toMatch(/padding\s*:\s*3px\s+4px/);
  });

  it("keeps .btn-ico visible inside primary buttons", () => {
    expect(css).toMatch(/button\.primary\s+\.btn-ico\s*\{[^}]*color\s*:\s*(currentColor|#fff)/);
  });
});

describe("mobile menus DOM interaction", () => {
  it("toggles header menu and 3D view menu open/closed and closes on Escape", () => {
    document.body.innerHTML = `
      <header>
        <div class="header-actions">
          <div id="header-menu" class="header-menu">
            <button id="open-project" type="button">Open</button>
            <button id="save-project" type="button">Save</button>
            <button id="samples-btn" type="button">Samples</button>
            <a id="github-link" href="#">GitHub</a>
          </div>
          <button id="header-more-btn" type="button" aria-expanded="false">⋯</button>
        </div>
      </header>
      <div id="pane-3d">
        <button id="view-menu-btn" type="button" aria-expanded="false">View</button>
        <div id="view-bar" class="view-bar"></div>
      </div>
    `;

    initMobileMenus();

    const moreBtn = document.getElementById("header-more-btn")!;
    const headerMenu = document.getElementById("header-menu")!;
    const viewBtn = document.getElementById("view-menu-btn")!;
    const viewBar = document.getElementById("view-bar")!;

    moreBtn.click();
    expect(headerMenu.classList.contains("open")).toBe(true);
    expect(moreBtn.getAttribute("aria-expanded")).toBe("true");

    document.getElementById("open-project")!.click();
    expect(headerMenu.classList.contains("open")).toBe(false);
    expect(moreBtn.getAttribute("aria-expanded")).toBe("false");

    moreBtn.click();
    viewBtn.click();
    expect(viewBar.classList.contains("mobile-open")).toBe(true);
    expect(viewBtn.getAttribute("aria-expanded")).toBe("true");
    expect(headerMenu.classList.contains("open")).toBe(false);

    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(viewBar.classList.contains("mobile-open")).toBe(false);
    expect(viewBtn.getAttribute("aria-expanded")).toBe("false");
  });
});
