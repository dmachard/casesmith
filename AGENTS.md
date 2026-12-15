# Agent Guidelines — Casesmith

## Strict TDD Workflow (Red -> Green -> Refactor)

Follow Test-Driven Development for every new feature, behavior change, or bug fix:

1. **Red**: Write a failing unit or integration test first that specifies the expected behavior (or reproduces the bug). Run the test and confirm it fails for the expected reason.
2. **Green**: Write the minimum production code needed to make the test pass.
3. **Refactor**: Clean up duplication or structure while keeping all tests green.

Never write production logic for a new behavior or bug fix without a failing test first (pure refactors or comments/docs changes exempt, though existing tests must still pass before and after).

### Required Proof by Change Type

- **Geometric / CSG bug or feature**: assert volume, collision (`intersect().volume() < 0.01`), and `solid.status() === "NoError"`.
- **UI change**: add/update a DOM test (`tests/uiBoot.test.ts` / panel tests) or Playwright test (`e2e/`).
- **Parser / importer**: test both valid input and malformed/invalid input (`CadError`).
- **Project command (`ProjectStore`)**: test both `undo` and `redo`.
- **WASM / Manifold path**: wrap temporaries in `try/finally` with `safeDelete()` (and verify with `tests/wasm-soak.test.ts` on heavy CSG paths).

## Mandatory Verification After Every Code Change

Before finishing any task that modifies code (`src/`, `tests/`, `index.html`, config files, docs), **always** run lint, formatting check, type-checking, and the full unit + integration test suite (matching `.github/workflows/ci.yml`):

```bash
# Preferred when the dev container is already running (fast)
docker exec casesmith-app-1 npm run verify

# Or standalone via Docker Compose (no local Node required)
docker compose run --rm test
docker compose run --rm test-integration
```

- `npm test` runs all Vitest unit tests and `tests/integration/` tests together.
- Do not consider a code change complete if `tsc --noEmit` or any unit/integration test fails.

## Codebase Conventions

- **Language**: Write code comments, JSDoc, and test descriptions in **English**.
- **Strict TypeScript**: Keep `strict: true` clean; avoid `any`.
- **Manifold WASM Memory**: Always free intermediate `Manifold` / `CrossSection` objects with `.delete()` / `safeDelete()` inside `try/finally` blocks.
- **Architecture**: Keep pure CAD geometry in `src/cad/` (DOM-free and testable in Node) and browser/UI code in `src/ui/` and `src/main.ts`.

## Architecture & Core Invariants

### 1. Layer Boundaries

- `src/cad/` — Pure, DOM-free domain logic (`project/`, `pcb/`, `enclosure/`, `importers/`, `cadWorker.ts`). Never import `src/ui/` or browser globals here.
- `src/ui/` — Runtime state (`state.ts`), sidebar panels (`panels/`), Three.js viewport/tools (`viewport/`), and file modals (`io/`). Cross-module UI callbacks go through `src/ui/actions.ts` to prevent circular imports.
- `src/main.ts` — Composition root wiring `ProjectStore`, `SceneManager`, viewport tools, panels, undo/redo shortcuts, and `.casesmith.json` I/O.

### 2. Unidirectional Data & Mutation Pipeline

- **Single Persistent Truth**: All serializable, undoable document settings live in `projectStore` (`state.doc: ProjectSnapshot`, deeply frozen). `ProjectStore.dispatch` automatically enforces `normalizeProjectLid`.
- **Named Commands Only**: Never write inline `{ label, reduce }` objects in UI modules. Define pure `ProjectCommand` builders in `src/cad/project/projectStore.ts` and dispatch them through `actions.dispatchProject(...)`.
- **Model -> Mesh Pipeline**:
  `ProjectStore (state.doc)` -> `buildProposalFromConfig(doc)` -> `applyProposal` (applies `autoElementEdits` + `customHoles` onto `state.model: EnclosureModel` and `state.activePlacements`) -> `cadWorkerClient.requestBuild` (coalesces rapid edits, recovers from WASM worker crashes) -> `SceneManager` (Three.js meshes & STL export).

### 3. 3D Tool State Machine (`state.tool`)

- Interactive 3D modes are mutually exclusive and represented by a single discriminated union `ToolState` in `src/ui/state.ts`: `idle | placing | movingPcb | movingRib | measuring`.
- Never add parallel boolean/nullable tool flags to `state`. Transition exclusively via nominal helpers (`enterPlacingTool`, `updatePlacingItem`, `rotateToolPlacement`, `enterMovingPcbTool`, `enterMovingRibTool`, `enterMeasureTool`, `cancelActiveTool`) and clean up tool visuals in `onToolChange` subscribers.
- Relocating an existing custom cutout or automatic port temporarily detaches it via `PlacingEditSource` (`editing.backup`) and automatically restores it if the user cancels or switches to another 3D tool.

### 4. Coordinate Frames & Exploded Lid Offset

- Enclosure world origin `(0, 0, 0)` is the outer front-left-bottom corner (`+X` right/width, `+Y` back/depth, `+Z` up/height).
- In exploded or slide-lid preview, the lid mesh is visually shifted by `sceneManager.getLidVisualOffset()` in `X/Y` and `placement.getLidTopWorldZ()` in `Z`. Always subtract `getLidVisualOffset()` when mapping a 3D lid raycast hit to `EnclosureFeature` coordinates, and add it back when rendering 3D highlights or dimension guides on the lid.

### 5. Incremental Splitting of Large Modules

- When modifying a large monolithic module (`enclosure.ts`, `enclosureLid.ts`, `enclosureElements.ts`, `project.ts`, `viewportInteractions.ts`), extract the touched subsystem into a focused file (keeping re-exports in the original file) instead of growing the monolith or doing a risky global rewrite.
