# Casesmith Architecture

Casesmith is a browser-native parametric CAD application built with TypeScript, [Manifold 3D](https://github.com/elalish/manifold) (WASM), and [Three.js](https://threejs.org/). All geometry computation and file I/O run locally in the browser with no backend.

## Layer Boundaries

The codebase is split into two strict layers enforced by ESLint (`eslint.config.js`) and a runtime cycle checker (`scripts/check-cycles.mjs`):

- **`src/cad/`** — Pure, DOM-free, I/O-free domain logic:
  - `project/`: immutable project configuration (`project.ts`), undo/redo store and named commands (`projectStore.ts`), `.casesmith.json` validation and migrations (`projectCodec.ts`, `projectPcbCodec.ts`, `projectFeatureCodec.ts`).
  - `pcb/`: multi-PCB layout and enclosure proposal generation (`pcbLayout.ts`, `pcbFlatProposals.ts`, `pcbVerticalProposals.ts`, `pcbTransform.ts`).
  - `enclosure/`: Manifold CSG builders (`buildEnclosure.ts`, `enclosureLid.ts`, `box/`, `lid/`, `elements/`), shared defaults & bounds (`enclosureOptionDefaults.ts`), exhaustive feature metadata (`featureRegistry.ts`), STL/3MF exporters (`manifoldPrimitives.ts`, `export3mf.ts`), and font layout (`strokeFont.ts`, `ttfFont.ts`).
  - `importers/`: EasyEDA JSON, EAGLE `.brd`, KiCad `.kicad_pcb`, Wavefront `.obj`/`.zip`, SVG, and calibrated photo parsers.
  - `cadWorker.ts` & `partCacheKeys.ts`: Web Worker owning the Manifold WASM instance and per-part solid cache.
- **`src/ui/`** — Presentation, runtime state, and browser I/O:
  - `state.ts`: reactive runtime state (`state.doc` frozen snapshot, derived `state.model`, mutually exclusive `state.tool` state machine).
  - `actions.ts`: typed composition-root facade preventing circular UI imports.
  - `panels/`: sidebar configuration and element editors (`boxConfigPanel.ts`, `customPanel.ts`, `elementsPanel.ts`, `pcbPanel.ts`).
  - `viewport/`: Three.js renderer (`threeViewport.ts`), scene graph manager (`sceneManager.ts`, `sceneMeshGroups.ts`, `sceneHardware.ts`), CAD worker client (`cadWorkerClient.ts`), and interactive 3D tools (`placementTool.ts`, `measureTool.ts`, `viewportInteractions.ts`).
  - `io/`: `.casesmith.json` Save/Open (`projectIo.ts`), debounced `localStorage` autosave (`autoSave.ts`), and unified PCB/photo importer (`importModal.ts`).
  - `templates/`: static HTML partials assembled at build/dev time via `@include` in `vite.config.ts`.
- **`src/main.ts`** — Composition root wiring `ProjectStore`, `ThreeViewport`, `SceneManager`, 3D tools, panels, I/O, and i18n.

## Unidirectional Data Pipeline

```text
User / Panel / 3D Tool
  └─▶ dispatchProject(ProjectCommand)        [src/ui/state.ts -> src/cad/project/projectStore.ts]
        └─▶ normalizeProjectLid + freeze     [immutable ProjectSnapshot + undo/redo stacks]
              └─▶ projectStore.subscribe     [src/main.ts]
                    ├─▶ color-only change ──▶ sceneManager.applyColors() + viewport.invalidate()
                    └─▶ geometry change  ──▶ buildProposalFromConfig() -> applyProposal()
                                              └─▶ cadWorkerClient.requestBuild()
                                                    └─▶ Web Worker (Manifold WASM + partCacheKeys)
                                                          └─▶ non-indexed Float32Array transfer
                                                                └─▶ SceneManager.applyBuiltScene()
```

## Web Worker, Caching, and WASM Lifecycle

- **Coalescing:** `cadWorkerClient.ts` keeps at most 1 build in flight and 1 latest queued `pendingBuild` so rapid slider drags never create a backlog. Binary STL/3MF exports wait for any in-flight or queued build before posting to the worker.
- **Incremental part cache:** `cadWorker.ts` hashes relevant model fields per part (`partCacheKeys.ts`) and skips rebuilding or re-meshing unchanged solids (e.g., box stays cached when only lid text changes).
- **Memory safety:** Every transient `Manifold` / `CrossSection` is freed via `safeDelete()` in `try/finally` blocks. `tests/wasm-soak.test.ts` guards against linear-memory leaks across repeated heavy CSG cycles.
- **On-demand rendering:** `threeViewport.ts` renders only when `viewport.invalidate()` is called (camera orbit, scene rebuild, color change, or animation), keeping idle GPU/CPU usage at zero.

## Coordinate Frames & Exploded Lid

- **Origin `(0, 0, 0)`** is the outer front-left-bottom corner of the enclosure (`+X` right, `+Y` back, `+Z` up).
- **Exploded / flat lid preview:** Visual offsets are applied to the lid group via `sceneManager.getLidVisualOffset()` (X/Y) and `placement.getLidTopWorldZ()` (Z). Raycast hits subtract this offset to recover CAD coordinates; highlights and dimension guides add it back.

## 3D Tool State Machine

`state.tool` in `src/ui/state.ts` is a mutually exclusive discriminated union:

`idle | placing | movingPcb | movingRib | measuring`

All transitions go through named helpers (`enterPlacingTool`, `enterMovingPcbTool`, `enterMovingRibTool`, `enterMeasureTool`, `cancelActiveTool`) and notify listeners via `onToolChange`. Relocating an existing cutout or auto-port detaches it into `editing.backup` and restores it automatically on cancel or tool switch.
