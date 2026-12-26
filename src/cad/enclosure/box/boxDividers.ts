import type { Manifold } from "manifold-3d";
import type { BoxAutoElement, EnclosureModel, ProfileShape } from "../enclosureTypes";
import { extrude2D, getApi, makeProfile2D, rotateAndTranslate, safeDelete } from "../manifoldPrimitives";

interface DividerBuildCtx {
  model: EnclosureModel;
  adds: Manifold[];
  innerW: number;
  innerD: number;
  innerR: number;
  shape: ProfileShape;
  angleDeg: number;
}

function addDividerHeightGroup(
  bctx: DividerBuildCtx,
  cavProf: ReturnType<typeof makeProfile2D>,
  divZ0: number,
  divH: number,
  group: BoxAutoElement[],
): void {
  const { CrossSection } = getApi();
  let divUnion: ReturnType<typeof CrossSection.union> | null = null;
  let pockets: ReturnType<typeof CrossSection.union> | null = null;
  let shrunk: ReturnType<typeof CrossSection.union> | null = null;
  let roundedPockets: ReturnType<typeof CrossSection.union> | null = null;
  let finalDivs: ReturnType<typeof CrossSection.union> | null = null;
  const divRects: ReturnType<typeof CrossSection.square>[] = [];
  try {
    for (const el of group) {
      let sq: ReturnType<typeof CrossSection.square> | null = null;
      try {
        sq = CrossSection.square([el.box.w, el.box.d], true);
        divRects.push(sq.translate([el.box.cx, el.box.cy]));
      } finally {
        safeDelete(sq);
      }
    }
    divUnion = CrossSection.union(divRects);
    if (bctx.model.dividerRounded) {
      const count = Math.max(2, bctx.model.dividerCount ?? 3);
      const minCell = Math.min(bctx.innerW / count, bctx.innerD / count);
      const rFillet = Math.min(2.5, Math.max(0.6, minCell * 0.25));
      pockets = cavProf.subtract(divUnion);
      shrunk = pockets.offset(-rFillet, "Round", 2, 16);
      roundedPockets = shrunk.offset(rFillet, "Round", 2, 16);
      finalDivs = cavProf.subtract(roundedPockets);
    } else {
      finalDivs = divUnion.intersect(cavProf);
    }
    bctx.adds.push(extrude2D(finalDivs, divH, divZ0));
  } finally {
    for (const sq of divRects) safeDelete(sq);
    safeDelete(finalDivs, roundedPockets, shrunk, pockets, divUnion);
  }
}

function addDividerScoops(bctx: DividerBuildCtx, dividerEls: BoxAutoElement[], divZ0: number): void {
  const { CrossSection, Manifold } = getApi();
  const { depth, width, wallThickness } = bctx.model;
  const yLinesMap = new Map<string, { cy: number; d: number }>();
  for (const e of dividerEls) {
    if (!e.id.startsWith("div_y_")) continue;
    const rowId = e.id.replace(/_s\d+$/, "");
    if (!yLinesMap.has(rowId)) {
      yLinesMap.set(rowId, { cy: e.box.cy, d: e.box.d });
    }
  }
  const yDivs = [...yLinesMap.values()].sort((a, b) => a.cy - b.cy);
  const yFronts = [wallThickness, ...yDivs.map((e) => e.cy + e.d / 2)];
  const yBacks = [...yDivs.map((e) => e.cy - e.d / 2), depth - wallThickness];
  const minRowD = Math.min(...yFronts.map((yf, i) => (yBacks[i] ?? depth - wallThickness) - yf));
  const scoopH = Math.min(...dividerEls.map((e) => e.box.h));
  const scoopR = Math.min(12, scoopH * 0.6, minRowD * 0.45);
  if (scoopR < 2) return;

  let sq: ReturnType<typeof CrossSection.square> | null = null;
  let sqBackRaw: ReturnType<typeof CrossSection.square> | null = null;
  let sqBack: ReturnType<typeof CrossSection.square> | null = null;
  let circRaw: ReturnType<typeof CrossSection.circle> | null = null;
  let circ: ReturnType<typeof CrossSection.circle> | null = null;
  let circBack: ReturnType<typeof CrossSection.circle> | null = null;
  let scoopSec: ReturnType<typeof CrossSection.square> | null = null;
  let scoopSecBack: ReturnType<typeof CrossSection.square> | null = null;
  let innerRaw: ReturnType<typeof makeProfile2D> | null = null;
  let innerProf: ReturnType<typeof makeProfile2D> | null = null;
  let cavSolid: ReturnType<typeof extrude2D> | null = null;
  try {
    sq = CrossSection.square([scoopR, scoopR], false);
    sqBackRaw = CrossSection.square([scoopR, scoopR], false);
    sqBack = sqBackRaw.translate([0, -scoopR]);
    circRaw = CrossSection.circle(scoopR, 24);
    circ = circRaw.translate([scoopR, scoopR]);
    circBack = circRaw.translate([scoopR, -scoopR]);
    scoopSec = sq.subtract(circ);
    scoopSecBack = sqBack.subtract(circBack);
    innerRaw = makeProfile2D(bctx.innerW, bctx.innerD, bctx.innerR, bctx.shape, bctx.angleDeg);
    innerProf = innerRaw.translate([width / 2, depth / 2]);
    cavSolid = extrude2D(innerProf, scoopH, divZ0);
    const pushScoopAt = (sec: NonNullable<typeof scoopSec>, yPos: number) => {
      let rawPrism: ReturnType<typeof extrude2D> | null = null;
      let placedPrism: ReturnType<typeof rotateAndTranslate> | null = null;
      try {
        rawPrism = Manifold.extrude(sec, bctx.innerW + 0.6);
        placedPrism = rotateAndTranslate(rawPrism, [0, -90, 0], [wallThickness + bctx.innerW + 0.3, yPos, divZ0]);
        bctx.adds.push(placedPrism.intersect(cavSolid!));
      } finally {
        safeDelete(placedPrism, rawPrism);
      }
    };
    for (const yf of yFronts) pushScoopAt(scoopSec, yf);
    for (const yb of yBacks) pushScoopAt(scoopSecBack, yb);
  } finally {
    safeDelete(cavSolid, innerProf, innerRaw, scoopSecBack, scoopSec, circBack, circ, circRaw, sqBack, sqBackRaw, sq);
  }
}

/** Builds compartment divider walls grouped by height (plus optional rounded pockets and finger scoops). */
export function addDividers(bctx: DividerBuildCtx, dividerEls: BoxAutoElement[]): void {
  if (dividerEls.length === 0 || bctx.innerW <= 6 || bctx.innerD <= 6) return;
  const { width, depth } = bctx.model;
  const divZ0 = dividerEls[0].box.z0;
  const byHeight = new Map<number, BoxAutoElement[]>();
  for (const el of dividerEls) {
    const group = byHeight.get(el.box.h);
    if (group) group.push(el);
    else byHeight.set(el.box.h, [el]);
  }
  let rawCav: ReturnType<typeof makeProfile2D> | null = null;
  let cavProf: ReturnType<typeof makeProfile2D> | null = null;
  try {
    rawCav = bctx.model.dividerRounded
      ? makeProfile2D(bctx.innerW, bctx.innerD, bctx.innerR, bctx.shape, bctx.angleDeg)
      : makeProfile2D(bctx.innerW + 0.6, bctx.innerD + 0.6, Math.max(0, bctx.innerR + 0.3), bctx.shape, bctx.angleDeg);
    cavProf = rawCav.translate([width / 2, depth / 2]);
    for (const [divH, group] of byHeight) {
      addDividerHeightGroup(bctx, cavProf, divZ0, divH, group);
    }
    if (bctx.model.dividerScoop) addDividerScoops(bctx, dividerEls, divZ0);
  } finally {
    safeDelete(cavProf, rawCav);
  }
}
