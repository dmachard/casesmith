import {
  computeAutoRoundFlat,
  suggestCylinderFlatDepth,
  type BoxForm,
  type LidStyle,
  type CornerStyle,
} from "../../cad/pcb/pcbLayout";
import {
  getHandleMetrics,
  type DividerDirection,
  type HandleStyle,
  type SlideStyle,
  type TextMode,
  type WallPattern,
  type WallSide,
} from "../../cad/enclosure/enclosure";
import {
  clonePcbSpec,
  getAllowedLids,
  hasActiveLidButtons,
  isAutoSplitLidConfig,
  isSlopedBox,
  isVerticalPcbMount,
} from "../../cad/project/project";
import { patchBoxConfig, setCornerStyle, setGasketGroove, type BoxConfigPatch } from "../../cad/project/projectStore";
import {
  proposalsSection,
  pcbMountSection,
  mountFlatBtn,
  mountVerticalBtn,
  layoutSection,
  formPillBtns,
  lidPillBtns,
  layoutColBtn,
  layoutRowBtn,
  layoutStackBtn,
  screwOptsEl,
  screwSizeBtns,
  screwCountBtns,
  screwsInvertedBtn,
  heatSetInsertsBtn,
  wallThickInput,
  floorThickInput,
  lidThickInput,
  lidClearanceInput,
  domedLidBtn,
  magnetClosureBtn,
  magnetSizeRow,
  magnetSizeBtns,
  lidChamferBtn,
  lidChamferSizeRow,
  lidChamferSizeInput,
  lidFlutesBtn,
  lidBorderBtn,
  lidRibsBtn,
  splitLidBtn,
  lidSnapLatchesBtn,
  lidBorderModeRow,
  lidBorderModeBtns,
  lidPatternRow,
  lidPatternBtns,
  lidPatternModeBtns,
  cornerToggleBtn,
  cornerOptsRow,
  cornerStyleBtns,
  cornerSizeWrap,
  cornerSizeInput,
  cylFlatDepthInput,
  cylFlatRow,
  cylFlatSideBtns,
  lidThickSection,
  slideOptsEl,
  slideStyleBtns,
  slideLockBtn,
  slideThumbBtn,
  slideScrewSizeRow,
  clamshellOptsEl,
  clamshellScrewsBtn,
  ventToggleBtn,
  lidVentBtn,
  wallVentDimsRow,
  wallVentPatternBtns,
  wallVentCountInput,
  wallVentHeightInput,
  lidVentDimsRow,
  lidVentPatternBtns,
  lidVentCountInput,
  lidVentLengthInput,
  slopedFaceBtn,
  swivelModeBtns,
  swivelOptsEl,
  hingeOptsRow,
  hingeStyleBtns,
  hingePinRow,
  hingePinDiameterInput,
  hingeLatchBtn,
  hingeLatchStyleRow,
  hingeLatchStyleBtns,
  hingeLatchEdgeRow,
  hingeLatchEdgeBtns,
  hingeCountBtns,
  hingeStopBtn,
  hingeStopAngleRow,
  hingeStopAngleInput,
  slopedAngleRow,
  slopedAngleInput,
  reinforcedBtn,
  reinforcedExteriorBtn,
  mountingTabsBtn,
  mountingTabsSizeRow,
  mountingTabsSizeBtns,
  mountingTabsPlaceBtns,
  mountingTabsCountBtns,
  keyholeMountsBtn,
  dinClipBtn,
  dinOptsRow,
  dinSizeBtns,
  dinWidthInput,
  gasketGrooveBtn,
  wallFlutesBtn,
  wallPatternRow,
  wallPatternBtns,
  wallPatternModeBtns,
  baseChamferBtn,
  baseChamferSizeRow,
  baseChamferSizeInput,
  lidPryNotchBtn,
  dividersBtn,
  dividersOptsRow,
  dividersDimsRow,
  dividerDirBtns,
  dividerCountInput,
  dividerThickInput,
  dividersRoundedBtn,
  dividersScoopBtn,
  stackableBtn,
  stackablePreviewRow,
  stackablePreviewBtns,
  feetBtn,
  feetHeightRow,
  feetCountInput,
  feetDiameterInput,
  feetHeightInput,
  feetLinkedBtn,
  mountingTabsLinkedBtn,
  handlesBtn,
  handleStyleRow,
  handleStyleBtns,
  handlePlacementRow,
  handlePlacementBtns,
  handleLinkedBtn,
  handlesDimsRow,
  handleWInput,
  handleHInput,
  freeWidthRow,
  freeWidthLabel,
  freeDepthRow,
  boxWidthInput,
  boxDepthInput,
  boxHeightInput,
  resetBoxHeightBtn,
  onClickAll,
} from "../dom";
import { hasActiveEnclosure, state } from "../state";
import {
  type MountingTabPlacement,
  type ScrewSize,
  type VentilationMode,
  type VentPattern,
} from "../../cad/enclosure/enclosure";
import { renderBoxElements } from "./elementsPanel";
import { actions } from "../actions";
import { t } from "../i18n";

function dispatchConfig(label: string, patch: BoxConfigPatch): void {
  actions.dispatchProject(patchBoxConfig(label, patch));
}

let lastCornerStyle: Exclude<CornerStyle, "square"> = "rounded";

/** Syncs all form, lid, screw, thickness, corner, and option pills with `state.doc`. */
export function renderConfigSelectors() {
  const { doc } = state;
  const sloped = isSlopedBox(doc);
  proposalsSection.style.display = hasActiveEnclosure() ? "flex" : "none";
  pcbMountSection.style.display = doc.boxForm === "box" && !sloped && doc.pcbs.length > 0 ? "flex" : "none";
  mountFlatBtn.classList.toggle("selected", !doc.verticalMount);
  mountVerticalBtn.classList.toggle("selected", doc.verticalMount);
  layoutSection.style.display = doc.pcbs.length > 1 ? "flex" : "none";

  for (const btn of formPillBtns) {
    btn.classList.toggle("selected", btn.dataset.form === doc.boxForm);
  }

  const allowed = getAllowedLids(doc.boxForm, isVerticalPcbMount(doc), sloped, hasActiveLidButtons(doc));
  for (const btn of lidPillBtns) {
    const lid = btn.dataset.lid as LidStyle;
    const ok = allowed.includes(lid);
    btn.disabled = !ok;
    btn.style.opacity = ok ? "1" : "0.35";
    btn.classList.toggle("selected", lid === doc.lidStyle);
  }

  layoutColBtn.classList.toggle("selected", doc.multiLayout === "col");
  layoutRowBtn.classList.toggle("selected", doc.multiLayout === "row");
  layoutStackBtn.classList.toggle("selected", doc.multiLayout === "stack");

  screwOptsEl.style.display =
    (doc.lidStyle === "screws" && allowed.includes("screws")) ||
    (doc.lidStyle === "clamshell" && allowed.includes("clamshell") && doc.clamshellScrews)
      ? "flex"
      : "none";
  for (const btn of screwSizeBtns) {
    btn.classList.toggle("selected", btn.dataset.size === doc.screwSize);
  }
  for (const btn of screwCountBtns) {
    btn.classList.toggle("selected", Number(btn.dataset.count) === doc.screwCount);
  }
  screwsInvertedBtn.classList.toggle("selected", doc.screwsInverted);
  heatSetInsertsBtn.classList.toggle("selected", doc.heatSetInserts);
  wallThickInput.value = String(doc.wallThickness);
  floorThickInput.value = String(doc.floorThickness);
  lidThickInput.value = String(doc.lidThickness);
  lidClearanceInput.value = String(doc.lidClearance);
  const canDome = (doc.lidStyle === "snap" || doc.lidStyle === "hinge") && doc.boxForm !== "round" && !doc.slopedFace;
  domedLidBtn.style.display = canDome ? "flex" : "none";
  domedLidBtn.classList.toggle("selected", canDome && doc.domedLid);
  magnetClosureBtn.style.display = canDome ? "flex" : "none";
  magnetClosureBtn.classList.toggle("selected", canDome && doc.magnetClosure);
  magnetSizeRow.style.display = canDome && doc.magnetClosure ? "flex" : "none";
  for (const btn of magnetSizeBtns) {
    btn.classList.toggle("selected", btn.dataset.magsize === doc.magnetSize);
  }
  lidChamferBtn.classList.toggle("selected", doc.lidChamfer);
  lidChamferSizeRow.style.display = doc.lidChamfer ? "flex" : "none";
  lidChamferSizeInput.value = String(doc.lidChamferSize);
  lidFlutesBtn.classList.toggle("selected", doc.lidFlutes);
  lidBorderBtn.classList.toggle("selected", doc.lidBorder);
  lidRibsBtn.style.display = doc.lidStyle === "slide" ? "none" : "flex";
  lidRibsBtn.classList.toggle("selected", doc.lidRibs);
  const autoSplit = isAutoSplitLidConfig(doc);
  splitLidBtn.style.display =
    !autoSplit &&
    (doc.lidStyle === "snap" ||
      doc.lidStyle === "hinge" ||
      (doc.lidRibs && doc.lidStyle !== "open" && doc.lidStyle !== "slide"))
      ? "flex"
      : "none";
  splitLidBtn.classList.toggle("selected", doc.splitLid || autoSplit);
  const splitTitleEl = splitLidBtn.querySelector<HTMLElement>(".o-title");
  if (splitTitleEl) {
    const splitKey = doc.lidStyle === "hinge" ? "lid.splitHingeGuide" : "lid.split";
    splitTitleEl.dataset.i18n = splitKey;
    splitTitleEl.textContent = t(splitKey);
  }
  lidSnapLatchesBtn.style.display = doc.lidStyle === "snap" && !doc.slopedFace ? "flex" : "none";
  lidSnapLatchesBtn.classList.toggle("selected", doc.snapLatches);
  lidBorderModeRow.style.display = doc.lidBorder ? "flex" : "none";
  for (const btn of lidBorderModeBtns) {
    btn.classList.toggle("selected", btn.dataset.bordermode === doc.lidBorderMode);
  }
  lidPatternRow.style.display = doc.lidFlutes ? "flex" : "none";
  for (const btn of lidPatternBtns) {
    btn.classList.toggle("selected", btn.dataset.pattern === doc.lidPattern);
  }
  for (const btn of lidPatternModeBtns) {
    btn.classList.toggle("selected", btn.dataset.mode === doc.lidPatternMode);
  }
  const isRound = doc.boxForm === "round";
  if (doc.cornerStyle === "rounded" || doc.cornerStyle === "chamfer") lastCornerStyle = doc.cornerStyle;
  const cornerActive = !isRound && doc.cornerStyle !== "square";
  cornerToggleBtn.disabled = isRound;
  cornerToggleBtn.style.opacity = isRound ? "0.35" : "1";
  cornerToggleBtn.classList.toggle("selected", cornerActive);
  cylFlatRow.style.display = isRound && doc.lidStyle !== "thread" ? "flex" : "none";
  for (const btn of cylFlatSideBtns) {
    const side = btn.dataset.flatside;
    btn.classList.toggle("selected", Boolean(side && doc.cylinderFlatSides.includes(side as WallSide)));
  }
  cylFlatDepthInput.value = String(doc.cylinderFlatDepth);
  cornerOptsRow.style.display = cornerActive ? "flex" : "none";
  for (const btn of cornerStyleBtns) {
    btn.classList.toggle("selected", btn.dataset.corner === doc.cornerStyle);
  }
  cornerSizeWrap.style.display = cornerActive ? "flex" : "none";
  const defCorner = doc.cornerStyle === "chamfer" ? 6 : 3;
  cornerSizeInput.value = String(doc.cornerSize ?? defCorner);
  lidThickSection.style.display = doc.lidStyle === "open" ? "none" : "flex";
  slideOptsEl.style.display = doc.lidStyle === "slide" ? "block" : "none";
  const curSlideStyle: SlideStyle = doc.slideStyle ?? (doc.slideOuter ? "outer" : "inner");
  for (const btn of slideStyleBtns) {
    btn.classList.toggle("selected", btn.dataset.slideStyle === curSlideStyle);
  }
  slideLockBtn.style.display = curSlideStyle === "inner" ? "flex" : "none";
  slideLockBtn.classList.toggle("selected", doc.slideLockScrew);
  slideThumbBtn.classList.toggle("selected", doc.slideThumbNotch);
  slideScrewSizeRow.style.display = curSlideStyle === "inner" && doc.slideLockScrew ? "flex" : "none";
  clamshellOptsEl.style.display = doc.lidStyle === "clamshell" && allowed.includes("clamshell") ? "block" : "none";
  clamshellScrewsBtn.classList.toggle("selected", doc.clamshellScrews);
  swivelOptsEl.style.display = doc.lidStyle === "swivel" && allowed.includes("swivel") ? "block" : "none";
  hingeOptsRow.style.display = doc.lidStyle === "hinge" && allowed.includes("hinge") ? "flex" : "none";
  for (const btn of hingeStyleBtns) {
    btn.classList.toggle("selected", btn.dataset.hingestyle === doc.hingeStyle);
  }
  hingePinRow.style.display = doc.hingeStyle === "pin" ? "flex" : "none";
  hingePinDiameterInput.value = String(doc.hingePinDiameter);
  hingeLatchBtn.classList.toggle("selected", doc.hingeLatch);
  hingeLatchStyleRow.style.display = doc.hingeLatch ? "flex" : "none";
  for (const btn of hingeLatchStyleBtns) {
    btn.classList.toggle("selected", btn.dataset.hingelatchstyle === doc.hingeLatchStyle);
  }
  hingeLatchEdgeRow.style.display = doc.hingeLatch ? "flex" : "none";
  for (const btn of hingeLatchEdgeBtns) {
    btn.classList.toggle("selected", btn.dataset.hingelatchedge === doc.hingeLatchEdge);
  }
  for (const btn of hingeCountBtns) {
    btn.classList.toggle("selected", Number(btn.dataset.hingecount) === doc.hingeCount);
  }
  const hingeStopOk = doc.hingeStyle !== "clip";
  hingeStopBtn.disabled = !hingeStopOk;
  hingeStopBtn.style.opacity = hingeStopOk ? "1" : "0.35";
  hingeStopBtn.title = hingeStopOk ? "" : t("lid.hingeStopUnavailable");
  hingeStopBtn.classList.toggle("selected", doc.hingeStop);
  hingeStopAngleRow.style.display = hingeStopOk && doc.hingeStop ? "flex" : "none";
  hingeStopAngleInput.value = String(doc.hingeStopAngle);
  for (const btn of swivelModeBtns) {
    btn.classList.toggle("selected", btn.dataset.swivelMode === doc.swivelMode);
  }
}

function combineVentilation(sidesOn: boolean, lidOn: boolean): VentilationMode {
  if (sidesOn && lidOn) return "both";
  if (sidesOn) return "sides";
  if (lidOn) return "lid";
  return "none";
}

/** Synchronizes sidebar enclosure dimension inputs, pill toggles, and corner controls from `state.doc` and `state.model`. */
export function syncBoxInputs() {
  const { doc } = state;
  const sidesVentOn = doc.ventilation === "sides" || doc.ventilation === "both";
  const lidVentOn = doc.ventilation === "lid" || doc.ventilation === "both";
  ventToggleBtn.classList.toggle("selected", sidesVentOn);
  wallVentDimsRow.style.display = sidesVentOn ? "flex" : "none";
  for (const btn of wallVentPatternBtns) {
    btn.classList.toggle("selected", btn.dataset.ventpat === doc.wallVentPattern);
  }
  wallVentCountInput.value = String(doc.wallVentCount);
  wallVentHeightInput.value = String(doc.wallVentHeight);
  lidVentBtn.classList.toggle("selected", lidVentOn);
  lidVentDimsRow.style.display = lidVentOn ? "flex" : "none";
  for (const btn of lidVentPatternBtns) {
    btn.classList.toggle("selected", btn.dataset.ventpat === doc.lidVentPattern);
  }
  lidVentCountInput.value = String(doc.lidVentCount);
  lidVentLengthInput.value = String(doc.lidVentLength);
  const sloped = isSlopedBox(doc);
  const hasButtons = hasActiveLidButtons(doc);
  slopedFaceBtn.style.display = doc.boxForm === "box" ? "flex" : "none";
  slopedFaceBtn.disabled = doc.boxForm === "box" && hasButtons;
  slopedFaceBtn.style.opacity = slopedFaceBtn.disabled ? "0.35" : "1";
  slopedFaceBtn.classList.toggle("selected", sloped);
  slopedAngleRow.style.display = sloped ? "flex" : "none";
  slopedAngleInput.value = String(doc.slopeAngleDeg);
  reinforcedBtn.classList.toggle("selected", doc.reinforced);
  reinforcedExteriorBtn.style.display = doc.reinforced && doc.boxForm !== "round" ? "flex" : "none";
  reinforcedExteriorBtn.classList.toggle("selected", doc.reinforcedExterior);
  mountingTabsBtn.classList.toggle("selected", doc.mountingTabs);
  mountingTabsSizeRow.style.display = doc.mountingTabs ? "flex" : "none";
  mountingTabsLinkedBtn.style.display = doc.mountingTabs ? "flex" : "none";
  mountingTabsLinkedBtn.classList.toggle("selected", doc.mountingTabLinked !== false);
  for (const btn of mountingTabsSizeBtns) {
    btn.classList.toggle("selected", btn.dataset.size === doc.mountingTabScrewSize);
  }
  for (const btn of mountingTabsPlaceBtns) {
    btn.classList.toggle("selected", btn.dataset.tabplace === doc.mountingTabPlacement);
  }
  for (const btn of mountingTabsCountBtns) {
    btn.classList.toggle("selected", Number(btn.dataset.tabcount) === doc.mountingTabCount);
  }
  keyholeMountsBtn.classList.toggle("selected", doc.keyholeMounts);
  const dinOk = !sloped && doc.boxForm === "box";
  dinClipBtn.disabled = !dinOk;
  dinClipBtn.style.opacity = dinOk ? "1" : "0.35";
  dinClipBtn.classList.toggle("selected", doc.dinRailClip);
  dinOptsRow.style.display = dinOk && doc.dinRailClip ? "flex" : "none";
  for (const btn of dinSizeBtns) {
    btn.classList.toggle("selected", Number(btn.dataset.dinsize) === doc.dinRailSize);
  }
  dinWidthInput.value = String(doc.dinClipWidth);
  gasketGrooveBtn.disabled = sloped;
  gasketGrooveBtn.style.opacity = sloped ? "0.35" : "1";
  gasketGrooveBtn.classList.toggle("selected", doc.gasketGroove);
  wallFlutesBtn.classList.toggle("selected", doc.wallFlutes);
  wallPatternRow.style.display = doc.wallFlutes ? "flex" : "none";
  for (const btn of wallPatternBtns) {
    btn.disabled = false;
    btn.style.opacity = "1";
    btn.classList.toggle("selected", btn.dataset.pattern === doc.wallPattern);
  }
  for (const btn of wallPatternModeBtns) {
    btn.classList.toggle("selected", btn.dataset.mode === doc.wallPatternMode);
  }
  baseChamferBtn.classList.toggle("selected", doc.baseChamfer);
  baseChamferSizeRow.style.display = doc.baseChamfer ? "flex" : "none";
  baseChamferSizeInput.value = String(doc.baseChamferSize);
  const pryOk = !sloped && (doc.lidStyle === "snap" || doc.lidStyle === "clamshell");
  lidPryNotchBtn.disabled = !pryOk;
  lidPryNotchBtn.style.opacity = pryOk ? "1" : "0.35";
  lidPryNotchBtn.classList.toggle("selected", doc.lidPryNotch);
  dividersBtn.disabled = sloped;
  dividersBtn.style.opacity = sloped ? "0.35" : "1";
  dividersBtn.classList.toggle("selected", doc.dividers);
  dividersOptsRow.style.display = !sloped && doc.dividers ? "flex" : "none";
  dividersDimsRow.style.display = !sloped && doc.dividers ? "flex" : "none";
  for (const btn of dividerDirBtns) {
    btn.classList.toggle("selected", btn.dataset.divdir === doc.dividerDir);
  }
  dividerCountInput.value = String(doc.dividerCount);
  dividerThickInput.value = String(doc.dividerThickness);
  dividersRoundedBtn.style.display = !sloped && doc.dividers ? "flex" : "none";
  dividersRoundedBtn.classList.toggle("selected", doc.dividerRounded);
  dividersScoopBtn.style.display = !sloped && doc.dividers ? "flex" : "none";
  dividersScoopBtn.classList.toggle("selected", doc.dividerScoop);
  stackableBtn.classList.toggle("selected", doc.stackable);
  stackablePreviewRow.style.display = doc.stackable ? "flex" : "none";
  for (const btn of stackablePreviewBtns) {
    btn.classList.toggle("selected", Number(btn.dataset.stackpreview) === state.stackPreviewCount);
  }
  feetBtn.classList.toggle("selected", doc.feet);
  feetHeightRow.style.display = doc.feet ? "flex" : "none";
  feetCountInput.value = String(doc.feetCount);
  feetDiameterInput.value = String(doc.feetDiameter);
  feetHeightInput.value = String(doc.feetHeight);
  feetLinkedBtn.style.display = doc.feet ? "flex" : "none";
  feetLinkedBtn.classList.toggle("selected", doc.feetLinked !== false);
  const handlesOk = !sloped && doc.boxForm !== "round";
  handlesBtn.disabled = !handlesOk;
  handlesBtn.style.opacity = handlesOk ? "1" : "0.35";
  handlesBtn.classList.toggle("selected", doc.handles);
  handleStyleRow.style.display = handlesOk && doc.handles ? "flex" : "none";
  handlePlacementRow.style.display = handlesOk && doc.handles ? "flex" : "none";
  const isNotchStyle = doc.handleStyle === "frontNotch";
  const placementPairs = isNotchStyle
    ? ([
        ["front", "elem.wall.front"],
        ["back", "elem.wall.back"],
      ] as const)
    : ([
        ["sides", "elem.handleWallsSides"],
        ["frontBack", "elem.handleWallsFrontBack"],
      ] as const);
  const activeHandlePlacement = doc.handlePlacement ?? (isNotchStyle ? "front" : "sides");
  handlePlacementBtns.forEach((btn, i) => {
    const pair = placementPairs[i];
    if (!pair) return;
    btn.dataset.handleplacement = pair[0];
    btn.textContent = t(pair[1]);
    btn.classList.toggle("selected", activeHandlePlacement === pair[0]);
  });
  handleLinkedBtn.style.display = handlesOk && doc.handles && !isNotchStyle ? "flex" : "none";
  handleLinkedBtn.classList.toggle("selected", doc.handleLinked !== false);
  const hingeLatchBlocksFrontNotch = doc.lidStyle === "hinge" && doc.hingeLatch && doc.handlePlacement !== "back";
  for (const btn of handleStyleBtns) {
    const blocked = btn.dataset.handlestyle === "frontNotch" && hingeLatchBlocksFrontNotch;
    btn.disabled = blocked;
    btn.style.opacity = blocked ? "0.35" : "1";
    btn.title = blocked ? t("handle.frontNotchBlockedByLatch") : "";
    btn.classList.toggle("selected", btn.dataset.handlestyle === doc.handleStyle);
  }
  handlesDimsRow.style.display = handlesOk && doc.handles ? "flex" : "none";
  const hm = getHandleMetrics(state.model);
  handleWInput.value = String(doc.handleWidth ?? hm.handleW);
  handleHInput.value = String(doc.handleHeight ?? hm.handleH);
  const isFree = doc.pcbs.length === 0 && doc.freeBox;
  freeWidthRow.style.display = isFree ? "flex" : "none";
  freeWidthLabel.textContent = doc.boxForm === "round" ? t("box.diameter") : t("box.width");
  freeDepthRow.style.display = isFree && doc.boxForm !== "round" ? "flex" : "none";
  boxWidthInput.value = String(Math.round(state.model.width * 10) / 10);
  boxDepthInput.value = String(Math.round(state.model.depth * 10) / 10);
  boxHeightInput.value = String(Math.round(state.model.height * 10) / 10);
  resetBoxHeightBtn.style.display = !isFree && doc.customHeight !== undefined ? "inline-flex" : "none";
}

function bindDimInput(
  input: HTMLInputElement,
  min: number,
  max: number,
  label: string,
  field: "customWidth" | "customDepth" | "customHeight",
): void {
  input.addEventListener("change", () => {
    const v = Number(input.value);
    if (Number.isFinite(v) && v >= min) {
      const clamped = Math.min(max, Math.max(min, Math.round(v * 10) / 10));
      dispatchConfig(label, { [field]: clamped });
      actions.recomputeProposals(true);
    } else {
      syncBoxInputs();
    }
  });
}

/** Wires click and change listeners for all enclosure form, lid, thickness, option, and dimension controls. */
const PATTERN_SVG_BODY: Record<WallPattern, string> = {
  flutes: '<path d="M4 3v14M8 3v14M12 3v14M16 3v14"/>',
  rings: '<circle cx="10" cy="10" r="2.2"/><circle cx="10" cy="10" r="5.2"/><circle cx="10" cy="10" r="8"/>',
  chevron: '<path d="M2 5l8 4 8-4M2 10l8 4 8-4M2 15l8 4 8-4"/>',
  diamond: '<path d="M10 2l8 8-8 8-8-8zM10 6l4 4-4 4-4-4z"/>',
  geo: '<rect x="2.5" y="3.5" width="15" height="13"/><path d="M2.5 3.5L10 10l7.5-6.5M2.5 16.5L10 10l7.5 6.5"/>',
  dots: '<circle cx="5" cy="5" r="1.2"/><circle cx="10" cy="5" r="1.2"/><circle cx="15" cy="5" r="1.2"/><circle cx="5" cy="10" r="1.2"/><circle cx="10" cy="10" r="1.2"/><circle cx="15" cy="10" r="1.2"/><circle cx="5" cy="15" r="1.2"/><circle cx="10" cy="15" r="1.2"/><circle cx="15" cy="15" r="1.2"/>',
  hex: '<path d="M6 3l3.5 2v4L6 11 2.5 9V5zM14 3l3.5 2v4L14 11l-3.5-2V5zM10 9l3.5 2v4L10 17l-3.5-2v-4z"/>',
  waves: '<path d="M2 5c2.7-2 5.3 2 8 0s5.3-2 8 0M2 10c2.7-2 5.3 2 8 0s5.3-2 8 0M2 15c2.7-2 5.3 2 8 0s5.3-2 8 0"/>',
  triangles: '<path d="M2 9l4-6 4 6zM10 9l4-6 4 6zM6 17l4-6 4 6z"/>',
  grid: '<path d="M2.5 7h15M2.5 13h15M7 2.5v15M13 2.5v15"/>',
  weave: '<path d="M2 5h7M11 9h7M2 13h7M11 17h7M5 9v7M15 2v7"/>',
  scales: '<path d="M2 7a4 4 0 0 0 8 0a4 4 0 0 0 8 0M6 12a4 4 0 0 0 8 0M2 16a4 4 0 0 0 8 0a4 4 0 0 0 8 0"/>',
  voronoi: '<path d="M10 2L6 7l-4 1M10 2l5 4 3 1M6 7l3 5-5 5M15 6l-6 6 5 6M9 12l7 1"/>',
};

const VENT_PATTERN_SVG_BODY: Record<VentPattern, string> = {
  slots: PATTERN_SVG_BODY.flutes,
  hex: PATTERN_SVG_BODY.hex,
  dots: PATTERN_SVG_BODY.dots,
  grid: PATTERN_SVG_BODY.grid,
  diagonal: '<path d="M3 10l7-7M5 16L16 5M10 17l7-7"/>',
};

function attachPatternPreviews(
  buttons: readonly HTMLButtonElement[],
  datasetKey: "pattern" | "ventpat" = "pattern",
  svgMap: Record<string, string> = PATTERN_SVG_BODY,
): void {
  const ns = "http://www.w3.org/2000/svg";
  for (const btn of buttons) {
    if (btn.querySelector(".pat-ico")) continue;
    const pat = btn.dataset[datasetKey];
    if (!pat || !(pat in svgMap)) continue;
    const label = document.createElement("span");
    label.className = "pat-label";
    if (btn.dataset.i18n) {
      label.dataset.i18n = btn.dataset.i18n;
      delete btn.dataset.i18n;
    }
    label.textContent = btn.textContent?.trim() ?? pat;
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("class", "pat-ico");
    svg.setAttribute("viewBox", "0 0 20 20");
    svg.setAttribute("aria-hidden", "true");
    svg.innerHTML = svgMap[pat]!;
    btn.replaceChildren(svg, label);
  }
}

export function initBoxConfigPanel(): void {
  // --- Enclosure controls & view bar ---
  onClickAll(formPillBtns, (btn) => {
    const boxForm = (btn.dataset.form as BoxForm) ?? "box";
    const patch: BoxConfigPatch = { boxForm };
    if (boxForm === "round" && state.doc.cylinderFlatSides.length === 0) {
      const autoFlat = computeAutoRoundFlat(
        state.doc.pcbs.map(clonePcbSpec),
        state.doc.multiLayout,
        state.doc.lidStyle,
        state.doc.wallThickness,
      );
      if (autoFlat) {
        patch.cylinderFlatSides = autoFlat.sides;
        patch.cylinderFlatDepth = autoFlat.depth;
      }
    }
    dispatchConfig("Change enclosure form", patch);
    actions.recomputeProposals(true);
  });
  onClickAll(lidPillBtns, (btn) => {
    if (btn.disabled) return;
    dispatchConfig("Change lid style", { lidStyle: (btn.dataset.lid as LidStyle) ?? "snap" });
    actions.recomputeProposals(true);
  });
  onClickAll(screwSizeBtns, (btn) => {
    dispatchConfig("Change screw size", { screwSize: (btn.dataset.size as ScrewSize) ?? "M3" });
    actions.recomputeProposals(true);
  });
  onClickAll(screwCountBtns, (btn) => {
    dispatchConfig("Change screw count", { screwCount: (Number(btn.dataset.count) as 2 | 4 | 6) || 4 });
    actions.recomputeProposals(true);
  });
  screwsInvertedBtn.addEventListener("click", () => {
    dispatchConfig("Toggle inverted screws", { screwsInverted: !state.doc.screwsInverted });
    actions.recomputeProposals(true);
  });
  heatSetInsertsBtn.addEventListener("click", () => {
    dispatchConfig("Toggle heat-set inserts", { heatSetInserts: !state.doc.heatSetInserts });
    actions.recomputeProposals(true);
  });
  onClickAll(slideStyleBtns, (btn) => {
    const slideStyle = (btn.dataset.slideStyle as SlideStyle) ?? "inner";
    dispatchConfig("Change slide rail style", { slideStyle, slideOuter: slideStyle === "outer" });
    actions.recomputeProposals(true);
  });
  slideLockBtn.addEventListener("click", () => {
    dispatchConfig("Toggle slide lock screw", { slideLockScrew: !state.doc.slideLockScrew });
    actions.recomputeProposals(true);
  });
  slideThumbBtn.addEventListener("click", () => {
    dispatchConfig("Toggle slide thumb notch", { slideThumbNotch: !state.doc.slideThumbNotch });
    actions.recomputeProposals(true);
  });
  clamshellScrewsBtn.addEventListener("click", () => {
    dispatchConfig("Toggle clamshell screws", { clamshellScrews: !state.doc.clamshellScrews });
    actions.recomputeProposals(true);
  });
  onClickAll(swivelModeBtns, (btn) => {
    const swivelMode = btn.dataset.swivelMode === "snap" ? "snap" : "screw";
    dispatchConfig("Change swivel pivot mode", { swivelMode });
    actions.recomputeProposals(true);
  });
  onClickAll(hingeStyleBtns, (btn) => {
    const hingeStyle = btn.dataset.hingestyle === "pin" ? "pin" : btn.dataset.hingestyle === "clip" ? "clip" : "snap";
    dispatchConfig("Change hinge style", { hingeStyle });
    actions.recomputeProposals(true);
  });
  hingeLatchBtn.addEventListener("click", () => {
    dispatchConfig("Toggle front snap-latch", { hingeLatch: !state.doc.hingeLatch });
    actions.recomputeProposals(true);
  });
  onClickAll(hingeLatchStyleBtns, (btn) => {
    const hingeLatchStyle = btn.dataset.hingelatchstyle === "pocket" ? "pocket" : "tab";
    dispatchConfig("Change front latch style", { hingeLatchStyle });
    actions.recomputeProposals(true);
  });
  onClickAll(hingeLatchEdgeBtns, (btn) => {
    const hingeLatchEdge =
      btn.dataset.hingelatchedge === "square"
        ? "square"
        : btn.dataset.hingelatchedge === "chamfer"
          ? "chamfer"
          : "rounded";
    dispatchConfig("Change front latch edges", { hingeLatchEdge });
    actions.recomputeProposals(true);
  });
  hingePinDiameterInput.addEventListener("change", () => {
    const v = Number(hingePinDiameterInput.value);
    if (Number.isFinite(v)) {
      const clamped = Math.round(Math.max(1.0, Math.min(4.0, v)) * 100) / 100;
      dispatchConfig("Change hinge pin diameter", { hingePinDiameter: clamped });
      actions.recomputeProposals(true);
    } else {
      renderConfigSelectors();
    }
  });
  onClickAll(hingeCountBtns, (btn) => {
    const raw = Number(btn.dataset.hingecount);
    const hingeCount: 1 | 2 | 3 = raw === 2 ? 2 : raw === 3 ? 3 : 1;
    dispatchConfig("Change hinge count", { hingeCount });
    actions.recomputeProposals(true);
  });
  hingeStopBtn.addEventListener("click", () => {
    if (hingeStopBtn.disabled) return;
    dispatchConfig("Toggle hinge travel stop", { hingeStop: !state.doc.hingeStop });
    actions.recomputeProposals(true);
  });
  hingeStopAngleInput.addEventListener("change", () => {
    const v = Number(hingeStopAngleInput.value);
    if (Number.isFinite(v)) {
      const clamped = Math.round(Math.max(85, Math.min(145, v)));
      dispatchConfig("Change hinge stop angle", { hingeStopAngle: clamped });
      actions.recomputeProposals(true);
    } else {
      renderConfigSelectors();
    }
  });
  wallThickInput.addEventListener("change", () => {
    const v = Number(wallThickInput.value);
    if (Number.isFinite(v)) {
      const clamped = Math.max(1.2, Math.min(6, Math.round(v * 10) / 10));
      dispatchConfig("Change wall thickness", { wallThickness: clamped });
      actions.recomputeProposals(true);
    } else {
      renderConfigSelectors();
    }
  });
  floorThickInput.addEventListener("change", () => {
    const v = Number(floorThickInput.value);
    if (Number.isFinite(v)) {
      const clamped = Math.max(1.2, Math.min(6, Math.round(v * 10) / 10));
      dispatchConfig("Change bottom thickness", { floorThickness: clamped });
      actions.recomputeProposals(true);
    } else {
      renderConfigSelectors();
    }
  });
  lidThickInput.addEventListener("change", () => {
    const v = Number(lidThickInput.value);
    if (Number.isFinite(v)) {
      const clamped = Math.max(1.2, Math.min(6, Math.round(v * 10) / 10));
      dispatchConfig("Change lid thickness", { lidThickness: clamped });
      actions.recomputeProposals(true);
    } else {
      renderConfigSelectors();
    }
  });
  lidClearanceInput.addEventListener("change", () => {
    const v = Number(lidClearanceInput.value);
    if (Number.isFinite(v)) {
      const clamped = Math.max(0.05, Math.min(1, Math.round(v * 100) / 100));
      dispatchConfig("Change lid fit clearance", { lidClearance: clamped });
      actions.recomputeProposals(true);
    } else {
      renderConfigSelectors();
    }
  });
  domedLidBtn.addEventListener("click", () => {
    dispatchConfig("Toggle domed chest lid", { domedLid: !state.doc.domedLid });
    actions.recomputeProposals(true);
  });
  magnetClosureBtn.addEventListener("click", () => {
    dispatchConfig("Toggle magnetic closure", { magnetClosure: !state.doc.magnetClosure });
    actions.recomputeProposals(true);
  });
  for (const btn of magnetSizeBtns) {
    btn.addEventListener("click", () => {
      const magnetSize = btn.dataset.magsize === "8x3" ? "8x3" : "6x2";
      dispatchConfig("Change magnet size", { magnetSize });
      actions.recomputeProposals(true);
    });
  }
  lidChamferBtn.addEventListener("click", () => {
    dispatchConfig("Toggle lid chamfer", { lidChamfer: !state.doc.lidChamfer });
    actions.recomputeProposals(true);
  });
  lidChamferSizeInput.addEventListener("change", () => {
    const v = Number(lidChamferSizeInput.value);
    if (Number.isFinite(v)) {
      const clamped = Math.round(Math.max(0.2, Math.min(2, v)) * 10) / 10;
      dispatchConfig("Change lid chamfer size", { lidChamferSize: clamped });
      actions.recomputeProposals(true);
    } else {
      renderConfigSelectors();
    }
  });
  lidFlutesBtn.addEventListener("click", () => {
    dispatchConfig("Toggle lid pattern", { lidFlutes: !state.doc.lidFlutes });
    actions.recomputeProposals(true);
  });
  lidBorderBtn.addEventListener("click", () => {
    dispatchConfig("Toggle lid border", { lidBorder: !state.doc.lidBorder });
    actions.recomputeProposals(true);
  });
  lidRibsBtn.addEventListener("click", () => {
    dispatchConfig("Toggle lid stiffening ribs", { lidRibs: !state.doc.lidRibs });
    actions.recomputeProposals(true);
  });
  splitLidBtn.addEventListener("click", () => {
    dispatchConfig("Toggle 2-part snap lid", { splitLid: !state.doc.splitLid });
    actions.recomputeProposals(true);
  });
  lidSnapLatchesBtn.addEventListener("click", () => {
    dispatchConfig("Toggle snap latches", { snapLatches: !state.doc.snapLatches });
    actions.recomputeProposals(true);
  });
  onClickAll(lidBorderModeBtns, (btn) => {
    const next = btn.dataset.bordermode === "engrave" ? "engrave" : "emboss";
    dispatchConfig("Change lid border mode", { lidBorderMode: next });
    actions.recomputeProposals(true);
  });
  onClickAll(lidPatternBtns, (btn) => {
    const next = (btn.dataset.pattern as WallPattern) ?? "flutes";
    dispatchConfig("Change lid pattern", { lidPattern: next });
    actions.recomputeProposals(true);
  });
  attachPatternPreviews(wallPatternBtns);
  attachPatternPreviews(lidPatternBtns);
  attachPatternPreviews(wallVentPatternBtns, "ventpat", VENT_PATTERN_SVG_BODY);
  attachPatternPreviews(lidVentPatternBtns, "ventpat", VENT_PATTERN_SVG_BODY);
  onClickAll(lidPatternModeBtns, (btn) => {
    const next = (btn.dataset.mode as TextMode) ?? "engrave";
    dispatchConfig("Change lid pattern mode", { lidPatternMode: next });
    actions.recomputeProposals(true);
  });
  mountFlatBtn.addEventListener("click", () => {
    dispatchConfig("Set flat PCB mounting", { verticalMount: false });
    actions.recomputeProposals(true);
  });
  mountVerticalBtn.addEventListener("click", () => {
    dispatchConfig("Set vertical PCB mounting", { verticalMount: true });
    actions.recomputeProposals(true);
  });
  layoutColBtn.addEventListener("click", () => {
    dispatchConfig("Set column layout", { multiLayout: "col" });
    actions.recomputeProposals(true);
  });
  layoutRowBtn.addEventListener("click", () => {
    dispatchConfig("Set row layout", { multiLayout: "row" });
    actions.recomputeProposals(true);
  });
  layoutStackBtn.addEventListener("click", () => {
    dispatchConfig("Set stacked layout", { multiLayout: "stack" });
    actions.recomputeProposals(true);
  });
  const setVent = (next: VentilationMode) => {
    dispatchConfig("Change ventilation", { ventilation: next });
    state.model.ventilation = next;
    syncBoxInputs();
    renderBoxElements();
    actions.rebuild3D();
  };
  ventToggleBtn.addEventListener("click", () => {
    const cur = state.doc.ventilation;
    const sidesOn = cur === "sides" || cur === "both";
    const lidOn = cur === "lid" || cur === "both";
    setVent(combineVentilation(!sidesOn, lidOn));
  });
  lidVentBtn.addEventListener("click", () => {
    const cur = state.doc.ventilation;
    const sidesOn = cur === "sides" || cur === "both";
    const lidOn = cur === "lid" || cur === "both";
    setVent(combineVentilation(sidesOn, !lidOn));
  });
  onClickAll(wallVentPatternBtns, (btn) => {
    const pat = (btn.dataset.ventpat as VentPattern) ?? "slots";
    dispatchConfig("Change wall vent pattern", { wallVentPattern: pat });
    actions.recomputeProposals(true);
  });
  onClickAll(lidVentPatternBtns, (btn) => {
    const pat = (btn.dataset.ventpat as VentPattern) ?? "slots";
    dispatchConfig("Change lid vent pattern", { lidVentPattern: pat });
    actions.recomputeProposals(true);
  });
  wallVentCountInput.addEventListener("change", () => {
    const v = Math.max(1, Math.min(30, Math.round(Number(wallVentCountInput.value) || 10)));
    dispatchConfig("Change wall vent count", { wallVentCount: v });
    actions.recomputeProposals(true);
  });
  wallVentHeightInput.addEventListener("change", () => {
    const v = Math.max(4, Math.min(80, Math.round((Number(wallVentHeightInput.value) || 8) * 10) / 10));
    dispatchConfig("Change wall vent height", { wallVentHeight: v });
    actions.recomputeProposals(true);
  });
  lidVentCountInput.addEventListener("change", () => {
    const v = Math.max(1, Math.min(24, Math.round(Number(lidVentCountInput.value) || 8)));
    dispatchConfig("Change lid vent count", { lidVentCount: v });
    actions.recomputeProposals(true);
  });
  lidVentLengthInput.addEventListener("change", () => {
    const v = Math.max(6, Math.min(120, Math.round((Number(lidVentLengthInput.value) || 34) * 10) / 10));
    dispatchConfig("Change lid vent length", { lidVentLength: v });
    actions.recomputeProposals(true);
  });
  slopedFaceBtn.addEventListener("click", () => {
    if (slopedFaceBtn.disabled) return;
    dispatchConfig("Toggle sloped face", { slopedFace: !state.doc.slopedFace });
    actions.recomputeProposals(true);
  });
  slopedAngleInput.addEventListener("change", () => {
    const v = Number(slopedAngleInput.value);
    if (Number.isFinite(v)) {
      const clamped = Math.max(5, Math.min(35, Math.round(v)));
      dispatchConfig("Change slope angle", { slopeAngleDeg: clamped });
      actions.recomputeProposals(true);
    } else {
      syncBoxInputs();
    }
  });
  reinforcedBtn.addEventListener("click", () => {
    dispatchConfig("Toggle reinforcement", { reinforced: !state.doc.reinforced });
    actions.recomputeProposals(true);
  });
  reinforcedExteriorBtn.addEventListener("click", () => {
    dispatchConfig("Toggle exterior reinforcement", { reinforcedExterior: !state.doc.reinforcedExterior });
    actions.recomputeProposals(true);
  });
  wallFlutesBtn.addEventListener("click", () => {
    dispatchConfig("Toggle wall pattern", { wallFlutes: !state.doc.wallFlutes });
    actions.recomputeProposals(true);
  });
  onClickAll(wallPatternBtns, (btn) => {
    const next = (btn.dataset.pattern as WallPattern) ?? "flutes";
    dispatchConfig("Change wall pattern", { wallPattern: next });
    actions.recomputeProposals(true);
  });
  onClickAll(wallPatternModeBtns, (btn) => {
    const next = (btn.dataset.mode as TextMode) ?? "engrave";
    dispatchConfig("Change wall pattern mode", { wallPatternMode: next });
    actions.recomputeProposals(true);
  });
  baseChamferBtn.addEventListener("click", () => {
    dispatchConfig("Toggle base chamfer", { baseChamfer: !state.doc.baseChamfer });
    actions.recomputeProposals(true);
  });
  baseChamferSizeInput.addEventListener("change", () => {
    const v = Number(baseChamferSizeInput.value);
    if (Number.isFinite(v)) {
      const clamped = Math.max(0.2, Math.min(2, Math.round(v * 10) / 10));
      dispatchConfig("Change base chamfer size", { baseChamferSize: clamped });
      actions.recomputeProposals(true);
    } else {
      syncBoxInputs();
    }
  });
  lidPryNotchBtn.addEventListener("click", () => {
    if (lidPryNotchBtn.disabled) return;
    dispatchConfig("Toggle lid pry notch", { lidPryNotch: !state.doc.lidPryNotch });
    actions.recomputeProposals(true);
  });
  dividersBtn.addEventListener("click", () => {
    if (dividersBtn.disabled) return;
    dispatchConfig("Toggle dividers", { dividers: !state.doc.dividers });
    actions.recomputeProposals(true);
  });
  onClickAll(dividerDirBtns, (btn) => {
    const next = (btn.dataset.divdir as DividerDirection) ?? "vertical";
    dispatchConfig("Change divider direction", { dividerDir: next });
    actions.recomputeProposals(true);
  });
  dividerCountInput.addEventListener("change", () => {
    const v = Number(dividerCountInput.value);
    if (Number.isFinite(v)) {
      const clamped = Math.max(2, Math.min(10, Math.round(v)));
      dispatchConfig("Change divider count", { dividerCount: clamped });
      actions.recomputeProposals(true);
    } else {
      renderConfigSelectors();
    }
  });
  dividerThickInput.addEventListener("change", () => {
    const v = Number(dividerThickInput.value);
    if (Number.isFinite(v)) {
      const clamped = Math.round(Math.max(0.8, Math.min(4, v)) * 10) / 10;
      dispatchConfig("Change divider thickness", { dividerThickness: clamped });
      actions.recomputeProposals(true);
    } else {
      renderConfigSelectors();
    }
  });
  dividersRoundedBtn.addEventListener("click", () => {
    dispatchConfig("Toggle rounded dividers", { dividerRounded: !state.doc.dividerRounded });
    actions.recomputeProposals(true);
  });
  dividersScoopBtn.addEventListener("click", () => {
    dispatchConfig("Toggle divider finger scoop", { dividerScoop: !state.doc.dividerScoop });
    actions.recomputeProposals(true);
  });
  stackableBtn.addEventListener("click", () => {
    const next = !state.doc.stackable;
    dispatchConfig("Toggle stackable", { stackable: next, feet: next ? false : state.doc.feet });
    actions.recomputeProposals(true);
    actions.refreshStackPreview();
  });
  for (const btn of stackablePreviewBtns) {
    btn.addEventListener("click", () => {
      const count = Number(btn.dataset.stackpreview);
      state.stackPreviewCount = count === 1 || count === 2 ? count : 0;
      for (const b of stackablePreviewBtns) {
        b.classList.toggle("selected", Number(b.dataset.stackpreview) === state.stackPreviewCount);
      }
      actions.refreshStackPreview();
    });
  }
  feetBtn.addEventListener("click", () => {
    const next = !state.doc.feet;
    dispatchConfig("Toggle snap-in feet", { feet: next, stackable: next ? false : state.doc.stackable });
    actions.recomputeProposals(true);
  });
  feetCountInput.addEventListener("change", () => {
    const v = Number(feetCountInput.value);
    if (Number.isFinite(v)) {
      const clamped = Math.round(Math.max(2, Math.min(8, v)));
      dispatchConfig("Change feet count", { feetCount: clamped });
      actions.recomputeProposals(true);
    } else {
      renderConfigSelectors();
    }
  });
  feetDiameterInput.addEventListener("change", () => {
    const v = Number(feetDiameterInput.value);
    if (Number.isFinite(v)) {
      const clamped = Math.round(Math.max(6, Math.min(25, v)) * 10) / 10;
      dispatchConfig("Change feet diameter", { feetDiameter: clamped });
      actions.recomputeProposals(true);
    } else {
      renderConfigSelectors();
    }
  });
  feetHeightInput.addEventListener("change", () => {
    const v = Number(feetHeightInput.value);
    if (Number.isFinite(v)) {
      const clamped = Math.round(Math.max(2, Math.min(12, v)) * 10) / 10;
      dispatchConfig("Change feet height", { feetHeight: clamped });
      actions.recomputeProposals(true);
    } else {
      renderConfigSelectors();
    }
  });
  handlesBtn.addEventListener("click", () => {
    if (handlesBtn.disabled) return;
    dispatchConfig("Toggle side handles", { handles: !state.doc.handles });
    actions.recomputeProposals(true);
  });
  onClickAll(handleStyleBtns, (btn) => {
    if (btn.disabled) return;
    const handleStyle = (btn.dataset.handlestyle as HandleStyle) || "side";
    dispatchConfig("Change handle style", { handleStyle, handlePlacement: undefined });
    actions.recomputeProposals(true);
  });
  onClickAll(handlePlacementBtns, (btn) => {
    const val = btn.dataset.handleplacement as "sides" | "frontBack" | "front" | "back" | undefined;
    if (!val) return;
    dispatchConfig("Change handle wall placement", { handlePlacement: val });
    actions.recomputeProposals(true);
  });
  handleLinkedBtn.addEventListener("click", () => {
    dispatchConfig("Toggle handle mirror link", { handleLinked: state.doc.handleLinked === false });
    actions.recomputeProposals(true);
  });
  mountingTabsLinkedBtn.addEventListener("click", () => {
    dispatchConfig("Toggle mounting tab link", { mountingTabLinked: state.doc.mountingTabLinked === false });
    actions.recomputeProposals(true);
  });
  feetLinkedBtn.addEventListener("click", () => {
    dispatchConfig("Toggle feet link", { feetLinked: state.doc.feetLinked === false });
    actions.recomputeProposals(true);
  });
  handleWInput.addEventListener("change", () => {
    const v = Number(handleWInput.value);
    if (Number.isFinite(v)) {
      const clamped = Math.round(Math.max(10, Math.min(80, v)) * 10) / 10;
      dispatchConfig("Change handle width", { handleWidth: clamped });
      actions.recomputeProposals(true);
    } else {
      renderConfigSelectors();
    }
  });
  handleHInput.addEventListener("change", () => {
    const v = Number(handleHInput.value);
    if (Number.isFinite(v)) {
      const clamped = Math.round(Math.max(5, Math.min(25, v)) * 10) / 10;
      dispatchConfig("Change handle height", { handleHeight: clamped });
      actions.recomputeProposals(true);
    } else {
      renderConfigSelectors();
    }
  });
  mountingTabsBtn.addEventListener("click", () => {
    const next = !state.doc.mountingTabs;
    dispatchConfig("Toggle mounting tabs", { mountingTabs: next });
    state.model.mountingTabs = next;
    syncBoxInputs();
    renderBoxElements();
    actions.rebuild3D();
  });
  onClickAll(mountingTabsSizeBtns, (btn) => {
    const sz = (btn.dataset.size as ScrewSize) ?? "M4";
    dispatchConfig("Change mounting tab screw size", { mountingTabScrewSize: sz });
    state.model.mountingTabScrewSize = sz;
    syncBoxInputs();
    renderBoxElements();
    actions.rebuild3D();
  });
  onClickAll(mountingTabsPlaceBtns, (btn) => {
    const pl: MountingTabPlacement = btn.dataset.tabplace === "frontBack" ? "frontBack" : "sides";
    dispatchConfig("Change mounting tab placement", { mountingTabPlacement: pl });
    state.model.mountingTabPlacement = pl;
    syncBoxInputs();
    renderBoxElements();
    actions.rebuild3D();
  });
  onClickAll(mountingTabsCountBtns, (btn) => {
    const cnt: 2 | 4 = Number(btn.dataset.tabcount) === 4 ? 4 : 2;
    dispatchConfig("Change mounting tab count", { mountingTabCount: cnt });
    state.model.mountingTabCount = cnt;
    syncBoxInputs();
    renderBoxElements();
    actions.rebuild3D();
  });
  keyholeMountsBtn.addEventListener("click", () => {
    const next = !state.doc.keyholeMounts;
    dispatchConfig("Toggle keyhole mounts", { keyholeMounts: next });
    state.model.keyholeMounts = next || undefined;
    syncBoxInputs();
    renderBoxElements();
    actions.rebuild3D();
  });
  dinClipBtn.addEventListener("click", () => {
    if (dinClipBtn.disabled) return;
    dispatchConfig("Toggle DIN rail clip", { dinRailClip: !state.doc.dinRailClip });
    actions.recomputeProposals(true);
  });
  onClickAll(dinSizeBtns, (btn) => {
    const size = Number(btn.dataset.dinsize) === 15 ? 15 : 35;
    dispatchConfig("Change DIN rail size", { dinRailSize: size });
    actions.recomputeProposals(true);
  });
  dinWidthInput.addEventListener("change", () => {
    const v = Number(dinWidthInput.value);
    if (Number.isFinite(v)) {
      const clamped = Math.round(Math.max(10, Math.min(40, v)));
      dispatchConfig("Change DIN clip width", { dinClipWidth: clamped });
      actions.recomputeProposals(true);
    } else {
      renderConfigSelectors();
    }
  });
  gasketGrooveBtn.addEventListener("click", () => {
    if (gasketGrooveBtn.disabled) return;
    actions.dispatchProject(setGasketGroove(!state.doc.gasketGroove));
    actions.recomputeProposals(true);
  });
  bindDimInput(boxWidthInput, 20, 300, "Change enclosure width", "customWidth");
  bindDimInput(boxDepthInput, 20, 300, "Change enclosure depth", "customDepth");
  bindDimInput(boxHeightInput, 12, 250, "Change enclosure height", "customHeight");
  resetBoxHeightBtn.addEventListener("click", () => {
    dispatchConfig("Reset enclosure height", { customHeight: undefined });
    actions.recomputeProposals(true);
  });
  cornerToggleBtn.addEventListener("click", () => {
    if (cornerToggleBtn.disabled) return;
    const next: CornerStyle = state.doc.cornerStyle === "square" ? lastCornerStyle : "square";
    actions.dispatchProject(setCornerStyle(next));
    actions.recomputeProposals(true);
  });
  onClickAll(cornerStyleBtns, (btn) => {
    const next = btn.dataset.corner as CornerStyle;
    if (!next || next === state.doc.cornerStyle) return;
    if (next !== "square") lastCornerStyle = next;
    actions.dispatchProject(setCornerStyle(next));
    actions.recomputeProposals(true);
  });
  cornerSizeInput.addEventListener("change", () => {
    const v = Number(cornerSizeInput.value);
    if (Number.isFinite(v) && v >= 1) {
      const cornerSize = Math.min(20, Math.max(1, Math.round(v * 10) / 10));
      dispatchConfig("Change corner size", { cornerSize });
      actions.recomputeProposals(true);
    }
  });
  for (const btn of cylFlatSideBtns) {
    btn.addEventListener("click", () => {
      const side = btn.dataset.flatside as WallSide | undefined;
      if (!side) return;
      const cur = state.doc.cylinderFlatSides;
      const adding = !cur.includes(side);
      const next = adding ? [...cur, side] : cur.filter((s) => s !== side);
      const patch: BoxConfigPatch = { cylinderFlatSides: next };
      if (adding && state.activePlacements.length > 0) {
        const pl = state.activePlacements[0]!;
        const isManual = Boolean(state.doc.pcbs[0]?.manualPos);
        patch.cylinderFlatDepth = suggestCylinderFlatDepth(state.model, pl, side, isManual);
      }
      dispatchConfig("Toggle round flat wall", patch);
      actions.recomputeProposals(true);
    });
  }
  cylFlatDepthInput.addEventListener("change", () => {
    const v = Number(cylFlatDepthInput.value);
    if (Number.isFinite(v) && v >= 2) {
      const cylinderFlatDepth = Math.min(40, Math.max(2, Math.round(v * 10) / 10));
      dispatchConfig("Change flat wall depth", { cylinderFlatDepth });
      actions.recomputeProposals(true);
    }
  });
}
