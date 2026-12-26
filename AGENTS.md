# Agent Guidelines — Casesmith

## Strict TDD Workflow (Red -> Green -> Refactor)

Follow Test-Driven Development for every new feature, behavior change, or bug fix:

1. **Red**: Write a failing unit or integration test first that specifies the expected behavior (or reproduces the bug). Run the test and confirm it fails for the expected reason.
2. **Green**: Write the minimum production code needed to make the test pass.
3. **Refactor** (mandatory, see below): Clean up duplication or structure while keeping all tests green.

Never write production logic for a new behavior or bug fix without a failing test first (pure refactors or comments/docs changes exempt, though existing tests must still pass before and after).

### Required Proof by Change Type

- **Geometric / CSG bug or feature**: assert volume, collision (`intersect().volume() < 0.01`), and `solid.status() === "NoError"`.
- **UI change**: add/update a DOM test (`tests/uiBoot.test.ts` / panel tests) or Playwright test (`e2e/`).
- **UI interaction bug fix** (3D tool, drag/move, crop, import modal, multi-step flow): a Playwright test in `e2e/` reproducing the user path is mandatory. A DOM test alone is not sufficient proof.
- **Parser / importer**: test both valid input and malformed/invalid input (`CadError`).
- **Project command (`ProjectStore`)**: test both `undo` and `redo`.
- **WASM / Manifold path**: wrap temporaries in `try/finally` with `safeDelete()` (and verify with `tests/wasm-soak.test.ts` on heavy CSG paths).

### Refactor Step Is Mandatory

After Green, answer these explicitly before moving on:

1. Did I add a branch, flag, or parameter to existing code? Could it be a new unit instead?
2. Did a touched function or file cross a size/complexity budget?
3. Is there now duplication with another module?

If any answer is yes, refactor now (tests green) before finishing.

## Prepare, Then Change

Make the change easy, then make the easy change. For any feature that touches existing code, work in two phases:

1. **Prepare (refactor only)**: reshape the existing code so the new behavior fits naturally (extract a function, introduce a parameter object, split a module). No behavior change, tests stay green.
2. **Implement**: add the feature on top of the cleaned structure (TDD as above).

If the new code would be an `if` or special case bolted onto an existing function, stop: go back to phase 1.

## Size & Complexity Budgets

Rules without numbers get ignored, so these are measurable and enforced by `npm run verify`. Limits are a signal that a module may hold too many responsibilities, not a target to split against:

- **Soft limits**: 500 lines per file, 50 lines per function, cyclomatic complexity <= 15.
- **Hard limit**: 800 lines per file. Above it you MUST NOT add code to the file: extract first (separate step), then add the feature.
- **Near-limit modules**: see the `max-lines` warnings from `npm run verify` (do not hard-code line counts here, they go stale). New behavior for a near-limit module goes into a new focused module; the original file only gets a re-export or a call site.
- **Split by responsibility, never by line count**: every extracted module must have one nameable responsibility (state it in the commit message). A file that merely holds overflow (`fooPart2.ts`, `fooExtra.ts`, arbitrary halves of one flow) is rejected. If no clean responsibility boundary exists, raise it with the user instead of cutting arbitrarily.
- Before finishing, run `wc -l` on every touched file and report any that crossed a limit.

## Anti-Accretion Rules

Code that "grew in successive layers" comes from the same few reflexes. Do not do these:

- No new boolean parameter on an existing function to switch behavior: extract a second function or use a discriminated union.
- No third optional parameter: introduce an options object or split the function.
- No special-case branch (`if (kind === "x")`) inside a generic function: use a lookup table or strategy keyed by the discriminant.
- No copy-paste of a block "with small differences": extract and parameterize.
- No dead code, commented-out code, or compatibility shims without a caller. Delete what you replace.
- No new `utils.ts` / `helpers.ts` grab-bag: name modules after their domain.
- No workaround stacked on a workaround. If a fix needs a second fix, revisit the first.
- Do not add a control-flow branch (`if`/`else`/`switch`/`for`) inside a function already over cyclomatic complexity 30: extract first, then add the behavior (flat object-default mappers using `??`/`||` excluded).

### Duplication & Scope

- Second occurrence: tolerate. Third occurrence: extract before continuing.
- Before writing a new helper, search for an existing one (`rg` on the concept) and reuse or generalize it. Mention what you reused in the summary.
- Keep diffs minimal and on-topic: no drive-by reformatting or unrelated renames. Unrelated cleanups go in a separate step.

## Mandatory Verification After Every Code Change

Before finishing any task that modifies code (`src/`, `tests/`, `index.html`, config files, docs), **always** run lint, formatting check, type-checking, structure guards, and the full unit + integration test suite (matching `.github/workflows/ci.yml`):

```bash
# Preferred when the dev container is already running (fast)
docker exec casesmith-app-1 npm run verify

# Or standalone via Docker Compose (no local Node required)
docker compose run --rm test
docker compose run --rm test-integration
```

- `npm test` runs all Vitest unit tests and `tests/integration/` tests together.
- Do not consider a code change complete if `tsc --noEmit`, a structure guard, or any unit/integration test fails.

### Automated Structure Guards (part of `npm run verify`)

Architecture rules are enforced by tools, not only by discipline:

- ESLint `no-restricted-imports` (`error`) on `src/cad/**/*.ts`: `src/cad/` must never import `src/ui/`.
- ESLint `@typescript-eslint/no-floating-promises` (`error`) on `src/**/*.ts` (via `projectService: true`).
- ESLint `max-lines` (`warn`, 500) and `complexity` (`warn`, 15) on `src/**/*.ts` matching the soft limits above.
- Keep `src/cad/` DOM-free and never write inline `{ label, reduce }` objects in `src/ui/` (commands must be named builders in `projectStore.ts`).

If a guard fails, fix the code. Never loosen a guard or grow an allowlist to make a change pass; raise it with the user instead.

## Structure Check (end of every task)

Finish each code task with a short "Structure check":

- Touched files that exceed the soft/hard limits (with line counts).
- Any workaround, special case, or duplication you introduced, and why.
- Suggested follow-up extraction (file + subsystem), if any.

Do not silently leave a smell: either fix it now or list it in the Structure check above.
Always end every code task with a ready-to-copy conventional commit message.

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
- **Reactive Rebuilds (Rule 1)**: UI modules only dispatch; `doc` changes rebuild via `projectStore.subscribe`, and tool state changes (including backup detach/restore) rebuild via `onToolChange`. Never call `actions.rebuild3D` or `actions.recomputeProposals` (enforced by ESLint `no-restricted-syntax`).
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

- When modifying a large module (any file flagged by `max-lines`), extract the touched subsystem into a focused file (keeping re-exports in the original file) instead of growing it or doing a risky global rewrite.
- This is governed by the Size & Complexity Budgets above: extraction happens **before** adding the new behavior, never after.
