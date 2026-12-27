import { type LidStyle, type CornerStyle } from "../../cad/pcb/pcbLayout";
import {
  getHandleMetrics,
  LID_CAPABILITIES,
  type SlideStyle,
  type VentilationMode,
  type WallSide,
} from "../../cad/enclosure/enclosure";
import { r1 } from "../../cad/math";
import {
  getAllowedLids,
  hasActiveLidButtons,
  hasWallMountedAttachment,
  isAutoSplitLidConfig,
  isSlopedBox,
  isVerticalPcbMount,
} from "../../cad/project/project";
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
  lidButtonSleevesBtn,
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
} from "../dom";
import { hasActiveEnclosure, state } from "../state";
import { t } from "../i18n";

export let lastCornerStyle: Exclude<CornerStyle, "square"> = "rounded";

export function setLastCornerStyle(style: Exclude<CornerStyle, "square">): void {
  lastCornerStyle = style;
}

export function combineVentilation(sidesOn: boolean, lidOn: boolean): VentilationMode {
  if (sidesOn && lidOn) return "both";
  if (sidesOn) return "sides";
  if (lidOn) return "lid";
  return "none";
}

function showEl(el: HTMLElement, visible: boolean, display = "flex"): void {
  el.style.display = visible ? display : "none";
}

function setBtnEnabled(btn: HTMLButtonElement, enabled: boolean, title = ""): void {
  btn.disabled = !enabled;
  btn.style.opacity = enabled ? "1" : "0.35";
  if (title || !enabled) btn.title = enabled ? "" : title;
}

function selectByData(btns: Iterable<HTMLButtonElement>, key: string, activeValue: string): void {
  for (const btn of btns) {
    btn.classList.toggle("selected", btn.dataset[key] === activeValue);
  }
}

function selectByNumericData(btns: Iterable<HTMLButtonElement>, key: string, activeValue: number): void {
  for (const btn of btns) {
    btn.classList.toggle("selected", Number(btn.dataset[key]) === activeValue);
  }
}

function syncFormAndLidPills(allowed: readonly LidStyle[], sloped: boolean): void {
  const { doc } = state;
  showEl(proposalsSection, hasActiveEnclosure());
  showEl(pcbMountSection, doc.boxForm === "box" && !sloped && doc.pcbs.length > 0);
  mountFlatBtn.classList.toggle("selected", !doc.verticalMount);
  mountVerticalBtn.classList.toggle("selected", doc.verticalMount);
  showEl(layoutSection, doc.pcbs.length > 1);
  selectByData(formPillBtns, "form", doc.boxForm);

  for (const btn of lidPillBtns) {
    const lid = btn.dataset.lid as LidStyle;
    setBtnEnabled(btn, allowed.includes(lid));
    btn.classList.toggle("selected", lid === doc.lidStyle);
  }
  layoutColBtn.classList.toggle("selected", doc.multiLayout === "col");
  layoutRowBtn.classList.toggle("selected", doc.multiLayout === "row");
  layoutStackBtn.classList.toggle("selected", doc.multiLayout === "stack");
}

function syncLidSplitButton(doc: typeof state.doc): void {
  const autoSplit = isAutoSplitLidConfig(doc);
  const cap = LID_CAPABILITIES[doc.lidStyle];
  const canSplit = !autoSplit && (cap.supportsSplitAlways || (doc.lidRibs && cap.supportsSplitWithRibs));
  showEl(splitLidBtn, canSplit);
  splitLidBtn.classList.toggle("selected", doc.splitLid || autoSplit);
  const splitTitleEl = splitLidBtn.querySelector<HTMLElement>(".o-title");
  if (splitTitleEl) {
    const splitKey = doc.lidStyle === "hinge" ? "lid.splitHingeGuide" : "lid.split";
    splitTitleEl.dataset.i18n = splitKey;
    splitTitleEl.textContent = t(splitKey);
  }
}

function syncLidSurfaceControls(): void {
  const { doc } = state;
  const cap = LID_CAPABILITIES[doc.lidStyle];
  const canDome = cap.supportsDomeAndMagnets && doc.boxForm !== "round" && !doc.slopedFace;
  showEl(domedLidBtn, canDome);
  domedLidBtn.classList.toggle("selected", canDome && doc.domedLid);
  showEl(magnetClosureBtn, canDome);
  magnetClosureBtn.classList.toggle("selected", canDome && doc.magnetClosure);
  showEl(magnetSizeRow, canDome && doc.magnetClosure);
  selectByData(magnetSizeBtns, "magsize", doc.magnetSize);

  lidChamferBtn.classList.toggle("selected", doc.lidChamfer);
  showEl(lidChamferSizeRow, doc.lidChamfer);
  lidChamferSizeInput.value = String(doc.lidChamferSize);
  lidFlutesBtn.classList.toggle("selected", doc.lidFlutes);
  lidBorderBtn.classList.toggle("selected", doc.lidBorder);
  showEl(lidRibsBtn, cap.supportsRibs);
  lidRibsBtn.classList.toggle("selected", doc.lidRibs);
  syncLidSplitButton(doc);
  showEl(lidSnapLatchesBtn, cap.supportsSnapLatches && !doc.slopedFace);
  lidSnapLatchesBtn.classList.toggle("selected", doc.snapLatches);
  showEl(lidBorderModeRow, doc.lidBorder);
  selectByData(lidBorderModeBtns, "bordermode", doc.lidBorderMode);
  showEl(lidPatternRow, doc.lidFlutes);
  selectByData(lidPatternBtns, "pattern", doc.lidPattern);
  selectByData(lidPatternModeBtns, "mode", doc.lidPatternMode);
}

function syncCornerControls(): void {
  const { doc } = state;
  const isRound = doc.boxForm === "round";
  if (doc.cornerStyle === "rounded" || doc.cornerStyle === "chamfer") lastCornerStyle = doc.cornerStyle;
  const cornerActive = !isRound && doc.cornerStyle !== "square";
  setBtnEnabled(cornerToggleBtn, !isRound);
  cornerToggleBtn.classList.toggle("selected", cornerActive);
  showEl(cylFlatRow, isRound && LID_CAPABILITIES[doc.lidStyle].supportsCylinderFlat);
  for (const btn of cylFlatSideBtns) {
    const side = btn.dataset.flatside;
    btn.classList.toggle("selected", Boolean(side && doc.cylinderFlatSides.includes(side as WallSide)));
  }
  cylFlatDepthInput.value = String(doc.cylinderFlatDepth);
  showEl(cornerOptsRow, cornerActive);
  selectByData(cornerStyleBtns, "corner", doc.cornerStyle);
  showEl(cornerSizeWrap, cornerActive);
  cornerSizeInput.value = String(doc.cornerSize ?? (doc.cornerStyle === "chamfer" ? 6 : 3));
}

function syncClosureOptionSections(allowed: readonly LidStyle[]): void {
  const { doc } = state;
  const showScrews =
    (doc.lidStyle === "screws" && allowed.includes("screws")) ||
    (doc.lidStyle === "clamshell" && allowed.includes("clamshell") && doc.clamshellScrews);
  showEl(screwOptsEl, showScrews);
  selectByData(screwSizeBtns, "size", doc.screwSize);
  selectByNumericData(screwCountBtns, "count", doc.screwCount);
  screwsInvertedBtn.classList.toggle("selected", doc.screwsInverted);
  heatSetInsertsBtn.classList.toggle("selected", doc.heatSetInserts);

  showEl(lidThickSection, LID_CAPABILITIES[doc.lidStyle].hasLid);
  showEl(slideOptsEl, doc.lidStyle === "slide", "block");
  const curSlideStyle: SlideStyle = doc.slideStyle ?? (doc.slideOuter ? "outer" : "inner");
  selectByData(slideStyleBtns, "slideStyle", curSlideStyle);
  showEl(slideLockBtn, curSlideStyle === "inner");
  slideLockBtn.classList.toggle("selected", doc.slideLockScrew);
  slideThumbBtn.classList.toggle("selected", doc.slideThumbNotch);
  showEl(slideScrewSizeRow, curSlideStyle === "inner" && doc.slideLockScrew);

  showEl(clamshellOptsEl, doc.lidStyle === "clamshell" && allowed.includes("clamshell"), "block");
  clamshellScrewsBtn.classList.toggle("selected", doc.clamshellScrews);
  showEl(swivelOptsEl, doc.lidStyle === "swivel" && allowed.includes("swivel"), "block");
  selectByData(swivelModeBtns, "swivelMode", doc.swivelMode);

  showEl(hingeOptsRow, doc.lidStyle === "hinge" && allowed.includes("hinge"));
  selectByData(hingeStyleBtns, "hingestyle", doc.hingeStyle);
  showEl(hingePinRow, doc.hingeStyle === "pin");
  hingePinDiameterInput.value = String(doc.hingePinDiameter);
  hingeLatchBtn.classList.toggle("selected", doc.hingeLatch);
  showEl(hingeLatchStyleRow, doc.hingeLatch);
  selectByData(hingeLatchStyleBtns, "hingelatchstyle", doc.hingeLatchStyle);
  showEl(hingeLatchEdgeRow, doc.hingeLatch);
  selectByData(hingeLatchEdgeBtns, "hingelatchedge", doc.hingeLatchEdge);
  selectByNumericData(hingeCountBtns, "hingecount", doc.hingeCount);
  const hingeStopOk = doc.hingeStyle !== "clip";
  setBtnEnabled(hingeStopBtn, hingeStopOk, t("lid.hingeStopUnavailable"));
  hingeStopBtn.classList.toggle("selected", doc.hingeStop);
  showEl(hingeStopAngleRow, hingeStopOk && doc.hingeStop);
  hingeStopAngleInput.value = String(doc.hingeStopAngle);
}

/** Syncs all form, lid, screw, thickness, corner, and option pills with `state.doc`. */
export function renderConfigSelectors() {
  const { doc } = state;
  const sloped = isSlopedBox(doc);
  const rawAllowed = getAllowedLids(doc.boxForm, isVerticalPcbMount(doc), sloped, hasActiveLidButtons(doc));
  const allowed = hasWallMountedAttachment(doc) ? rawAllowed.filter((lid) => lid !== "clamshell") : rawAllowed;
  syncFormAndLidPills(allowed, sloped);
  wallThickInput.value = String(doc.wallThickness);
  floorThickInput.value = String(doc.floorThickness);
  lidThickInput.value = String(doc.lidThickness);
  lidClearanceInput.value = String(doc.lidClearance);
  syncLidSurfaceControls();
  syncCornerControls();
  syncClosureOptionSections(allowed);
}

function syncVentControls(): void {
  const { doc } = state;
  const sidesVentOn = doc.ventilation === "sides" || doc.ventilation === "both";
  const lidVentOn = doc.ventilation === "lid" || doc.ventilation === "both";
  ventToggleBtn.classList.toggle("selected", sidesVentOn);
  showEl(wallVentDimsRow, sidesVentOn);
  selectByData(wallVentPatternBtns, "ventpat", doc.wallVentPattern);
  wallVentCountInput.value = String(doc.wallVentCount);
  wallVentHeightInput.value = String(doc.wallVentHeight);
  lidVentBtn.classList.toggle("selected", lidVentOn);
  showEl(lidVentDimsRow, lidVentOn);
  selectByData(lidVentPatternBtns, "ventpat", doc.lidVentPattern);
  lidVentCountInput.value = String(doc.lidVentCount);
  lidVentLengthInput.value = String(doc.lidVentLength);
}

function syncMountAndDinControls(sloped: boolean): void {
  const { doc } = state;
  showEl(slopedFaceBtn, doc.boxForm === "box");
  setBtnEnabled(slopedFaceBtn, !(doc.boxForm === "box" && hasActiveLidButtons(doc)));
  slopedFaceBtn.classList.toggle("selected", sloped);
  showEl(slopedAngleRow, sloped);
  slopedAngleInput.value = String(doc.slopeAngleDeg);

  reinforcedBtn.classList.toggle("selected", doc.reinforced);
  showEl(reinforcedExteriorBtn, doc.reinforced && doc.boxForm !== "round");
  reinforcedExteriorBtn.classList.toggle("selected", doc.reinforcedExterior);
  mountingTabsBtn.classList.toggle("selected", doc.mountingTabs);
  showEl(mountingTabsSizeRow, doc.mountingTabs);
  showEl(mountingTabsLinkedBtn, doc.mountingTabs);
  mountingTabsLinkedBtn.classList.toggle("selected", doc.mountingTabLinked !== false);
  selectByData(mountingTabsSizeBtns, "size", doc.mountingTabScrewSize);
  selectByData(mountingTabsPlaceBtns, "tabplace", doc.mountingTabPlacement);
  selectByNumericData(mountingTabsCountBtns, "tabcount", doc.mountingTabCount);
  keyholeMountsBtn.classList.toggle("selected", doc.keyholeMounts);

  const dinOk = !sloped && doc.boxForm === "box";
  setBtnEnabled(dinClipBtn, dinOk);
  dinClipBtn.classList.toggle("selected", doc.dinRailClip);
  showEl(dinOptsRow, dinOk && doc.dinRailClip);
  selectByNumericData(dinSizeBtns, "dinsize", doc.dinRailSize);
  dinWidthInput.value = String(doc.dinClipWidth);
}

function syncPatternAndInteriorControls(sloped: boolean): void {
  const { doc } = state;
  setBtnEnabled(gasketGrooveBtn, !sloped);
  gasketGrooveBtn.classList.toggle("selected", doc.gasketGroove);
  wallFlutesBtn.classList.toggle("selected", doc.wallFlutes);
  showEl(wallPatternRow, doc.wallFlutes);
  for (const btn of wallPatternBtns) {
    setBtnEnabled(btn, true);
    btn.classList.toggle("selected", btn.dataset.pattern === doc.wallPattern);
  }
  selectByData(wallPatternModeBtns, "mode", doc.wallPatternMode);
  baseChamferBtn.classList.toggle("selected", doc.baseChamfer);
  showEl(baseChamferSizeRow, doc.baseChamfer);
  baseChamferSizeInput.value = String(doc.baseChamferSize);

  const pryOk = !sloped && LID_CAPABILITIES[doc.lidStyle].supportsPryNotch;
  setBtnEnabled(lidPryNotchBtn, pryOk);
  lidPryNotchBtn.classList.toggle("selected", pryOk && doc.lidPryNotch);
  const hasLidBtns = hasActiveLidButtons(doc);
  setBtnEnabled(lidButtonSleevesBtn, hasLidBtns);
  lidButtonSleevesBtn.classList.toggle("selected", hasLidBtns && doc.lidButtonSleeves !== false);

  setBtnEnabled(dividersBtn, !sloped);
  dividersBtn.classList.toggle("selected", doc.dividers);
  showEl(dividersOptsRow, !sloped && doc.dividers);
  showEl(dividersDimsRow, !sloped && doc.dividers);
  selectByData(dividerDirBtns, "divdir", doc.dividerDir);
  dividerCountInput.value = String(doc.dividerCount);
  dividerThickInput.value = String(doc.dividerThickness);
  showEl(dividersRoundedBtn, !sloped && doc.dividers);
  dividersRoundedBtn.classList.toggle("selected", doc.dividerRounded);
  showEl(dividersScoopBtn, !sloped && doc.dividers);
  dividersScoopBtn.classList.toggle("selected", doc.dividerScoop);

  setBtnEnabled(stackableBtn, !sloped);
  stackableBtn.classList.toggle("selected", doc.stackable);
  showEl(stackablePreviewRow, !sloped && doc.stackable);
  selectByNumericData(stackablePreviewBtns, "stackpreview", state.stackPreviewCount);
}

function syncHandlePlacementBtns(doc: typeof state.doc, isNotchStyle: boolean): void {
  const placementPairs = isNotchStyle
    ? ([
        ["front", "elem.wall.front"],
        ["back", "elem.wall.back"],
      ] as const)
    : ([
        ["sides", "elem.handleWallsSides"],
        ["frontBack", "elem.handleWallsFrontBack"],
      ] as const);
  const activePlacement = doc.handlePlacement ?? (isNotchStyle ? "front" : "sides");
  handlePlacementBtns.forEach((btn, i) => {
    const pair = placementPairs[i];
    if (!pair) return;
    btn.dataset.handleplacement = pair[0];
    btn.textContent = t(pair[1]);
    btn.classList.toggle("selected", activePlacement === pair[0]);
  });
}

function syncFeetAndHandleControls(sloped: boolean): void {
  const { doc } = state;
  feetBtn.classList.toggle("selected", doc.feet);
  showEl(feetHeightRow, doc.feet);
  feetCountInput.value = String(doc.feetCount);
  feetDiameterInput.value = String(doc.feetDiameter);
  feetHeightInput.value = String(doc.feetHeight);
  showEl(feetLinkedBtn, doc.feet);
  feetLinkedBtn.classList.toggle("selected", doc.feetLinked !== false);

  const handlesOk = !sloped && doc.boxForm !== "round";
  setBtnEnabled(handlesBtn, handlesOk);
  handlesBtn.classList.toggle("selected", doc.handles);
  showEl(handleStyleRow, handlesOk && doc.handles);
  showEl(handlePlacementRow, handlesOk && doc.handles);
  const isNotchStyle = doc.handleStyle === "frontNotch";
  syncHandlePlacementBtns(doc, isNotchStyle);
  showEl(handleLinkedBtn, handlesOk && doc.handles && !isNotchStyle);
  handleLinkedBtn.classList.toggle("selected", doc.handleLinked !== false);
  const hingeLatchBlocksFrontNotch = doc.lidStyle === "hinge" && doc.hingeLatch && doc.handlePlacement !== "back";
  for (const btn of handleStyleBtns) {
    const blocked = btn.dataset.handlestyle === "frontNotch" && hingeLatchBlocksFrontNotch;
    setBtnEnabled(btn, !blocked, t("handle.frontNotchBlockedByLatch"));
    btn.classList.toggle("selected", btn.dataset.handlestyle === doc.handleStyle);
  }
  showEl(handlesDimsRow, handlesOk && doc.handles);
  const hm = getHandleMetrics(state.model);
  handleWInput.value = String(doc.handleWidth ?? hm.handleW);
  handleHInput.value = String(doc.handleHeight ?? hm.handleH);
}

/** Synchronizes sidebar enclosure dimension inputs, pill toggles, and corner controls from `state.doc` and `state.model`. */
export function syncBoxInputs() {
  const { doc } = state;
  const sloped = isSlopedBox(doc);
  syncVentControls();
  syncMountAndDinControls(sloped);
  syncPatternAndInteriorControls(sloped);
  syncFeetAndHandleControls(sloped);
  for (const btn of document.querySelectorAll<HTMLButtonElement>("button[data-opt]")) {
    const key = btn.dataset.opt as keyof typeof doc | undefined;
    if (!key) continue;
    btn.classList.toggle("selected", Boolean(doc[key]));
  }
  const isFree = doc.pcbs.length === 0 && doc.freeBox;
  showEl(freeWidthRow, isFree);
  freeWidthLabel.textContent = doc.boxForm === "round" ? t("box.diameter") : t("box.width");
  showEl(freeDepthRow, isFree && doc.boxForm !== "round");
  boxWidthInput.value = String(r1(state.model.width));
  boxDepthInput.value = String(r1(state.model.depth));
  boxHeightInput.value = String(r1(state.model.height));
  const lockedFace = new Set(doc.lockedFaceDims ?? []);
  boxWidthInput.disabled = lockedFace.has("customWidth");
  boxDepthInput.disabled = lockedFace.has("customDepth");
  boxHeightInput.disabled = lockedFace.has("customHeight");
  resetBoxHeightBtn.disabled = lockedFace.has("customHeight");
  showEl(resetBoxHeightBtn, !isFree && doc.customHeight !== undefined, "inline-flex");
}
