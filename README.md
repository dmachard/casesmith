# Casesmith

**Design your own 3D-printable enclosures — 100% in the browser.**

Casesmith is a parametric CAD web app powered by **Manifold 3D (WASM)** and **Three.js** to design, customize, and export support-free **binary STL** enclosures — whether you're building a **custom storage/organizer box** or a **precision case for a PCB**.

<!-- Add a screenshot at docs/preview.png (e.g. from http://localhost:5173) -->
<!-- ![Casesmith 3D Preview](docs/preview.png) -->

## Why Casesmith?

- **Start from a box or a PCB**: create a freeform rectangular/round enclosure in seconds, or import an **EasyEDA Standard**, **EAGLE**, **KiCad**, or **photo** PCB with automatic standoffs, edge ports, and tactile lid buttons.
- **Support-free by design**: lids, hinges, sliding rails, snap-in feet, and decorative patterns are engineered to print cleanly flat on the bed.
- **Interactive 3D editing**: click directly on the 3D model to place cutouts, engrave multiline text, drag internal ribs/screws, or measure edges.
- **Zero installation**: runs entirely client-side in your browser.

## Features

### Enclosure & Structure

- **Forms**: `Rectangular`, `Round`, plus optional `Sloped console (5°–35°)`.
- **Corners & Edges**: sharp, rounded, or chamfered corners (configurable size), `Base chamfer (0.2–2 mm)`.
- **Interior & Mounting**: configurable **compartments/dividers** (vertical, horizontal, or grid, `0.8–4 mm` thick), anti-torsion ribs, wall mounting tabs (`M2/M3/M4`), floor keyhole slots, **35 mm DIN rail clip**, **snap-in feet (4)**, and **side handles** (auto-sized or custom).
- **Surface Patterns**: `Flutes`, `Rings`, `Chevron`, `Diamond`, and `Geo` (3-way isometric) on walls (including round enclosures) and lid top.
- **Passive Ventilation**: top, sides, or both — automatically avoiding ports, dividers, and engraved text.

### Lid Closures

- **Snap-fit**: inner alignment lip with configurable fit clearance (`0.05–1 mm`).
- **Sliding**: choose **Inner groove** (with optional end locking screw) or **Outer cap** (wrap-around 45° dovetail rails), plus optional thumb **Notch**.
- **Screwed**: `M2 / M3 / M4` (`2 / 4 / 6` posts), with option to **invert screws** (bottom-up assembly).
- **2-Part Shell (Clamshell)**: split upper/lower shells with optional corner screws.
- **Hinged**: snap-in rear hinge with tapered pegs + front clip.
- **Open (no lid)** & **Top chamfer** (`0.2–2 mm`).

### Add-ons & PCB Import

- **Custom Cutouts & Text**: round holes, rectangles, connector presets (`USB-C`, `SMA`, `OLED`, `RJ45`, switches, LEDs), and multiline vector text engraving on any face.
- **PCB & Photo Import**: EasyEDA Standard `.json`, EAGLE `.brd`, KiCad `.kicad_pcb` (+ optional `.obj`/`.zip` 3D board mesh), or calibrated breakout photo with interactive port/button preview before import.
- **Multi-PCB & Vertical Mount**: column, row, stacked, or vertical rail-mounted PCBs.

### Export & Workflow

- **Separate Binary STL Exports (mm)**: enclosure, lid, 35 mm DIN clip, captive push-buttons, and snap-in feet.
- **Project Save/Load**: `.casesmith.json` with full undo/redo (`Ctrl/Cmd+Z`, `Ctrl/Cmd+Shift+Z`, `Ctrl+Y`).
- **Bilingual UI**: English & French, Light & Dark theme, `Exploded / Closed` 3D preview, and 3D edge-snap ruler.

## Quick Start

```bash
docker compose up app
# Open http://localhost:5173
```

See [docs/DOCKER.md](docs/DOCKER.md) for all Docker, test, lint, and formatting commands.
