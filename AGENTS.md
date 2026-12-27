# Agent Guidelines — Casesmith

## Workflow (TDD)

Follow Red -> Green -> Refactor for features, behavior changes, and bug fixes:

1. **Red**: write a failing test reproducing the bug or specifying the behavior, and confirm it fails.
2. **Green**: write the minimum code to pass.
3. **Refactor**: remove duplication or awkward branches while tests stay green (extract before adding a special case inside a generic function).

### Required Proof by Change Type

- **Geometry / CSG**: assert volume, collision (`intersect().volume() < 0.01`), and `solid.status() === "NoError"`.
- **Parser / importer**: test valid input and invalid input (`CadError`).
- **Project command (`projectStore.ts`)**: test both `undo` and `redo`.
- **UI change**: add/update a DOM test (`tests/uiBoot.test.ts` / panel tests). Add a Playwright test in `e2e/` when changing or fixing multi-step interactive 3D/viewport flows.
- **WASM / Manifold**: free temporaries with `safeDelete()` in `try/finally` (check `tests/wasm-soak.test.ts` on heavy CSG paths).

## Verification

Before finishing any code change, run the full check suite (matches CI):

```bash
docker exec casesmith-app-1 npm run verify
# Standalone fallback (no local Node required):
# docker compose run --rm test npm run verify
```

`npm run verify` runs `check:cycles`, `lint` (`--max-warnings=0`), `format:check`, `tsc --noEmit && vite build`, `vitest run tests` (which includes `tests/integration/`), and `knip`. Run `npm run format` first if `format:check` fails.

## Automated Guards (do not loosen)

Enforced by `eslint.config.js` (`error`, not warnings):

- `src/cad/**/*.ts` must never import `src/ui/`.
- No floating promises in `src/**/*.ts`.
- `max-lines`: 500 effective lines (`skipBlankLines`, `skipComments`); `locales/` exempt.
- `max-params`: 7.
- `complexity`: 15.
- No manual `actions.rebuild3D` / `actions.recomputeProposals` calls in UI (`no-restricted-syntax`).
- No runtime circular imports (`scripts/check-cycles.mjs`).

- **Proactive split threshold (~400 effective lines)**: before adding a new responsibility to a file already over ~400 lines, extract a cohesive, domain-named module first — never wait until the 500-line error forces a last-minute split.
- **No grab-bag growth**: never create `*Helpers.ts`, `*Utils.ts`, or `*Extra*.ts` files, and do not add new responsibilities to existing ones (`lidHelpers.ts`, `sceneHelpers.ts`, `boxExtraBindings.ts`).
- Fix guard failures in code; do not widen rules or allowlists without asking.

## Architecture & Invariants

### 1. Layer Boundaries

- `src/cad/` — pure, DOM-free, I/O-free domain logic (`project/`, `pcb/`, `enclosure/`, `importers/`, `cadWorker.ts`). Inject external loaders (e.g. fonts) instead of calling `fetch()` or reading `import.meta.env` / `process.env.VITEST` inside `src/cad/`.
- `src/ui/` — runtime state (`state.ts`), sidebar panels (`panels/`), Three.js viewport/tools (`viewport/`), file modals (`io/`). Route cross-module UI callbacks through `src/ui/actions.ts`.
- `src/main.ts` — composition root wiring `ProjectStore`, `SceneManager`, viewport tools, panels, undo/redo, and `.casesmith.json` I/O.

### 2. Unidirectional Data Pipeline

- All serializable, undoable settings live in `projectStore` (`state.doc: ProjectSnapshot`, deeply frozen). `ProjectStore.dispatch` enforces `normalizeProjectLid`.
- UI only dispatches; `doc` changes rebuild via `projectStore.subscribe`, tool changes via `onToolChange`.
- Named commands only: define `ProjectCommand` builders in `src/cad/project/projectStore.ts` and dispatch via `dispatchProject(...)` from `src/ui/state.ts`. No inline `{ label, reduce }` objects in `src/ui/`.
- New box options go in `src/cad/enclosure/enclosureOptionDefaults.ts`; bind pure boolean toggles via `data-opt` in `index.html`.
- Pipeline: `state.doc` -> `buildProposalFromConfig` -> `applyProposal` -> `cadWorkerClient.requestBuild` -> `SceneManager`.

### 3. 3D Tool State Machine (`state.tool`)

- Mutually exclusive discriminated union in `src/ui/state.ts`: `idle | placing | movingPcb | movingRib | measuring`.
- Never add parallel boolean/nullable tool flags. Transition via nominal helpers (`enterPlacingTool`, `updatePlacingItem`, `rotateToolPlacement`, `enterMovingPcbTool`, `enterMovingRibTool`, `enterMeasureTool`, `cancelActiveTool`) and clean up visuals in `onToolChange`.
- Relocating an existing cutout/port detaches it via `editing.backup` and restores it on cancel or tool switch.

### 4. Coordinate Frames & Exploded Lid

- Origin `(0, 0, 0)` is the outer front-left-bottom corner (`+X` right, `+Y` back, `+Z` up).
- In exploded/slide preview, the lid is shifted by `sceneManager.getLidVisualOffset()` (X/Y) and `placement.getLidTopWorldZ()` (Z). Subtract it on raycast hits, add it back on highlights/guides.

## Scope & Maintenance

- Stay strictly within the requested scope: no unrelated audits, refactors, or follow-up work. If already handled, explain instead of editing.
- Prefer the smallest change; no new dependencies, tooling, or major upgrades without a concrete benefit.
- During development, run only the targeted test file; run `npm run verify` once before finishing.
- Test real bugs and behavior changes; never weaken or delete existing tests to pass.

## Conventions & End-of-Task

- Code, comments, JSDoc, and test descriptions in **English**; keep TypeScript `strict: true` (no `any`).
- Reuse existing helpers (`git grep` / codegraph) before creating new ones; avoid new grab-bag `utils`/`helpers` files.
- End every code task with a short **Structure check** (any smells or workarounds) and a ready-to-copy conventional commit message.
- If `src/ui/viewport/` changed, cite the `e2e/` spec added (or explain why none applies).
