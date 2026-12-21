/** Syncs the mobile 3D view-menu toggle button visibility with `#view-bar`. */
export function syncViewMenuVisibility(visible: boolean): void {
  const btn = document.getElementById("view-menu-btn");
  if (!btn) return;
  btn.style.display = visible ? "" : "none";
  if (!visible) {
    const viewBar = document.getElementById("view-bar");
    viewBar?.classList.remove("mobile-open");
    btn.setAttribute("aria-expanded", "false");
  }
}

/**
 * Wires the collapsed mobile header menu (`⋯`) and 3D viewport view menu (`View`).
 * Both remain invisible on desktop via CSS; the underlying buttons keep their IDs.
 */
export function initMobileMenus(): void {
  const moreBtn = document.getElementById("header-more-btn");
  const headerMenu = document.getElementById("header-menu");
  const viewBtn = document.getElementById("view-menu-btn");
  const viewBar = document.getElementById("view-bar");

  const setHeaderOpen = (open: boolean) => {
    if (!moreBtn || !headerMenu) return;
    headerMenu.classList.toggle("open", open);
    moreBtn.classList.toggle("open", open);
    moreBtn.setAttribute("aria-expanded", String(open));
  };

  const setViewOpen = (open: boolean) => {
    if (!viewBtn || !viewBar) return;
    viewBar.classList.toggle("mobile-open", open);
    viewBtn.classList.toggle("open", open);
    viewBtn.setAttribute("aria-expanded", String(open));
  };

  if (moreBtn && headerMenu) {
    moreBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      const next = !headerMenu.classList.contains("open");
      setHeaderOpen(next);
      if (next) setViewOpen(false);
    });
    for (const id of ["open-project", "save-project", "samples-btn", "github-link"]) {
      document.getElementById(id)?.addEventListener("click", () => setHeaderOpen(false));
    }
  }

  if (viewBtn && viewBar) {
    viewBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      const next = !viewBar.classList.contains("mobile-open");
      setViewOpen(next);
      if (next) setHeaderOpen(false);
    });
  }

  window.addEventListener("click", (e) => {
    const target = e.target as Node | null;
    if (headerMenu?.classList.contains("open") && target && !headerMenu.contains(target) && target !== moreBtn) {
      setHeaderOpen(false);
    }
    if (viewBar?.classList.contains("mobile-open") && target && !viewBar.contains(target) && target !== viewBtn) {
      setViewOpen(false);
    }
  });

  window.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    setHeaderOpen(false);
    setViewOpen(false);
  });
}
