import { type LidStyle, type CornerStyle } from "../../cad/pcb/pcbLayout";
import { getHandleMetrics, type SlideStyle, type WallSide } from "../../cad/enclosure/enclosure";
import {
  getAllowedLids,
  hasActiveLidButtons,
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
import { type VentilationMode } from "../../cad/enclosure/enclosure";
import { t } from "../i18n";

export let lastCornerStyle: Exclude<CornerStyle, "square"> = "rounded";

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

export function combineVentilation(sidesOn: boolean, lidOn: boolean): VentilationMode {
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
  stackableBtn.disabled = sloped;
  stackableBtn.style.opacity = sloped ? "0.35" : "1";
  stackableBtn.classList.toggle("selected", doc.stackable);
  stackablePreviewRow.style.display = !sloped && doc.stackable ? "flex" : "none";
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
export function setLastCornerStyle(style: Exclude<CornerStyle, "square">): void {
  lastCornerStyle = style;
}
