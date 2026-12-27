/** Appends a hover-revealed action button bar (move, edit, delete) to a sidebar list row. */
export function attachRowHoverActions(
  row: HTMLElement,
  actions: { icon: string; title: string; del?: boolean; onClick: () => void }[],
): void {
  if (actions.length === 0) return;
  const bar = document.createElement("div");
  bar.className = "row-hover-actions";
  for (const act of actions) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = act.del ? "row-hover-btn del" : "row-hover-btn";
    btn.title = act.title;
    btn.textContent = act.icon;
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      act.onClick();
    });
    bar.appendChild(btn);
  }
  row.appendChild(bar);
}
