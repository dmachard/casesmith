import { normalizeProjectLid, type ProjectConfig, type ProjectSnapshot } from "./project";

export interface ProjectCommand {
  label: string;
  reduce: (project: ProjectSnapshot) => ProjectSnapshot;
}

type StoreListener = (project: ProjectSnapshot, canUndo: boolean, canRedo: boolean) => void;

const HISTORY_LIMIT = 100;

function areEqual(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true;
  if (!left || !right || typeof left !== "object" || typeof right !== "object") return false;
  if (Array.isArray(left) !== Array.isArray(right)) return false;
  if (Array.isArray(left) && Array.isArray(right) && left.length !== right.length) return false;

  const leftKeys = Object.keys(left);
  const rightKeys = Object.keys(right);
  return (
    leftKeys.length === rightKeys.length &&
    leftKeys.every(
      (key) =>
        Object.hasOwn(right, key) &&
        areEqual((left as Record<string, unknown>)[key], (right as Record<string, unknown>)[key]),
    )
  );
}

function freezeProject<T>(value: T): T {
  if (value && typeof value === "object") {
    for (const child of Object.values(value)) freezeProject(child);
    if (!Object.isFrozen(value)) Object.freeze(value);
  }
  return value;
}

export class ProjectStore {
  private current: ProjectSnapshot;
  private readonly past: ProjectSnapshot[] = [];
  private readonly future: ProjectSnapshot[] = [];
  private readonly listeners = new Set<StoreListener>();

  constructor(initial: ProjectConfig) {
    this.current = freezeProject(normalizeProjectLid(structuredClone(initial)));
  }

  getSnapshot(): ProjectSnapshot {
    return this.current;
  }

  get canUndo(): boolean {
    return this.past.length > 0;
  }

  get canRedo(): boolean {
    return this.future.length > 0;
  }

  referencesPcb(id: string): boolean {
    const snapshotContainsPcb = (project: ProjectSnapshot) => project.pcbs.some((pcb) => pcb.id === id);
    return (
      snapshotContainsPcb(this.current) || this.past.some(snapshotContainsPcb) || this.future.some(snapshotContainsPcb)
    );
  }

  dispatch(command: ProjectCommand): boolean {
    const next = normalizeProjectLid(command.reduce(this.current));
    if (areEqual(next, this.current)) return false;

    this.past.push(this.current);
    if (this.past.length > HISTORY_LIMIT) this.past.shift();
    this.current = freezeProject(next);
    this.future.length = 0;
    this.notify();
    return true;
  }

  undo(): boolean {
    const previous = this.past.pop();
    if (!previous) return false;

    this.future.push(this.current);
    this.current = previous;
    this.notify();
    return true;
  }

  redo(): boolean {
    const next = this.future.pop();
    if (!next) return false;

    this.past.push(this.current);
    this.current = next;
    this.notify();
    return true;
  }

  replace(project: ProjectConfig): void {
    this.current = freezeProject(normalizeProjectLid(structuredClone(project)));
    this.past.length = 0;
    this.future.length = 0;
    this.notify();
  }

  subscribe(listener: StoreListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify(): void {
    for (const listener of this.listeners) listener(this.current, this.canUndo, this.canRedo);
  }
}
