# Casesmith — Parametric 3D Enclosures (Freeform & PCB)

100% browser-based web application (Manifold 3D WASM + Three.js) to design and export support-free 3D-printable **STL** enclosures — starting from a **freeform box** or an **EasyEDA / photo PCB**.

## Features

- **Freeform enclosure (`W × D × H`)**: directly create an enclosure with custom dimensions without importing a PCB.
- **EasyEDA (`.json` + 3D `.zip`/`.obj`) & breakout photo import**: extracts board outline, mounting holes (aligned standoffs), and board-edge connectors, with multi-PCB layout support.
- **Forms & closures**:
  - Forms: `Rectangular`, `Round`, `Sloped console (20°)`, `35 mm DIN rail`, `Tower`.
  - Closures: `Snap-fit`, `Sliding`, `Screws M2/M3/M4 (2/4/6)`, `2-part clamshell`, `Open (no lid)`.
  - Options: wall/lid thickness, rounded/chamfered/sharp corners, passive ventilation, mounting tabs, keyhole slots, gasket groove, reinforcement ribs.
- **Interactive 3D editing**: round/rectangular cutouts, connector presets, vector text engraving on any face, 3D measurement with edge snapping, `Exploded / Closed` view.
- **Separate binary STL export (mm)** (**enclosure**, **lid**, **DIN clip**) + project save/load in `.casesmith.json` (backward-compatible with `.minicad.json`).

## Docker Commands (no local dependencies required)

```bash
# Start the application (http://localhost:5173)
docker compose up app

# Run all unit + integration tests
docker compose run --rm test

# Run integration tests only
docker compose run --rm test-integration

# Check linting and formatting
docker compose run --rm test npm run lint
docker compose run --rm test npm run format:check

# Apply formatting
docker compose run --rm test npm run format
```

GitHub Actions runs the audit, lint, formatting check, production build, and full test suite on every push and pull request.

## Architecture

- `src/cad/enclosure.ts` — 3D CSG kernel (`manifold-3d`): enclosure, lid, cutouts, engraving, ventilation, DIN clip, binary STL export.
- `src/cad/pcbLayout.ts` — Freeform enclosure configuration & multi-PCB placement.
- `src/cad/easyeda.ts` & `src/cad/easyedaObj.ts` — EasyEDA JSON & 3D OBJ/ZIP model import.
- `src/cad/photoPcb.ts` — PCB generation from a cropped photo.
- `src/cad/measure.ts` — 3D measurement and edge snapping.
- `src/cad/strokeFont.ts` — Vector stroke font for 3D engraving.
- `src/cad/project.ts` — `.casesmith.json` serialization and loading.
- `src/main.ts` — UI coordination, Three.js 3D scene, raycasting, import/export.
