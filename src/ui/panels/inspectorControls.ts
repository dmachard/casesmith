/** Shared DOM builders for sidebar inspector rows and action buttons. */

/** Creates a horizontal flex container for a single inspector control line. */
function makeFlexRow(): HTMLDivElement {
  const row = document.createElement("div");
  row.style.display = "flex";
  row.style.alignItems = "center";
  row.style.gap = "6px";
  return row;
}

/** Creates a muted inline `<span class="hint">` label or unit suffix. */
function makeHintSpan(text: string): HTMLSpanElement {
  const span = document.createElement("span");
  span.className = "hint";
  span.textContent = text;
  return span;
}

/** Creates a centered numeric `<input type="number">` with fixed pixel width and bounds attributes. */
function makeNumberInput(value: number, min: number, max: number, step: number, widthPx: number): HTMLInputElement {
  const input = document.createElement("input");
  input.type = "number";
  input.min = String(min);
  input.max = String(max);
  input.step = String(step);
  input.value = String(value);
  input.style.width = `${widthPx}px`;
  input.style.textAlign = "center";
  return input;
}

/** Creates a right-aligned `↻ 90°` quick-rotation button. */
function makeRotate90Btn(onClick: () => void): HTMLButtonElement {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "small";
  btn.style.marginLeft = "auto";
  btn.textContent = "↻ 90°";
  btn.addEventListener("click", onClick);
  return btn;
}

/** Parses a numeric input string, falling back to `fallback` when empty/zero/NaN, and clamps to `[min, max]`. */
function parseClamped(raw: string, fallback: number, min: number, max: number): number {
  const parsed = Number(raw);
  const base = Number.isFinite(parsed) && parsed !== 0 ? parsed : fallback;
  return Math.max(min, Math.min(max, base));
}

/**
 * Builds a single scalar millimeter input row (`<label> <input> mm [↻ 90°]`)
 * that clamps user edits to `[min, max]` on `change`.
 */
export function createScalarMmRow(opts: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  inputMin?: number;
  inputMax?: number;
  widthPx?: number;
  onChange: (next: number) => void;
  onRotate?: () => void;
}): HTMLDivElement {
  const row = makeFlexRow();
  row.appendChild(makeHintSpan(opts.label));
  const input = makeNumberInput(
    opts.value,
    opts.inputMin ?? opts.min,
    opts.inputMax ?? opts.max,
    opts.step,
    opts.widthPx ?? 58,
  );
  input.addEventListener("change", () => {
    opts.onChange(parseClamped(input.value, opts.value, opts.min, opts.max));
  });
  row.append(input, makeHintSpan("mm"));
  if (opts.onRotate) row.appendChild(makeRotate90Btn(opts.onRotate));
  return row;
}

/**
 * Builds a 2D rectangular/slot dimension row (`<width> × <height> ↻ 90°`)
 * that clamps both axes to `[min, max]` and swaps width/height when rotated.
 */
export function createRectDimRow(opts: {
  width: number;
  height: number;
  min: number;
  max: number;
  step: number;
  onChange: (width: number, height: number) => void;
}): HTMLDivElement {
  const row = makeFlexRow();
  const wInp = makeNumberInput(opts.width, opts.min, opts.max, opts.step, 54);
  const hInp = makeNumberInput(opts.height, opts.min, opts.max, opts.step, 54);
  const commit = () => {
    const w = parseClamped(wInp.value, opts.width, opts.min, opts.max);
    const h = parseClamped(hInp.value, opts.height, opts.min, opts.max);
    opts.onChange(w, h);
  };
  wInp.addEventListener("change", commit);
  hInp.addEventListener("change", commit);
  row.append(
    wInp,
    makeHintSpan("×"),
    hInp,
    makeRotate90Btn(() => opts.onChange(opts.height, opts.width)),
  );
  return row;
}

/** Builds an inspector "Move in 3D" toggle/action button, highlighted with `.primary` while active. */
export function createInspectorMoveBtn(label: string, onClick: () => void, active = false): HTMLButtonElement {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = active ? "primary" : "";
  btn.style.padding = "6px 8px";
  btn.style.fontSize = "11.5px";
  btn.textContent = label;
  btn.addEventListener("click", onClick);
  return btn;
}

/** Builds a destructive inspector delete/disable button styled with `.pcb-del-btn`. */
export function createInspectorDeleteBtn(label: string, onClick: () => void): HTMLButtonElement {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "pcb-del-btn";
  btn.textContent = label;
  btn.addEventListener("click", onClick);
  return btn;
}

/** Creates a muted `<span class="hint">` used as an empty-list placeholder (text only, never markup). */
export function createListHint(text: string): HTMLSpanElement {
  return makeHintSpan(text);
}

/**
 * Builds a selectable sidebar list row (`.pcb-row`) with a title, a meta line, and trailing `.pcb-tag` badges.
 * Shared by the PCB, enclosure/lid element, and custom cutout lists.
 */
export function createListRow(opts: {
  title: string;
  meta: string;
  tags: readonly string[];
  selected: boolean;
  onClick: () => void;
}): HTMLDivElement {
  const row = document.createElement("div");
  row.className = opts.selected ? "pcb-row selected" : "pcb-row";
  row.addEventListener("click", opts.onClick);

  const name = document.createElement("div");
  name.className = "pcb-name";
  name.textContent = opts.title;
  name.title = opts.title;

  const meta = document.createElement("div");
  meta.className = "pcb-meta";
  meta.textContent = opts.meta;
  for (const tag of opts.tags) {
    const tagEl = document.createElement("span");
    tagEl.className = "pcb-tag";
    tagEl.textContent = tag;
    meta.appendChild(tagEl);
  }

  row.append(name, meta);
  return row;
}
