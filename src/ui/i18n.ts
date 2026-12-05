/**
 * Lightweight zero-dependency UI internationalization (English default, French supported).
 * Persists user preference in localStorage and updates static `[data-i18n*]` DOM nodes live.
 */

import type { BoxAutoElement, EnclosureFeature } from "../cad/enclosure";
import type { EnclosureProposal } from "../cad/pcbTransform";
import { CadError, type CadErrorCode } from "../cad/errors";

export type Lang = "en" | "fr";

const STORAGE_KEY = "casesmith.lang";

const en = {
  // Header & Settings
  "hdr.open": "Open",
  "hdr.save": "Save",
  "hdr.undo": "Undo",
  "hdr.redo": "Redo",
  "hdr.settings": "Settings",
  "settings.language": "Language",
  "settings.theme": "Theme",
  "settings.themeLight": "Light",
  "settings.themeDark": "Dark",
  "settings.color3d": "3D Color",
  "color.steelBlue": "Steel Blue",
  "color.matteWhite": "Matte White",
  "color.charcoal": "Charcoal",
  "color.orange": "Orange",

  // Sidebar Tabs
  "tab.circuits": "Circuits",
  "tab.box": "Enclosure",
  "tab.lid": "Lid",
  "tab.custom": "Cutouts",

  // Tab 1: Circuits
  "circuits.title": "Imported Circuits",
  "circuits.import": "+ Import",
  "circuits.options": "Circuit Options",
  "circuits.emptyFree": "Freeform enclosure active. Import a PCB if you want to fit around a board.",
  "circuits.emptyNone": "Import an EasyEDA PCB or photo to generate the enclosure.",
  "circuits.mirrorTag": "Mirrored",
  "circuits.movedTag": "Moved",
  "circuits.move3d": "Move in 3D",
  "circuits.editOptions": "Edit options",
  "circuits.delete": "Delete this circuit",
  "circuits.rotate90": "↻ Rotate 90°",
  "circuits.flip": "⇄ Mirror",
  "circuits.moveTooltipOk": "Drag this circuit freely inside the 3D enclosure",
  "circuits.moveTooltipDisabled": "Free drag is available in Rectangular or Round mode",
  "circuits.moveDone": "✓ Finish moving",
  "circuits.moveBtn": "✥ Move in 3D",
  "circuits.resetPos": "↺ Reset position",
  "circuits.dragBar": 'Drag "{name}" • R rotate • Esc finish',
  "circuits.defaultName": "circuit",

  // Tab 2: Enclosure
  "box.formTitle": "Enclosure Form",
  "box.form.box": "Rectangular",
  "box.form.boxMeta": "Classic flat",
  "box.form.round": "Round",
  "box.form.roundMeta": "Circular puck",
  "box.form.console": "Sloped Console",
  "box.form.consoleMeta": "20° face for screen/buttons",
  "box.form.din": "DIN Rail",
  "box.form.dinMeta": "35 mm panel clip",
  "box.form.tower": "Tower",
  "box.form.towerMeta": "Vertical rails",
  "box.optionsTitle": "Enclosure Options",
  "box.layout": "Layout",
  "box.layout.col": "Column",
  "box.layout.row": "Row",
  "box.layout.stack": "Stacked",
  "box.wallThick": "Wall thickness",
  "box.width": "Box width",
  "box.diameter": "Box diameter",
  "box.widthTitle": "Enclosure width (mm)",
  "box.depth": "Box depth",
  "box.depthTitle": "Enclosure depth (mm)",
  "box.height": "Box height",
  "box.heightTitle": "Enclosure height (mm)",
  "box.resetHeight": "Reset to automatic height",
  "box.corners": "Corners",
  "box.cornerSizeTitle": "Corner radius or chamfer (mm)",
  "box.corner.square": "Sharp",
  "box.corner.rounded": "Rounded",
  "box.corner.chamfer": "Chamfer",
  "box.vent": "Ventilation",
  "box.vent.none": "None",
  "box.vent.lid": "Top",
  "box.vent.sides": "Sides",
  "box.vent.both": "Both",
  "box.opt.reinforced": "Anti-torsion ribs",
  "box.opt.mountingTabs": "Wall mounting tabs (M4)",
  "box.opt.keyholes": "Keyhole mounts (floor)",
  "box.opt.gasket": "TPU gasket groove",
  "box.elementsTitle": "Enclosure Elements",
  "box.resetAutoTitle": "Restore deleted or moved auto elements",
  "box.elementOptions": "Element Options",

  // Tab 3: Lid
  "lid.typeTitle": "Lid Type",
  "lid.open": "Open (no lid)",
  "lid.openMeta": "Open enclosure, direct access",
  "lid.snap": "Snap-fit",
  "lid.snapMeta": "Inner lip, zero screws",
  "lid.slide": "Sliding",
  "lid.slideMeta": "Slide-in rail, support-free",
  "lid.screws": "Screwed",
  "lid.screwsMeta": "Mounted on threaded posts",
  "lid.clamshell": "2-Part Shell",
  "lid.clamshellMeta": "Top and bottom half-shells",
  "lid.optionsTitle": "Lid Options",
  "lid.slideLock": "End locking screw",
  "lid.diameter": "Diameter",
  "lid.screwCount": "Screw count",
  "lid.thickness": "Lid thickness",
  "lid.elementsTitle": "Lid Elements",
  "lid.resetTitle": "Restore deleted or moved lid elements",

  // Auto Elements Panel
  "elem.noneBox": "No auto elements added.",
  "elem.noneLid": "No auto elements on lid.",
  "elem.tabs": "Wall mounting tabs",
  "elem.tabsMeta": "2× M4 ears",
  "elem.keyholes": "Keyhole mounts",
  "elem.keyholesMeta": "2× floor keyholes",
  "elem.dinClip": "35 mm DIN Rail Clip",
  "elem.dinClipMeta": "Separate STL + 2× M3 holes",
  "elem.gasket": "TPU Gasket Groove",
  "elem.gasketMeta": "2.2×1.4 mm rim channel",
  "elem.wall.front": "Front",
  "elem.wall.back": "Back",
  "elem.wall.left": "Left",
  "elem.wall.right": "Right",
  "elem.wall.lid": "Lid",
  "elem.wall.floor": "Floor",
  "elem.edit": "Edit",
  "elem.deleteNamed": 'Delete "{name}"',
  "elem.deleteBtn": "Delete this element",
  "elem.moveBtn": "✥ Move in 3D",
  "elem.moveDone": "✓ Finish moving",
  "elem.positionAxis": "Position {axis}",
  "elem.autoUsb": "USB Port",
  "elem.autoRound": "Auto Hole",
  "elem.autoPort": "Auto Port",

  // Tab 4: Cutouts & Text
  "custom.addTitle": "Add on 3D Model",
  "custom.presets": "+ Ports",
  "custom.round": "+ Round",
  "custom.rect": "+ Rect.",
  "custom.text": "+ Text",
  "custom.place": "Place",
  "custom.widthTitle": "Width (mm)",
  "custom.heightTitle": "Height (mm)",
  "custom.textPlaceholder": "Line 1\nLine 2",
  "custom.alignLeft": "Left",
  "custom.alignLeftTitle": "Align left",
  "custom.alignCenter": "Center",
  "custom.alignCenterTitle": "Align center",
  "custom.alignRight": "Right",
  "custom.alignRightTitle": "Align right",
  "custom.size": "Size",
  "custom.fontSizeTitle": "Letter height (mm)",
  "custom.placeHint": "Click on 3D model • R to rotate • Esc to cancel",
  "custom.listTitle": "Placed Elements",
  "custom.none": "No cutouts or engravings.",
  "custom.diameterLabel": "Diameter Ø",
  "custom.roundLabel": "Round",
  "custom.rectLabel": "Rectangle",

  // Presets
  "preset.usbc": "USB-C",
  "preset.microusb": "Micro-USB",
  "preset.usba": "USB-A",
  "preset.sma": "SMA Antenna",
  "preset.dc55": "DC Jack 5.5",
  "preset.led5": "5 mm LED",
  "preset.btn12": "12 mm Button",
  "preset.switch": "Toggle Switch",
  "preset.oled096": '0.96" OLED',
  "preset.rj45": "RJ45 Ethernet",

  // Footer & Export
  "export.box": "Enclosure STL",
  "export.lid": "Lid STL",
  "export.din": "35 mm DIN Clip STL",
  "export.dinTitle": "35 mm DIN clip laid flat on its side (support-free)",

  // Viewport & View Bar
  "view.lid": "Lid",
  "view.circuits": "Circuits",
  "view.exploded": "Exploded",
  "view.closed": "Closed",
  "view.measure": "Measure",
  "view.rotate90": "Rotate 90° (R)",
  "view.cancel": "Cancel",

  // Status & Loading
  "status.loadingEngine": "Loading 3D engine…",
  "status.loading": "Loading…",
  "status.error3d": "3D Error: {msg}",
  "status.noCircuit": "No circuit loaded",
  "status.importStart": "Import an EasyEDA PCB to get started",
  "status.computing3d": "Computing 3D…",
  "status.generatingBox": "Generating 3D enclosure…",
  "status.loading3dModel": "Loading 3D model ({i}/{total})…",
  "status.savedTo": "Saved to {name}",
  "status.readingProject": "Reading project…",
  "status.openError": "Open error: {msg}",
  "status.placeElement": 'Click to place "{name}" • Esc to cancel',
  "status.placeHintBar": "Click on 3D • R rotate • Esc cancel",
  "status.positionXY": "Position: X {x} • Y {y} mm",

  // Measure Tool
  "measure.idle": "Ruler: hover an edge or click 2 points",
  "measure.result": "Distance: {dist} mm",
  "measure.edge": "Edge: {len} mm",
  "measure.secondPoint": "Ruler: click 2nd point",

  // Import Modal
  "import.title": "Import a Circuit",
  "import.tabEasyeda": "EasyEDA (.json / .zip)",
  "import.tabPhoto": "Breakout Photo (.jpg / .png)",
  "import.easyedaHint": "Select or drag-and-drop your EasyEDA files (both together = best result).",
  "import.slotJsonTitle": "1. EasyEDA PCB (.json)",
  "import.slotJsonSub": "PCB tab → File → Export → EasyEDA…",
  "import.slotObjTitle": "2. EasyEDA 3D Model (.zip or .obj)",
  "import.slotObjSub": "PCB tab → Export → 3D Model OBJ",
  "import.slotPhotoTitle": "Breakout Photo (.jpg, .png, or Ctrl+V)",
  "import.slotPhotoSub": "Click, drag-and-drop, or paste a screenshot",
  "import.toolCrop": "1. Crop PCB",
  "import.toolHole": "2. Click Holes",
  "import.holeDiamTitle": "Screw hole diameter (mm)",
  "import.clearHoles": "Clear",
  "import.clearHolesTitle": "Clear holes",
  "import.cropHint": "Drag to frame only the board (excluding white margins).",
  "import.holeHint": "Click each screw hole ({count} placed). Click a hole again to remove it.",
  "import.name": "Name",
  "import.width": "↔ W (mm)",
  "import.depth": "↕ D (mm)",
  "import.height": "▲ H (mm)",
  "import.heightTitle": "Total height including components / pins",
  "import.append": "Add to current enclosure (multi-PCB)",
  "import.cancel": "Cancel",
  "import.run": "Generate Enclosure",
  "import.running": "Importing…",
  "import.noPhotoErr": "Select or paste a breakout photo.",
  "import.photoLoaded": "✓ {name} ({count} hole(s))",
  "import.statusPhoto": "{name} ({w}×{d}×{h} mm • {posts} post(s))",
  "import.statusEda": "{posts} posts • {ports} port(s)",
  "import.status3d": "3D PCB ({w}×{d}×{h} mm)",

  // Save Modal & File Names
  "save.title": "Save Project",
  "save.filename": "File name",
  "save.placeholder": "my-enclosure",
  "save.confirm": "Save",
  "save.defaultName": "enclosure",
  "export.boxFile": "enclosure-{w}x{d}x{h}.stl",
  "export.lidFile": "lid-{w}x{d}.stl",
  "export.dinFile": "din-rail-clip-35mm.stl",

  // Extra Dynamic Labels
  "circuits.namePlaceholder": "Circuit name",
  "elem.backToRect": "Switch back to Rectangular",
  "elem.disableOpt": "Disable {name}",
  "elem.autoLidCutout": "Lid Cutout (auto)",
  "elem.ribFloorX": "Floor rib X",
  "elem.ribFloorY": "Floor rib Y",
  "elem.ribFloorRoundX": "Floor rib (X)",
  "elem.ribFloorRoundY": "Floor rib (Y)",
  "elem.gusset": "Corner gusset",
  "elem.corner.fl": "Front-Left",
  "elem.corner.fr": "Front-Right",
  "elem.corner.bl": "Back-Left",
  "elem.corner.br": "Back-Right",
  "elem.ribWall": "Wall rib",
  "elem.ventWall": "Wall vent",
  "elem.ventLid": "Lid vent",
  "elem.ventSlots": "{count} slots",
  "elem.lidScrew": "Lid screw #{index}",
  "elem.slideLockScrew": "Locking screw",
  "proposal.snap.title": "Snap-fit",
  "proposal.snap.description": "Compact, no screws, flush ports",
  "proposal.slide.title": "Sliding (rail)",
  "proposal.slide.description": "Rail-mounted lid, no screws, flush ports",
  "proposal.screws.title": "{count} {size} screws",
  "proposal.screws.description": "{size} auto-positioned posts, flush ports",
  "proposal.clamshell.title": "2-part shell",
  "proposal.clamshell.description": "Opens into two shells for full access",
  "proposal.tower.title": "Vertical tower",
  "proposal.tower.description": "PCBs slide into internal rails and base",
  "proposal.open.title": "Open (no lid)",
  "proposal.open.description": "Complete enclosure without a lid",
  "proposal.round.title": "Round puck",
  "proposal.round.description": "Flat round enclosure Ø{diameter} mm",
  "proposal.cylinder.title": "Vertical cylinder",
  "proposal.cylinder.description": "Tube Ø{diameter} mm with internal PCB rails",
  "proposal.console.title": "Sloped console",
  "proposal.console.description": "20° sloped face for screens and buttons",
  "proposal.din.title": "35 mm DIN rail",
  "proposal.din.description": "35 mm panel clip",
  "proposal.free.title": "Freeform enclosure",
  "proposal.easyeda.title": "Enclosure {name}",
  "proposal.easyeda.description":
    "{width}×{depth} mm • {margin} mm clearance • {pads} {padLabel} • {ports} {portLabel}",
  "proposal.easyeda.pad.one": "pad",
  "proposal.easyeda.pad.many": "pads",
  "proposal.easyeda.port.one": "port",
  "proposal.easyeda.port.many": "ports",

  // Errors
  "err.worker": "3D Web Worker error",
  "err.manifoldNotInit": "Manifold 3D engine is not initialized.",
  "err.boxDims": "Invalid enclosure dimensions.",
  "err.photoDims": "Invalid dimensions (minimum 5 × 5 × 1.6 mm).",
  "err.easyedaJson": "Invalid EasyEDA JSON file.",
  "err.easyedaSchematic":
    "This file is an EasyEDA Schematic (not a PCB). Open the PCB tab in EasyEDA, then click File → Export → EasyEDA…",
  "err.easyedaOutline": "EasyEDA PCB outline not found (layer 10 or BBox).",
  "err.easyedaNotPcb": "This file does not look like an EasyEDA PCB (neither layer 10 nor BBox found).",
  "err.easyedaDims": "EasyEDA PCB dimensions are too small or invalid.",
  "err.objNoVertices": "No 3D vertices found in the .obj file.",
  "err.zipInvalid": "Invalid ZIP archive.",
  "err.zipMethod": "Unsupported ZIP compression method ({method}).",
  "err.zipNoObj": "No .obj file found inside the ZIP archive.",
  "err.zipTooLarge": "The ZIP archive contains too much uncompressed data.",
  "err.projectJson": "Invalid project JSON file.",
  "err.projectFormat": "Unrecognized project format.",
  "err.projectNotCasesmith": "This file is not a Casesmith project (.casesmith.json).",
  "err.projectPcb": "Invalid PCB specification in project file.",
  "err.projectCustomHole": "Invalid custom cutout or engraving in project file.",
  "err.project3dSource": "Invalid 3D model data in project file.",
  "err.projectAutoElementEdits": "Invalid automatic element edits in project file.",
} as const;

export type I18nKey = keyof typeof en;

const fr: Record<I18nKey, string> = {
  // Header & Settings
  "hdr.open": "Ouvrir",
  "hdr.save": "Sauvegarder",
  "hdr.undo": "Annuler",
  "hdr.redo": "Rétablir",
  "hdr.settings": "Préférences",
  "settings.language": "Langue",
  "settings.theme": "Thème",
  "settings.themeLight": "Clair",
  "settings.themeDark": "Sombre",
  "settings.color3d": "Couleur 3D",
  "color.steelBlue": "Bleu acier",
  "color.matteWhite": "Blanc mat",
  "color.charcoal": "Anthracite",
  "color.orange": "Orange",

  // Sidebar Tabs
  "tab.circuits": "Circuits",
  "tab.box": "Boîtier",
  "tab.lid": "Couvercle",
  "tab.custom": "Ajouts",

  // Tab 1: Circuits
  "circuits.title": "Circuits importés",
  "circuits.import": "+ Importer",
  "circuits.options": "Options du circuit",
  "circuits.emptyFree": "Boîtier libre actif. Importe un PCB si tu veux l'ajuster autour d'une carte.",
  "circuits.emptyNone": "Importe un PCB EasyEDA ou une photo pour générer le boîtier.",
  "circuits.mirrorTag": "Miroir",
  "circuits.movedTag": "Déplacé",
  "circuits.move3d": "Déplacer sur la 3D",
  "circuits.editOptions": "Éditer les options",
  "circuits.delete": "Supprimer ce circuit",
  "circuits.rotate90": "↻ Pivoter 90°",
  "circuits.flip": "⇄ Miroir",
  "circuits.moveTooltipOk": "Glisser ce circuit librement dans le boîtier 3D",
  "circuits.moveTooltipDisabled": "Déplacement libre disponible en mode Rect. ou Rond",
  "circuits.moveDone": "✓ Terminer le déplacement",
  "circuits.moveBtn": "✥ Déplacer sur la 3D",
  "circuits.resetPos": "↺ Réinitialiser la position",
  "circuits.dragBar": "Glisse « {name} » • R pivoter • Échap terminer",
  "circuits.defaultName": "circuit",

  // Tab 2: Enclosure
  "box.formTitle": "Forme du boîtier",
  "box.form.box": "Rectangulaire",
  "box.form.boxMeta": "Plat classique",
  "box.form.round": "Rond",
  "box.form.roundMeta": "Galet circulaire",
  "box.form.console": "Pupitre incliné",
  "box.form.consoleMeta": "Face 20° écran/boutons",
  "box.form.din": "Rail DIN",
  "box.form.dinMeta": "Clip 35 mm tableau",
  "box.form.tower": "Tour",
  "box.form.towerMeta": "Rails verticaux",
  "box.optionsTitle": "Options du boîtier",
  "box.layout": "Agencement",
  "box.layout.col": "Colonne",
  "box.layout.row": "Ligne",
  "box.layout.stack": "Étages",
  "box.wallThick": "Épaisseur parois",
  "box.width": "Largeur boîtier",
  "box.diameter": "Diamètre boîtier",
  "box.widthTitle": "Largeur du boîtier (mm)",
  "box.depth": "Profondeur boîtier",
  "box.depthTitle": "Profondeur du boîtier (mm)",
  "box.height": "Hauteur boîtier",
  "box.heightTitle": "Hauteur du boîtier (mm)",
  "box.resetHeight": "Revenir à la hauteur automatique",
  "box.corners": "Coins",
  "box.cornerSizeTitle": "Rayon ou chanfrein des coins (mm)",
  "box.corner.square": "Droits",
  "box.corner.rounded": "Arrondis",
  "box.corner.chamfer": "Chanfrein",
  "box.vent": "Aération",
  "box.vent.none": "Aucune",
  "box.vent.lid": "Dessus",
  "box.vent.sides": "Côtés",
  "box.vent.both": "Les 2",
  "box.opt.reinforced": "Renforts anti-torsion",
  "box.opt.mountingTabs": "Pattes murales (M4)",
  "box.opt.keyholes": "Trous de serrure (fond)",
  "box.opt.gasket": "Gorge joint TPU",
  "box.elementsTitle": "Éléments du boîtier",
  "box.resetAutoTitle": "Restaurer les prises auto supprimées ou déplacées",
  "box.elementOptions": "Options de l'élément",

  // Tab 3: Lid
  "lid.typeTitle": "Type de couvercle",
  "lid.open": "Sans couvercle",
  "lid.openMeta": "Boîtier ouvert, accès direct",
  "lid.snap": "Emboîté",
  "lid.snapMeta": "Lèvre intérieure, zéro vis",
  "lid.slide": "Coulissant",
  "lid.slideMeta": "Glissière sur rail, sans support",
  "lid.screws": "Vissé",
  "lid.screwsMeta": "Fixation sur colonnes filetées",
  "lid.clamshell": "2 coques",
  "lid.clamshellMeta": "Demi-coques haute et basse",
  "lid.optionsTitle": "Options du couvercle",
  "lid.slideLock": "Vis de blocage au bout",
  "lid.diameter": "Diamètre",
  "lid.screwCount": "Nombre de vis",
  "lid.thickness": "Épaisseur couvercle",
  "lid.elementsTitle": "Éléments du couvercle",
  "lid.resetTitle": "Restaurer les éléments couvercle supprimés ou déplacés",

  // Auto Elements Panel
  "elem.noneBox": "Aucun élément auto ajouté.",
  "elem.noneLid": "Aucun élément auto sur le couvercle.",
  "elem.tabs": "Pattes murales",
  "elem.tabsMeta": "2 oreilles M4",
  "elem.keyholes": "Trous de serrure",
  "elem.keyholesMeta": "2 accroches fond",
  "elem.dinClip": "Clip Rail DIN 35 mm",
  "elem.dinClipMeta": "STL séparé + 2 trous M3",
  "elem.gasket": "Gorge joint TPU",
  "elem.gasketMeta": "Rainure 2.2×1.4 mm",
  "elem.wall.front": "Avant",
  "elem.wall.back": "Arrière",
  "elem.wall.left": "Gauche",
  "elem.wall.right": "Droite",
  "elem.wall.lid": "Couvercle",
  "elem.wall.floor": "Fond",
  "elem.edit": "Éditer",
  "elem.deleteNamed": "Supprimer « {name} »",
  "elem.deleteBtn": "Supprimer cet élément",
  "elem.moveBtn": "✥ Déplacer sur la 3D",
  "elem.moveDone": "✓ Terminer le déplacement",
  "elem.positionAxis": "Position {axis}",
  "elem.autoUsb": "Prise USB",
  "elem.autoRound": "Trou auto",
  "elem.autoPort": "Prise auto",

  // Tab 4: Cutouts & Text
  "custom.addTitle": "Ajouter sur la 3D",
  "custom.presets": "+ Prises",
  "custom.round": "+ Rond",
  "custom.rect": "+ Rect.",
  "custom.text": "+ Texte",
  "custom.place": "Placer",
  "custom.widthTitle": "Largeur mm",
  "custom.heightTitle": "Hauteur mm",
  "custom.textPlaceholder": "Ligne 1\nLigne 2",
  "custom.alignLeft": "Gauche",
  "custom.alignLeftTitle": "Aligner à gauche",
  "custom.alignCenter": "Centré",
  "custom.alignCenterTitle": "Centrer",
  "custom.alignRight": "Droite",
  "custom.alignRightTitle": "Aligner à droite",
  "custom.size": "Taille",
  "custom.fontSizeTitle": "Hauteur des lettres (mm)",
  "custom.placeHint": "Clique sur la 3D • R pour pivoter • Échap pour annuler",
  "custom.listTitle": "Éléments posés",
  "custom.none": "Aucune découpe ni gravure.",
  "custom.diameterLabel": "Diamètre Ø",
  "custom.roundLabel": "Rond",
  "custom.rectLabel": "Rectangle",

  // Presets
  "preset.usbc": "USB-C",
  "preset.microusb": "Micro-USB",
  "preset.usba": "USB-A",
  "preset.sma": "Antenne SMA",
  "preset.dc55": "Jack DC 5.5",
  "preset.led5": "LED 5 mm",
  "preset.btn12": "Bouton 12 mm",
  "preset.switch": "Interrupteur",
  "preset.oled096": 'OLED 0.96"',
  "preset.rj45": "RJ45 Ethernet",

  // Footer & Export
  "export.box": "STL Boîtier",
  "export.lid": "STL Couvercle",
  "export.din": "STL Clip DIN 35 mm",
  "export.dinTitle": "Clip DIN 35 mm orienté à plat sur le flanc (0 support)",

  // Viewport & View Bar
  "view.lid": "Couvercle",
  "view.circuits": "Circuits",
  "view.exploded": "Éclaté",
  "view.closed": "Fermé",
  "view.measure": "Mesurer",
  "view.rotate90": "Pivoter 90° (R)",
  "view.cancel": "Annuler",

  // Status & Loading
  "status.loadingEngine": "Chargement du moteur 3D…",
  "status.loading": "Chargement…",
  "status.error3d": "Erreur 3D : {msg}",
  "status.noCircuit": "Aucun circuit chargé",
  "status.importStart": "Importe un PCB EasyEDA pour démarrer",
  "status.computing3d": "Calcul 3D…",
  "status.generatingBox": "Génération du boîtier 3D…",
  "status.loading3dModel": "Chargement modèle 3D ({i}/{total})…",
  "status.savedTo": "Sauvegardé dans {name}",
  "status.readingProject": "Lecture du projet…",
  "status.openError": "Erreur ouverture : {msg}",
  "status.placeElement": "Clique pour placer « {name} » • Échap pour annuler",
  "status.placeHintBar": "Clique sur la 3D • R pivoter • Échap annuler",
  "status.positionXY": "Position : X {x} • Y {y} mm",

  // Measure Tool
  "measure.idle": "Règle : survole une arête ou clique 2 points",
  "measure.result": "Mesure : {dist} mm",
  "measure.edge": "Arête : {len} mm",
  "measure.secondPoint": "Règle : clique le 2e point",

  // Import Modal
  "import.title": "Importer un circuit",
  "import.tabEasyeda": "EasyEDA (.json / .zip)",
  "import.tabPhoto": "Photo breakout (.jpg / .png)",
  "import.easyedaHint": "Sélectionne ou glisse-dépose tes fichiers EasyEDA (les 2 ensemble = résultat optimal).",
  "import.slotJsonTitle": "1. PCB EasyEDA (.json)",
  "import.slotJsonSub": "Onglet PCB → Fichier → Exporter → EasyEDA…",
  "import.slotObjTitle": "2. Modèle 3D EasyEDA (.zip ou .obj)",
  "import.slotObjSub": "Onglet PCB → Exporter → Modèle 3D OBJ",
  "import.slotPhotoTitle": "Photo du breakout (.jpg, .png ou Ctrl+V)",
  "import.slotPhotoSub": "Clique, glisse-dépose ou colle une capture d'écran",
  "import.toolCrop": "1. Recadrer PCB",
  "import.toolHole": "2. Cliquer trous",
  "import.holeDiamTitle": "Diamètre du trou de vis (mm)",
  "import.clearHoles": "Effacer",
  "import.clearHolesTitle": "Effacer les trous",
  "import.cropHint": "Glisse pour encadrer uniquement la carte (sans les marges blanches).",
  "import.holeHint": "Clique sur chaque trou de vis ({count} placé(s)). Re-clique sur un trou pour le retirer.",
  "import.name": "Nom",
  "import.width": "↔ L (mm)",
  "import.depth": "↕ P (mm)",
  "import.height": "▲ H (mm)",
  "import.heightTitle": "Hauteur totale avec composants / pins",
  "import.append": "Ajouter au boîtier actuel (multi-PCB)",
  "import.cancel": "Annuler",
  "import.run": "Générer le boîtier",
  "import.running": "Import en cours…",
  "import.noPhotoErr": "Sélectionne ou colle une photo de breakout.",
  "import.photoLoaded": "✓ {name} ({count} trou(s))",
  "import.statusPhoto": "{name} ({w}×{d}×{h} mm • {posts} plot(s))",
  "import.statusEda": "{posts} plots • {ports} prise(s)",
  "import.status3d": "PCB 3D ({w}×{d}×{h} mm)",

  // Save Modal & File Names
  "save.title": "Sauvegarder le projet",
  "save.filename": "Nom du fichier",
  "save.placeholder": "mon-boitier",
  "save.confirm": "Enregistrer",
  "save.defaultName": "boitier",
  "export.boxFile": "boitier-{w}x{d}x{h}.stl",
  "export.lidFile": "couvercle-{w}x{d}.stl",
  "export.dinFile": "clip-rail-din-35mm.stl",

  // Extra Dynamic Labels
  "circuits.namePlaceholder": "Nom du circuit",
  "elem.backToRect": "Revenir en Rectangulaire",
  "elem.disableOpt": "Désactiver {name}",
  "elem.autoLidCutout": "Ouverture couvercle (auto)",
  "elem.ribFloorX": "Renfort fond X",
  "elem.ribFloorY": "Renfort fond Y",
  "elem.ribFloorRoundX": "Renfort fond (X)",
  "elem.ribFloorRoundY": "Renfort fond (Y)",
  "elem.gusset": "Renfort angle",
  "elem.corner.fl": "Avant-Gauche",
  "elem.corner.fr": "Avant-Droite",
  "elem.corner.bl": "Arrière-Gauche",
  "elem.corner.br": "Arrière-Droite",
  "elem.ribWall": "Renfort paroi",
  "elem.ventWall": "Aération paroi",
  "elem.ventLid": "Aération couvercle",
  "elem.ventSlots": "{count} fentes",
  "elem.lidScrew": "Vis couvercle #{index}",
  "elem.slideLockScrew": "Vis de blocage",
  "proposal.snap.title": "Emboîté",
  "proposal.snap.description": "Compact, sans vis, prises au ras",
  "proposal.slide.title": "Coulissant (glissière)",
  "proposal.slide.description": "Couvercle sur rail, sans vis, prises au ras",
  "proposal.screws.title": "{count} vis {size}",
  "proposal.screws.description": "Colonnes {size} auto-placées, prises au ras",
  "proposal.clamshell.title": "2 demi-coques",
  "proposal.clamshell.description": "S'ouvre en deux coques pour un accès complet",
  "proposal.tower.title": "Tour verticale",
  "proposal.tower.description": "PCB glissés dans des rails internes et un socle",
  "proposal.open.title": "Sans couvercle",
  "proposal.open.description": "Boîtier complet sans couvercle",
  "proposal.round.title": "Boîtier rond",
  "proposal.round.description": "Boîtier rond plat Ø{diameter} mm",
  "proposal.cylinder.title": "Cylindre vertical",
  "proposal.cylinder.description": "Tube Ø{diameter} mm avec rails internes pour PCB",
  "proposal.console.title": "Pupitre incliné",
  "proposal.console.description": "Face inclinée à 20° pour écran et boutons",
  "proposal.din.title": "Rail DIN 35 mm",
  "proposal.din.description": "Clip de panneau 35 mm",
  "proposal.free.title": "Boîtier libre",
  "proposal.easyeda.title": "Boîtier {name}",
  "proposal.easyeda.description": "{width}×{depth} mm • jeu {margin} mm • {pads} {padLabel} • {ports} {portLabel}",
  "proposal.easyeda.pad.one": "pastille",
  "proposal.easyeda.pad.many": "pastilles",
  "proposal.easyeda.port.one": "prise",
  "proposal.easyeda.port.many": "prises",

  // Errors
  "err.worker": "Erreur Web Worker 3D",
  "err.manifoldNotInit": "Moteur Manifold non initialisé.",
  "err.boxDims": "Dimensions du boîtier invalides.",
  "err.photoDims": "Dimensions invalides (minimum 5 × 5 × 1,6 mm).",
  "err.easyedaJson": "Fichier JSON EasyEDA invalide.",
  "err.easyedaSchematic":
    "Ce fichier est un Schéma électrique EasyEDA (pas un PCB). Ouvre l'onglet PCB dans EasyEDA puis fais Fichier → Exporter → EasyEDA...",
  "err.easyedaOutline": "Contour PCB EasyEDA introuvable (layer 10 ou BBox).",
  "err.easyedaNotPcb": "Ce fichier ne semble pas être un PCB EasyEDA (ni layer 10 ni BBox détectés).",
  "err.easyedaDims": "Dimensions du PCB EasyEDA trop petites ou invalides.",
  "err.objNoVertices": "Aucun sommet 3D trouvé dans le fichier .obj.",
  "err.zipInvalid": "Archive ZIP invalide.",
  "err.zipMethod": "Méthode de compression ZIP non supportée ({method}).",
  "err.zipNoObj": "Aucun fichier .obj trouvé dans l'archive ZIP.",
  "err.zipTooLarge": "L'archive ZIP contient trop de données décompressées.",
  "err.projectJson": "Fichier projet JSON invalide.",
  "err.projectFormat": "Format de projet non reconnu.",
  "err.projectNotCasesmith": "Ce fichier n'est pas un projet Casesmith (.casesmith.json).",
  "err.projectPcb": "Circuit PCB invalide dans le fichier projet.",
  "err.projectCustomHole": "Découpe personnalisée invalide dans le fichier projet.",
  "err.project3dSource": "Modèle 3D invalide dans le fichier projet.",
  "err.projectAutoElementEdits": "Modifications des éléments automatiques invalides dans le fichier projet.",
};

export const I18N_DICT: Record<Lang, Record<I18nKey, string>> = { en, fr };

function readInitialLang(): Lang {
  try {
    const saved = typeof localStorage !== "undefined" ? localStorage.getItem(STORAGE_KEY) : null;
    if (saved === "fr" || saved === "en") return saved;
  } catch {
    // Storage unavailable (private mode / Node test environment)
  }
  return "en";
}

let currentLang: Lang = readInitialLang();
const listeners = new Set<(lang: Lang) => void>();

export function getLang(): Lang {
  return currentLang;
}

export function setLang(next: Lang): void {
  if (next !== "en" && next !== "fr") return;
  if (next === currentLang) return;
  currentLang = next;
  try {
    if (typeof localStorage !== "undefined") localStorage.setItem(STORAGE_KEY, next);
  } catch {
    // Ignore storage errors
  }
  for (const fn of listeners) fn(next);
}

export function onLangChange(fn: (lang: Lang) => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

/** Looks up a translation key in the active language and interpolates `{var}` placeholders. */
export function t(key: I18nKey, vars?: Record<string, string | number>): string {
  let out = I18N_DICT[currentLang][key] ?? I18N_DICT.en[key];
  if (vars) {
    for (const [k, v] of Object.entries(vars)) {
      out = out.replaceAll(`{${k}}`, String(v));
    }
  }
  return out;
}

/** Applies the active language to all `[data-i18n]`, `[data-i18n-title]`, and `[data-i18n-placeholder]` elements. */
export function applyI18n(root?: ParentNode): void {
  const target: ParentNode | null = root ?? (typeof document !== "undefined" ? document : null);
  if (!target) return;

  if (typeof document !== "undefined" && document.documentElement) {
    document.documentElement.lang = currentLang;
  }

  const textNodes = target.querySelectorAll<HTMLElement>("[data-i18n]");
  for (const el of textNodes) {
    const key = el.dataset.i18n as I18nKey | undefined;
    if (key && key in I18N_DICT.en) el.textContent = t(key);
  }

  const titleNodes = target.querySelectorAll<HTMLElement>("[data-i18n-title]");
  for (const el of titleNodes) {
    const key = el.dataset.i18nTitle as I18nKey | undefined;
    if (key && key in I18N_DICT.en) el.title = t(key);
  }

  const phNodes = target.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("[data-i18n-placeholder]");
  for (const el of phNodes) {
    const key = el.dataset.i18nPlaceholder as I18nKey | undefined;
    if (key && key in I18N_DICT.en) el.placeholder = t(key);
  }
}

const CAD_ERROR_KEY_MAP: Record<CadErrorCode, I18nKey> = {
  ERR_MANIFOLD_NOT_INIT: "err.manifoldNotInit",
  ERR_BOX_DIMS: "err.boxDims",
  ERR_PHOTO_DIMS: "err.photoDims",
  ERR_EASYEDA_JSON: "err.easyedaJson",
  ERR_EASYEDA_SCHEMATIC: "err.easyedaSchematic",
  ERR_EASYEDA_OUTLINE: "err.easyedaOutline",
  ERR_EASYEDA_NOT_PCB: "err.easyedaNotPcb",
  ERR_EASYEDA_DIMS: "err.easyedaDims",
  ERR_OBJ_NO_VERTICES: "err.objNoVertices",
  ERR_ZIP_INVALID: "err.zipInvalid",
  ERR_ZIP_TOO_LARGE: "err.zipTooLarge",
  ERR_ZIP_METHOD: "err.zipMethod",
  ERR_ZIP_NO_OBJ: "err.zipNoObj",
  ERR_PROJECT_JSON: "err.projectJson",
  ERR_PROJECT_FORMAT: "err.projectFormat",
  ERR_PROJECT_NOT_CASESMITH: "err.projectNotCasesmith",
  ERR_PROJECT_PCB: "err.projectPcb",
  ERR_PROJECT_CUSTOM_HOLE: "err.projectCustomHole",
  ERR_PROJECT_3D_SOURCE: "err.project3dSource",
  ERR_PROJECT_AUTO_ELEMENT_EDITS: "err.projectAutoElementEdits",
};

/** Translates a `CadError` (or structured-cloned worker error code) into the active UI language. */
export function localizeError(err: unknown, code?: CadErrorCode): string {
  if (err instanceof CadError) {
    return t(CAD_ERROR_KEY_MAP[err.code], err.params);
  }
  if (code && code in CAD_ERROR_KEY_MAP) {
    return t(CAD_ERROR_KEY_MAP[code]);
  }
  if (err instanceof SyntaxError) {
    return t("err.easyedaJson");
  }
  return err instanceof Error ? err.message : String(err);
}

/** Dynamically localizes the face badge of an `EnclosureFeature` (`Front`/`Avant`, `Lid`/`Couvercle`, etc.). */
export function localizeFeatureFace(feature: EnclosureFeature, fallback = ""): string {
  if (feature.kind === "wall-cutout") return t(`elem.wall.${feature.wall}`);
  if (feature.kind === "lid-cutout") return t("elem.wall.lid");
  if (feature.kind === "text") {
    return feature.face === "lid" ? t("elem.wall.lid") : t(`elem.wall.${feature.face}`);
  }
  return fallback;
}

/** Dynamically localizes generated enclosure proposal titles and descriptions. */
export function localizeEnclosureProposal(proposal: EnclosureProposal): EnclosureProposal {
  let title: string | undefined;
  let description: string | undefined;
  switch (proposal.id) {
    case "snap":
      title = t("proposal.snap.title");
      description = t("proposal.snap.description");
      break;
    case "slide":
      title = t("proposal.slide.title");
      description = t("proposal.slide.description");
      break;
    case "screws":
      title = t("proposal.screws.title", {
        count: proposal.model.screwCount ?? 4,
        size: proposal.model.screwSize ?? "M3",
      });
      description = t("proposal.screws.description", {
        size: proposal.model.screwSize ?? "M3",
      });
      break;
    case "clamshell":
      title = t("proposal.clamshell.title");
      description = t("proposal.clamshell.description");
      break;
    case "tower":
    case "tower_open":
    case "tower_slide":
    case "tower_screws":
      title = t("proposal.tower.title");
      description = t("proposal.tower.description");
      break;
    case "open":
      title = t("proposal.open.title");
      description = t("proposal.open.description");
      break;
    case "round":
      title = t("proposal.round.title");
      description = t("proposal.round.description", { diameter: proposal.model.width });
      break;
    case "cylinder":
      title = t("proposal.cylinder.title");
      description = t("proposal.cylinder.description", { diameter: proposal.model.width });
      break;
    case "console":
      title = t("proposal.console.title");
      description = t("proposal.console.description");
      break;
    case "din":
      title = t("proposal.din.title");
      description = t("proposal.din.description");
      break;
    case "easyeda": {
      const metrics = proposal.description.match(
        /^(\d+(?:\.\d+)?)×(\d+(?:\.\d+)?) mm • clearance (\d+(?:\.\d+)?) mm • (\d+) pads • (\d+) ports$/,
      );
      if (metrics) {
        title = t("proposal.easyeda.title", { name: proposal.title });
        description = t("proposal.easyeda.description", {
          width: metrics[1],
          depth: metrics[2],
          margin: metrics[3],
          pads: metrics[4],
          padLabel: t(metrics[4] === "1" ? "proposal.easyeda.pad.one" : "proposal.easyeda.pad.many"),
          ports: metrics[5],
          portLabel: t(metrics[5] === "1" ? "proposal.easyeda.port.one" : "proposal.easyeda.port.many"),
        });
      }
      break;
    }
    default:
      if (proposal.id.startsWith("free_")) title = t("proposal.free.title");
  }
  return title || description
    ? { ...proposal, title: title ?? proposal.title, description: description ?? proposal.description }
    : proposal;
}

/** Dynamically localizes `label`, `sizeText`, and `faceLabel` of an auto-generated CAD element. */
export function localizeAutoElement(el: BoxAutoElement): { label: string; sizeText: string; faceLabel: string } {
  const numSuffix = el.label.match(/ #\d+$/)?.[0] ?? "";
  let label = el.label;
  let sizeText = el.sizeText;
  let faceLabel = el.faceLabel;

  if (el.id.startsWith("rib_floor_x_")) {
    label = el.label.includes("(X)") ? t("elem.ribFloorRoundX") : `${t("elem.ribFloorX")}${numSuffix}`;
    faceLabel = t("elem.wall.floor");
  } else if (el.id.startsWith("rib_floor_y_")) {
    label = el.label.includes("(Y)") ? t("elem.ribFloorRoundY") : `${t("elem.ribFloorY")}${numSuffix}`;
    faceLabel = t("elem.wall.floor");
  } else if (el.id === "gusset_fl" || el.id === "gusset_fr" || el.id === "gusset_bl" || el.id === "gusset_br") {
    const cKey = el.id.slice("gusset_".length) as "fl" | "fr" | "bl" | "br";
    label = t("elem.gusset");
    faceLabel = t(`elem.corner.${cKey}`);
  } else if (el.id.startsWith("rib_")) {
    const wall = el.id.split("_")[1] as "front" | "back" | "left" | "right";
    label = `${t("elem.ribWall")}${numSuffix}`;
    if (wall === "front" || wall === "back" || wall === "left" || wall === "right") {
      faceLabel = t(`elem.wall.${wall}`);
    }
  } else if (el.id === "vent_front" || el.id === "vent_back") {
    const wall = el.id === "vent_front" ? "front" : "back";
    label = t("elem.ventWall");
    faceLabel = t(`elem.wall.${wall}`);
    const count = parseInt(el.sizeText, 10);
    if (Number.isFinite(count)) sizeText = t("elem.ventSlots", { count });
  } else if (el.id === "vent_lid") {
    label = t("elem.ventLid");
    faceLabel = t("elem.wall.lid");
    const count = parseInt(el.sizeText, 10);
    if (Number.isFinite(count)) sizeText = t("elem.ventSlots", { count });
  } else if (el.id.startsWith("lid_screw_")) {
    const idx = Number(el.id.slice("lid_screw_".length)) + 1;
    label = t("elem.lidScrew", { index: idx });
    faceLabel = t("elem.wall.lid");
  } else if (el.id === "lid_slide_lock") {
    label = t("elem.slideLockScrew");
    faceLabel = t("elem.wall.lid");
  }

  return { label, sizeText, faceLabel };
}
