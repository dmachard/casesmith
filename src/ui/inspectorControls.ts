/** Shared DOM builders for sidebar inspector rows and action buttons. */

function makeFlexRow(): HTMLDivElement {
  const row = document.createElement("div");
  row.style.display = "flex";
  row.style.alignItems = "center";
  row.style.gap = "6px";
  return row;
}

function makeHintSpan(text: string): HTMLSpanElement {
  const span = document.createElement("span");
  span.className = "hint";
  span.textContent = text;
  return span;
}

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

function makeRotate90Btn(onClick: () => void): HTMLButtonElement {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "small";
  btn.style.marginLeft = "auto";
  btn.textContent = "↻ 90°";
  btn.addEventListener("click", onClick);
  return btn;
}

function parseClamped(raw: string, fallback: number, min: number, max: number): number {
  const parsed = Number(raw);
  const base = Number.isFinite(parsed) && parsed !== 0 ? parsed : fallback;
  return Math.max(min, Math.min(max, base));
}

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

export function createInspectorDeleteBtn(label: string, onClick: () => void): HTMLButtonElement {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "pcb-del-btn";
  btn.textContent = label;
  btn.addEventListener("click", onClick);
  return btn;
}
