type FakeListener = (event: unknown) => unknown;

export class FakeClassList {
  private readonly values = new Set<string>();

  add(...classes: string[]): void {
    for (const className of classes) this.values.add(className);
  }

  remove(...classes: string[]): void {
    for (const className of classes) this.values.delete(className);
  }

  toggle(className: string, force?: boolean): boolean {
    const shouldAdd = force ?? !this.values.has(className);
    if (shouldAdd) this.values.add(className);
    else this.values.delete(className);
    return shouldAdd;
  }

  contains(className: string): boolean {
    return this.values.has(className);
  }
}

export class FakeElement {
  id = "";
  tagName: string;
  className = "";
  classList = new FakeClassList();
  style: Record<string, string> = {};
  dataset: Record<string, string> = {};
  attributes = new Map<string, string>();
  textContent = "";
  value = "";
  title = "";
  type = "";
  placeholder = "";
  disabled = false;
  checked = false;
  width = 400;
  height = 200;
  clientWidth = 800;
  clientHeight = 600;
  files: { name: string; type?: string; text: () => Promise<string> }[] | null = null;
  children: FakeElement[] = [];
  parentElement: FakeElement | null = null;
  private markup = "";
  private readonly listeners = new Map<string, FakeListener[]>();

  constructor(tag = "div") {
    this.tagName = tag.toUpperCase();
  }

  get innerHTML(): string {
    return this.markup;
  }

  set innerHTML(value: string) {
    this.markup = value;
    if (value === "") this.replaceChildren();
  }

  appendChild(child: FakeElement): FakeElement {
    child.parentElement?.removeChild(child);
    child.parentElement = this;
    this.children.push(child);
    return child;
  }

  append(...children: FakeElement[]): void {
    for (const child of children) this.appendChild(child);
  }

  removeChild(child: FakeElement): FakeElement {
    this.children = this.children.filter((candidate) => candidate !== child);
    child.parentElement = null;
    return child;
  }

  replaceChildren(...children: FakeElement[]): void {
    for (const child of this.children) child.parentElement = null;
    this.children = [];
    this.append(...children);
  }

  remove(): void {
    this.parentElement?.removeChild(this);
  }

  addEventListener(type: string, listener: FakeListener): void {
    const listeners = this.listeners.get(type) ?? [];
    listeners.push(listener);
    this.listeners.set(type, listeners);
  }

  removeEventListener(type: string, listener: FakeListener): void {
    const listeners = this.listeners.get(type);
    if (listeners)
      this.listeners.set(
        type,
        listeners.filter((candidate) => candidate !== listener),
      );
  }

  dispatchEvent(type: string, payload: Record<string, unknown> = {}): void {
    const event = {
      type,
      target: this,
      stopPropagation() {},
      preventDefault() {},
      ...payload,
    };
    for (const listener of this.listeners.get(type) ?? []) listener(event);
  }

  async dispatch(type: string): Promise<void> {
    const event = { type, target: this, stopPropagation() {}, preventDefault() {} };
    await Promise.all((this.listeners.get(type) ?? []).map((listener) => listener(event)));
  }

  click(): void {
    this.dispatchEvent("click");
  }

  focus(): void {}

  blur(): void {}

  setPointerCapture(): void {}

  releasePointerCapture(): void {}

  getBoundingClientRect(): DOMRect {
    return { left: 0, top: 0, width: 800, height: 600, right: 800, bottom: 600 } as DOMRect;
  }

  getContext(): Record<string, (...args: number[]) => void> {
    return {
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
    };
  }

  getAttributeNames(): string[] {
    return [...this.attributes.keys()];
  }

  getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null;
  }

  querySelector(selector: string): FakeElement | null {
    return this.querySelectorAll(selector)[0] ?? null;
  }

  querySelectorAll(selector: string): FakeElement[] {
    return findMatches(collectDescendants(this), selector);
  }
}

interface InstallFakeDomOptions {
  html?: string;
  createMissingElements?: boolean;
}

interface FakeDomInstallation {
  byId: Map<string, FakeElement>;
  getElementById(id: string): FakeElement | null;
  fakeDocument: {
    body: FakeElement;
    documentElement: FakeElement | null;
    activeElement: null;
    getElementById(id: string): FakeElement | null;
    createElement(tag: string): FakeElement;
    querySelectorAll(selector: string): FakeElement[];
    querySelector(selector: string): FakeElement | null;
  };
  fakeWindow: {
    devicePixelRatio: number;
    addEventListener(type: string, listener: FakeListener): void;
    removeEventListener(type: string, listener: FakeListener): void;
    dispatchEvent(type: string, payload?: Record<string, unknown>): void;
  };
  pendingAnimationFrames(): number;
  flushAnimationFrames(): void;
}

type LazyFakeDomInstallation = Omit<FakeDomInstallation, "getElementById" | "fakeDocument"> & {
  getElementById(id: string): FakeElement;
  fakeDocument: Omit<FakeDomInstallation["fakeDocument"], "getElementById"> & {
    getElementById(id: string): FakeElement;
  };
};

export function installFakeDom(): LazyFakeDomInstallation;
export function installFakeDom(options: { html: string; createMissingElements?: false }): FakeDomInstallation;
export function installFakeDom(options: InstallFakeDomOptions): FakeDomInstallation;
export function installFakeDom(options: InstallFakeDomOptions = {}): FakeDomInstallation {
  const { html, createMissingElements = html === undefined } = options;
  const byId = new Map<string, FakeElement>();
  const allElements: FakeElement[] = [];
  const tagStack: FakeElement[] = [];
  const voidTags = new Set([
    "AREA",
    "BASE",
    "BR",
    "COL",
    "EMBED",
    "HR",
    "IMG",
    "INPUT",
    "LINK",
    "META",
    "PARAM",
    "SOURCE",
    "TRACK",
    "WBR",
  ]);

  if (html !== undefined) {
    const tagRe = /<\/?([a-zA-Z0-9-]+)([^>]*)>/g;
    for (const match of html.matchAll(tagRe)) {
      const rawTag = match[0];
      const [, tag, attrs] = match;
      if (rawTag.startsWith("</")) {
        const closeIdx = tagStack.map((element) => element.tagName).lastIndexOf(tag.toUpperCase());
        if (closeIdx >= 0) tagStack.length = closeIdx;
        continue;
      }

      const element = new FakeElement(tag);
      tagStack[tagStack.length - 1]?.appendChild(element);
      const idMatch = attrs.match(/\bid="([^"]+)"/);
      if (idMatch) {
        element.id = idMatch[1];
        byId.set(element.id, element);
      }
      for (const [, name, value = ""] of attrs.matchAll(/\b([a-zA-Z_:][a-zA-Z0-9_:.-]*)(?:="([^"]*)")?/g)) {
        element.attributes.set(name, value);
      }
      const classMatch = attrs.match(/\bclass="([^"]+)"/);
      if (classMatch) {
        element.className = classMatch[1];
        element.classList.add(...classMatch[1].split(/\s+/).filter(Boolean));
      }
      const valueMatch = attrs.match(/\bvalue="([^"]+)"/);
      if (valueMatch) element.value = valueMatch[1];
      for (const [, name, value] of attrs.matchAll(/\bdata-([a-z0-9-]+)="([^"]*)"/g)) {
        element.dataset[name.replace(/-([a-z0-9])/g, (_, ch: string) => ch.toUpperCase())] = value;
      }
      allElements.push(element);
      if (!voidTags.has(element.tagName) && !rawTag.endsWith("/>")) tagStack.push(element);
    }
  }

  const body = allElements.find((element) => element.tagName === "BODY") ?? new FakeElement("body");
  if (!allElements.includes(body)) allElements.push(body);
  const documentListeners = new Map<string, FakeListener[]>();
  const animationFrames = new Map<number, FrameRequestCallback>();
  let nextAnimationFrameId = 1;

  const getElementById = (id: string): FakeElement | null => {
    const existing = byId.get(id);
    if (existing || !createMissingElements) return existing ?? null;
    const element = new FakeElement();
    element.id = id;
    byId.set(id, element);
    allElements.push(element);
    return element;
  };

  const fakeDocument = {
    body,
    documentElement: allElements.find((element) => element.tagName === "HTML") ?? null,
    activeElement: null,
    getElementById,
    createElement(tag: string) {
      const element = new FakeElement(tag);
      allElements.push(element);
      return element;
    },
    querySelectorAll(selector: string) {
      return findMatches(
        allElements.filter((element) => isConnectedToBody(element, body)),
        selector,
      );
    },
    querySelector(selector: string) {
      return this.querySelectorAll(selector)[0] ?? null;
    },
    addEventListener(type: string, listener: FakeListener) {
      const listeners = documentListeners.get(type) ?? [];
      listeners.push(listener);
      documentListeners.set(type, listeners);
    },
    removeEventListener(type: string, listener: FakeListener) {
      const listeners = documentListeners.get(type);
      if (listeners)
        documentListeners.set(
          type,
          listeners.filter((candidate) => candidate !== listener),
        );
    },
  };

  const fakeWindow = {
    devicePixelRatio: 1,
    addEventListener(type: string, listener: FakeListener) {
      const listeners = documentListeners.get(type) ?? [];
      listeners.push(listener);
      documentListeners.set(type, listeners);
    },
    removeEventListener(type: string, listener: FakeListener) {
      const listeners = documentListeners.get(type);
      if (listeners)
        documentListeners.set(
          type,
          listeners.filter((candidate) => candidate !== listener),
        );
    },
    dispatchEvent(type: string, payload: Record<string, unknown> = {}) {
      const event = { type, target: body, stopPropagation() {}, preventDefault() {}, ...payload };
      for (const listener of documentListeners.get(type) ?? []) listener(event);
    },
  };

  Object.assign(globalThis, {
    document: fakeDocument,
    window: fakeWindow,
    requestAnimationFrame: (callback: FrameRequestCallback) => {
      const id = nextAnimationFrameId++;
      animationFrames.set(id, callback);
      return id;
    },
    cancelAnimationFrame: (id: number) => animationFrames.delete(id),
    HTMLElement: FakeElement,
    HTMLButtonElement: FakeElement,
    HTMLInputElement: FakeElement,
    ResizeObserver: class {
      observe() {}
      disconnect() {}
    },
  });

  return {
    byId,
    getElementById,
    fakeDocument,
    fakeWindow,
    pendingAnimationFrames: () => animationFrames.size,
    flushAnimationFrames: () => {
      const pendingFrames = [...animationFrames.values()];
      animationFrames.clear();
      for (const callback of pendingFrames) callback(0);
    },
  };
}

function collectDescendants(element: FakeElement): FakeElement[] {
  return element.children.flatMap((child) => [child, ...collectDescendants(child)]);
}

function isConnectedToBody(element: FakeElement, body: FakeElement): boolean {
  let current: FakeElement | null = element;
  while (current) {
    if (current === body) return true;
    current = current.parentElement;
  }
  return false;
}

function matchesSimpleSelector(element: FakeElement, selector: string): boolean {
  if (selector === "*") return true;
  const tagMatch = selector.match(/^[a-zA-Z][a-zA-Z0-9-]*/);
  if (tagMatch && element.tagName !== tagMatch[0].toUpperCase()) return false;
  for (const [, id] of selector.matchAll(/#([a-zA-Z0-9_-]+)/g)) {
    if (element.id !== id) return false;
  }
  for (const [, className] of selector.matchAll(/\.([a-zA-Z0-9_-]+)/g)) {
    if (!element.classList.contains(className)) return false;
  }
  for (const [, name, expected] of selector.matchAll(/\[([a-zA-Z0-9_-]+)(?:=["']?([^"'\]]+)["']?)?\]/g)) {
    const actual = name.startsWith("data-")
      ? element.dataset[name.slice(5).replace(/-([a-z0-9])/g, (_, ch: string) => ch.toUpperCase())]
      : element.attributes.get(name);
    if (actual === undefined || (expected !== undefined && actual !== expected)) return false;
  }
  return Boolean(tagMatch || /[#.[\]]/.test(selector));
}

function matchesSelector(element: FakeElement, selector: string): boolean {
  const parts = selector.trim().split(/\s+/);
  if (!matchesSimpleSelector(element, parts[parts.length - 1])) return false;
  let ancestor = element.parentElement;
  for (let i = parts.length - 2; i >= 0; i--) {
    while (ancestor && !matchesSimpleSelector(ancestor, parts[i])) ancestor = ancestor.parentElement;
    if (!ancestor) return false;
    ancestor = ancestor.parentElement;
  }
  return true;
}

function findMatches(elements: FakeElement[], selector: string): FakeElement[] {
  const selectors = selector.split(",").map((part) => part.trim());
  return elements.filter((element) => selectors.some((part) => matchesSelector(element, part)));
}
