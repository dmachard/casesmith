# Casesmith

[![Live App](https://img.shields.io/badge/Live%20App-GitHub%20Pages-2ea44f?logo=githubpages&logoColor=white)](https://dmachard.github.io/casesmith/)
[![CI](https://github.com/dmachard/casesmith/actions/workflows/ci.yml/badge.svg)](https://github.com/dmachard/casesmith/actions/workflows/ci.yml)
[![Deploy](https://github.com/dmachard/casesmith/actions/workflows/pages.yml/badge.svg)](https://github.com/dmachard/casesmith/actions/workflows/pages.yml)
[![Version](https://img.shields.io/github/v/tag/dmachard/casesmith?label=version)](https://github.com/dmachard/casesmith/tags)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

**Design your own 3D-printable boxes and enclosures, directly in your browser.**

Casesmith is a lightweight parametric CAD tool for designing custom 3D-printable enclosures.

Start with a simple box or import a PCB and build an enclosure around it. Adjust dimensions, add cutouts, mounting points, lids, hinges, text or decorative patterns, then export everything as binary STL or multi-object 3MF files.

No installation, no account. Everything runs locally in your browser.

![Casesmith 3D Assembly Showcase](docs/showcase.gif)

## Why Casesmith?

- **Start from scratch or a PCB**: create rectangular or round enclosures, or import an EasyEDA, EAGLE or KiCad board.
- **Designed for 3D printing**: lids, hinges, sliding rails, snap-in feet and other features are designed to print without supports.
- **Edit directly in 3D**: click on the model to add cutouts, move internal components, place text or measure edges.
- **Parametric design**: adjust dimensions and options without having to redraw everything.
- **Runs in your browser**: no installation, no account, no cloud processing.

Built with [Manifold 3D](https://github.com/elalish/manifold) (WASM) and [Three.js](https://threejs.org/).

## Features

### Interactive Workflow

![Casesmith Interactive Workflow](docs/demo.gif)

### Enclosure & Structure

- **Shapes**: rectangular, round and optional sloped console (5°–35°).
- **Corners & edges**: sharp, rounded or chamfered corners, configurable base chamfer.
- **Compartments**: vertical, horizontal or grid dividers with configurable thickness.
- **Mounting**: M2/M3/M4 wall tabs, keyhole slots, 35 mm DIN rail clip, snap-in feet and heat-set brass inserts.
- **Additional features**: anti-torsion ribs, side handles, passive ventilation, stackable rims and rear screen clamp frames / SMA antenna brackets.
- **Surface patterns**: Flutes, Rings, Chevron, Diamond, Voronoi and Geo patterns on walls and lids.

### Lids & Closures

Several closure systems are available:

- **Snap-fit**: alignment lip with configurable clearance and optional domed/stackable variants.
- **Sliding lid**: inner groove, outer cap or flush dovetail rails with optional lock screw and thumb notch.
- **Screwed lid**: M2, M3 or M4 screws, with 2, 4 or 6 mounting posts (with optional heat-set inserts or magnets).
- **Clamshell**: two-part enclosure with optional corner screws.
- **Hinged & swivel lids**: snap-in, pin or clip rear hinge with front latch, or pivot swivel lid.
- **Threaded lid**: screw-on cap for round enclosures.
- **Open enclosure**: no lid, with optional top chamfer.

### PCB Import & Customization

- **PCB formats**: EasyEDA Standard (`.json`), EAGLE (`.brd`) and KiCad (`.kicad_pcb`).
- **3D board models**: optional OBJ or ZIP import.
- **Photo import**: use a calibrated PCB photo to help position connectors and buttons.
- **Automatic mounting**: PCB standoffs and edge ports.
- **Multiple PCBs**: arrange boards in columns, rows, stacked or vertical configurations.
- **Custom cutouts & hardware**: holes, rectangles, screen clamp frames, SMA brackets and presets for USB-C, SMA, OLED, RJ45, switches and LEDs.
- **Text & SVG**: multiline vector/TTF engraving or embossing and custom SVG icon import on any face.

### Editing & Workflow

- Click directly on the 3D model to position and move objects.
- Live edge measurements and 3D snapping.
- Embossed or engraved text.
- Internal ribs, screws and other components.
- Exploded and closed 3D views.
- Full undo/redo support.

### Export

Projects can also be saved and loaded using the `.casesmith.json` format.

For 3D printing, casesmith supports:

- STL
- 3MF

> STEP export isn't planned. Casesmith is meant to stay a simple tool for designing 3D-printable enclosures, not a full CAD system. Casesmith uses Manifold, which is based on mesh geometry rather than CAD boundary representation (B-Rep).

### Interface

- English and French.
- Light and dark themes.
- Full keyboard shortcuts for undo/redo.

## Quick Start

Run Casesmith locally with Docker Compose:

```bash
docker compose up app
```

Open [http://localhost:5173](http://localhost:5173).

See [docs/DOCKER.md](docs/DOCKER.md) for Docker setup, tests, linting and formatting commands.
