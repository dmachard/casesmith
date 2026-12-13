# Casesmith - Design your own 3D-printable enclosures.

100% browser-based web application (Manifold 3D WASM + Three.js) to design and export support-free 3D-printable **STL** enclosures — starting from a **freeform box** or an **EasyEDA, EAGLE, KiCad, or photo PCB**.

## Features

- **Freeform enclosure (`W × D × H`)**: directly create an enclosure with custom dimensions without importing a PCB.
- **PCB import (EasyEDA Standard `.json`, EAGLE `.brd`, KiCad `.kicad_pcb`) & breakout photo import**: extracts board dimensions, mounting holes (aligned standoffs), recognized board-edge connectors, and top-actuated tactile push-buttons; optional 3D `.zip`/`.obj` models and multi-PCB layout are supported.
- **Forms & closures**:
  - Forms: `Rectangular`, `Round`, `Sloped console (20°)`, `35 mm DIN rail`, `Tower`.
  - Closures: `Snap-fit`, `Sliding`, `Screws M2/M3/M4 (2/4/6)`, `2-part clamshell`, `Open (no lid)`.
  - Options: wall/lid thickness, lid fit clearance (0.1–0.4 mm printer tolerance), rounded/chamfered/sharp corners, passive ventilation, mounting tabs, keyhole slots, gasket groove, reinforcement ribs.
- **Interactive 3D editing**: round/rectangular cutouts, connector presets, vector text engraving on any face, 3D measurement with edge snapping, `Exploded / Closed` view.
- **Project history**: undo and redo enclosure, PCB, cutout, and automatic-element edits from the header or with `Ctrl/Cmd+Z`, `Ctrl/Cmd+Shift+Z`, and `Ctrl+Y`.
- **Separate binary STL export (mm)** (**enclosure**, **lid**, **DIN clip**, **push-buttons**) + project save/load in `.casesmith.json`, including manual edits to auto-generated elements (backward-compatible with `.minicad.json`).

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
