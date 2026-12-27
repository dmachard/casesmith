# Casesmith Project Format (`.casesmith.json`)

Casesmith saves and loads projects as UTF-8 JSON files with the `.casesmith.json` extension. Parsing, validation, and schema migrations live in [`src/cad/project/projectCodec.ts`](../src/cad/project/projectCodec.ts), [`projectPcbCodec.ts`](../src/cad/project/projectPcbCodec.ts), and [`projectFeatureCodec.ts`](../src/cad/project/projectFeatureCodec.ts).

## Versioning & Migrations

- Every file must include `"app": "casesmith"` and an integer `"version"` (currently `1`, defined by `CURRENT_PROJECT_VERSION`).
- `migrateProjectRecord()` sequentially applies registered migrations `v -> v + 1` up to `CURRENT_PROJECT_VERSION`.
- Unknown or future versions are rejected with `CadError("ERR_PROJECT_NOT_CASESMITH")`.
- Missing optional configuration fields fall back to `createDefaultProjectConfig()` / `SHARED_OPTION_DEFAULTS` so older v1 files remain forward-compatible as new enclosure options are added.

## Top-Level Structure (v1)

```json
{
  "app": "casesmith",
  "version": 1,
  "freeBox": true,
  "pcbs": [],
  "boxForm": "box",
  "wallThickness": 2,
  "floorThickness": 2,
  "lidThickness": 2.4,
  "lidClearance": 0.25,
  "lidStyle": "snap",
  "boxColor": 4878245,
  "lidColor": 8166345,
  "customHoles": [],
  "pcb3dSources": {},
  "autoElementEdits": {
    "suppressedIds": [],
    "featureOverrides": {},
    "ribPositionOverrides": {}
  }
}
```

### Key Sections

| Field                   | Type                               | Description                                                                                                                                                                                                                                                                                                                                               |
| ----------------------- | ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `app`                   | `"casesmith"`                      | Required format identifier.                                                                                                                                                                                                                                                                                                                               |
| `version`               | `1`                                | Schema version integer.                                                                                                                                                                                                                                                                                                                                   |
| `freeBox`               | `boolean`                          | Freeform box mode (automatically `true` when `pcbs` is empty).                                                                                                                                                                                                                                                                                            |
| `pcbs`                  | `PcbSpec[]`                        | Imported PCB definitions (`id`, `name`, `width`, `depth`, `height`, `holeInset`, optional `holes`, `ports`, `buttons`, `manualPos`, `rotationDeg`, `flippedFace`, `photoDataUrl`).                                                                                                                                                                        |
| Enclosure & lid options | scalars / enums                    | Dimensions (`customWidth`/`Depth`/`Height`, `enclosureWidth`/`Depth`), shell/corner/chamfer settings, lid closure (`snap`, `slide`, `screws`, `clamshell`, `hinge`, `swivel`, `thread`, `open`), ventilation, wall/lid patterns, mounts, dividers, and 24-bit RGB `boxColor`/`lidColor`. Bounded against `OPTION_BOUNDS` in `enclosureOptionDefaults.ts`. |
| `customHoles`           | `SavedCustomItem[]`                | User-placed features (`id`, `label`, `sizeText`, `faceLabel`, `feature`, optional `lockedDims`). Supported `feature.kind` values: `hole`, `cutout`, `standoff`, `wall-cutout`, `lid-cutout`, `lid-button`, `text`, `svg`, `screen-clamp`, `sma-bracket`.                                                                                                  |
| `pcb3dSources`          | `Record<string, SavedPcb3dSource>` | Optional embedded Wavefront `.obj` (and `.mtl`) text keyed by PCB `id`, plus optional EasyEDA `jsonOrigin`. Omitted from `localStorage` autosave snapshots.                                                                                                                                                                                               |
| `autoElementEdits`      | `AutoElementEdits`                 | Manual edits applied on top of generated enclosure elements: `suppressedIds`, `featureOverrides` (keyed by feature `id`), `ribPositionOverrides` (mm), optional `sizeOverrides`, and optional `lockedAutoDims`.                                                                                                                                           |

## Security & Size Limits

To prevent browser memory exhaustion and prototype pollution when loading untrusted files:

- **File size:** `<= 32 MB` (`MAX_PROJECT_FILE_BYTES`).
- **Cardinality:** `<= 32` PCBs, `<= 500` `customHoles`, `<= 32` `pcb3dSources`, `<= 500` entries per `autoElementEdits` collection.
- **PCB photos:** `photoDataUrl` must match `data:image/(png|jpeg|jpg|webp);base64,...` and be `<= 2 MB` (SVG data URLs and remote URLs are rejected).
- **SVG & text features:** SVG features allow `<= 2,000` polygons and `<= 25,000` total vertices; text features allow `<= 500` characters, `fontSize <= 200`, `depth <= 50`.
- **Safe keys:** Map keys reject `__proto__`, `constructor`, and `prototype`.
- **Numeric bounds:** All scalar dimensions and clearances are validated as finite numbers and clamped/checked against `OPTION_BOUNDS`.
