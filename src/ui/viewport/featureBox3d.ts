import * as THREE from "three";
import {
  getConsoleSlopeMetrics,
  getSlideGrooveMetrics,
  getCylinderFlatSpec,
} from "../../cad/enclosure/enclosureMetrics";
import type { EnclosureFeature, WallSide } from "../../cad/enclosure/enclosureTypes";
import { getSmaBracketVerticalSpan } from "../../cad/enclosure/smaBracket";
import { measureTextBox } from "../../cad/enclosure/ttfFont";
import { state } from "../state";

export interface FeatureBox3D {
  center: THREE.Vector3;
  normal: THREE.Vector3;
  w: number;
  h: number;
  isRound: boolean;
  onLid: boolean;
}

export function getLidTopWorldZ(): number {
  const lidT = state.model.lidThickness ?? state.doc.lidThickness;
  if (state.lidViewMode === "flat") return lidT;
  const slope = getConsoleSlopeMetrics(state.model);
  if (slope.angleDeg > 0.1) {
    return (slope.frontH + slope.backH) / 2 + lidT + (state.lidExploded ? 15 : 0);
  }
  if (state.model.lidClosure === "slide") {
    return getSlideGrooveMetrics(state.model).grooveZ + 0.15 + lidT;
  }
  if (state.model.lidClosure === "clamshell") {
    return state.model.height + (state.lidExploded ? 15 : 0);
  }
  return state.model.height + lidT + (state.lidExploded ? 15 : 0);
}

function wallCenterAndNormal(wall: WallSide, u: number, z: number): { center: THREE.Vector3; normal: THREE.Vector3 } {
  const m = state.model;
  if (m.profileShape === "cylinder") {
    const flat = getCylinderFlatSpec(m);
    if (flat?.sides.includes(wall)) {
      const sag = flat.depth;
      if (wall === "front") return { center: new THREE.Vector3(u, sag, z), normal: new THREE.Vector3(0, -1, 0) };
      if (wall === "back")
        return { center: new THREE.Vector3(u, m.depth - sag, z), normal: new THREE.Vector3(0, 1, 0) };
      if (wall === "left") return { center: new THREE.Vector3(sag, u, z), normal: new THREE.Vector3(-1, 0, 0) };
      return { center: new THREE.Vector3(m.width - sag, u, z), normal: new THREE.Vector3(1, 0, 0) };
    }
    const R = Math.min(m.width, m.depth) / 2;
    const du = Math.max(-R + 2, Math.min(R - 2, u - R));
    const ratio = du / R;
    const ortho = Math.sqrt(Math.max(0, 1 - ratio * ratio));
    let nx = 0;
    let ny = 0;
    if (wall === "front") {
      nx = ratio;
      ny = -ortho;
    } else if (wall === "back") {
      nx = ratio;
      ny = ortho;
    } else if (wall === "left") {
      nx = -ortho;
      ny = ratio;
    } else {
      nx = ortho;
      ny = ratio;
    }
    return {
      center: new THREE.Vector3(m.width / 2 + R * nx, m.depth / 2 + R * ny, z),
      normal: new THREE.Vector3(nx, ny, 0),
    };
  }
  if (wall === "front") return { center: new THREE.Vector3(u, 0, z), normal: new THREE.Vector3(0, -1, 0) };
  if (wall === "back") return { center: new THREE.Vector3(u, m.depth, z), normal: new THREE.Vector3(0, 1, 0) };
  if (wall === "left") return { center: new THREE.Vector3(0, u, z), normal: new THREE.Vector3(-1, 0, 0) };
  return { center: new THREE.Vector3(m.width, u, z), normal: new THREE.Vector3(1, 0, 0) };
}

function computeStandoffBox3D(
  f: Extract<EnclosureFeature, { kind: "standoff" }>,
  lidOffset: { x: number; y: number },
  lidY: (y: number) => number,
): FeatureBox3D {
  if (f.face === "front" || f.face === "back" || f.face === "left" || f.face === "right") {
    const pos = f.pos ?? (f.face === "front" || f.face === "back" ? state.model.width / 2 : state.model.depth / 2);
    const { center, normal } = wallCenterAndNormal(f.face, pos, f.z ?? state.model.height / 2);
    return { center, normal, w: f.outerDiameter, h: f.outerDiameter, isRound: true, onLid: false };
  }
  const onLid = Boolean(f.onLid || f.face === "lid");
  const z = onLid ? getLidTopWorldZ() : f.side === "outer" ? 0 : (state.model.floorThickness ?? 2.4);
  return {
    center: new THREE.Vector3(onLid ? f.x + lidOffset.x : f.x, onLid ? lidY(f.y) : f.y, z),
    normal: new THREE.Vector3(0, 0, 1),
    w: f.outerDiameter,
    h: f.outerDiameter,
    isRound: true,
    onLid,
  };
}

function computeTextOrSvgBox3D(
  f: Extract<EnclosureFeature, { kind: "text" | "svg" }>,
  lidOffset: { x: number; y: number },
  lidY: (y: number) => number,
): FeatureBox3D {
  const raw =
    f.kind === "text"
      ? measureTextBox(f.text, f.fontSize, f.font ?? "sans")
      : {
          width: f.aspect >= 1 ? f.size : f.size * f.aspect,
          height: f.aspect >= 1 ? f.size / f.aspect : f.size,
        };
  const swapped = Math.abs(f.rotation ?? 0) % 180 === 90;
  const w = Math.max(4, swapped ? raw.height : raw.width);
  const h = Math.max(4, swapped ? raw.width : raw.height);
  if (f.face === "lid") {
    return {
      center: new THREE.Vector3(f.u + lidOffset.x, lidY(f.v), getLidTopWorldZ()),
      normal: new THREE.Vector3(0, 0, 1),
      w,
      h,
      isRound: false,
      onLid: true,
    };
  }
  const { center, normal } = wallCenterAndNormal(f.face, f.u, f.v);
  return { center, normal, w, h, isRound: false, onLid: false };
}

const FACE_DEFAULT_ANGLE_DEG: Record<WallSide, number> = {
  right: 0,
  back: 90,
  left: 180,
  front: -90,
};

function wallAttachmentBox3D(
  face: WallSide,
  u: number,
  v: number,
  w: number,
  h: number,
  angleDeg?: number,
): FeatureBox3D {
  const isChord = state.model.profileShape === "cylinder" && !getCylinderFlatSpec(state.model)?.sides.includes(face);
  if (isChord) {
    const deg = angleDeg ?? FACE_DEFAULT_ANGLE_DEG[face];
    const rad = (deg * Math.PI) / 180;
    const R = Math.min(state.model.width, state.model.depth) / 2;
    const nx = Math.cos(rad);
    const ny = Math.sin(rad);
    return {
      center: new THREE.Vector3(state.model.width / 2 + nx * R, state.model.depth / 2 + ny * R, v),
      normal: new THREE.Vector3(nx, ny, 0),
      w,
      h,
      isRound: false,
      onLid: false,
    };
  }
  const { center, normal } = wallCenterAndNormal(face, u, v);
  return { center, normal, w, h, isRound: false, onLid: false };
}

type Box3DResolver<K extends EnclosureFeature["kind"]> = (
  f: Extract<EnclosureFeature, { kind: K }>,
  lidOffset: { x: number; y: number },
  lidY: (y: number) => number,
) => FeatureBox3D | null;

const lidRectBox3D = (
  f: Extract<EnclosureFeature, { kind: "lid-cutout" | "lid-button" }>,
  lidOffset: { x: number; y: number },
  lidY: (y: number) => number,
): FeatureBox3D => ({
  center: new THREE.Vector3(f.x + lidOffset.x, lidY(f.y), getLidTopWorldZ()),
  normal: new THREE.Vector3(0, 0, 1),
  w: f.width,
  h: f.height,
  isRound: f.shape === "round",
  onLid: true,
});

const BOX3D_RESOLVERS: { [K in EnclosureFeature["kind"]]: Box3DResolver<K> } = {
  hole: () => null,
  cutout: () => null,
  standoff: (f, lidOffset, lidY) => computeStandoffBox3D(f, lidOffset, lidY),
  "lid-cutout": lidRectBox3D,
  "lid-button": lidRectBox3D,
  "wall-cutout": (f) => {
    const { center, normal } = wallCenterAndNormal(f.wall, f.pos, f.z);
    return { center, normal, w: f.width, h: f.height, isRound: f.shape === "round", onLid: false };
  },
  text: (f, lidOffset, lidY) => computeTextOrSvgBox3D(f, lidOffset, lidY),
  svg: (f, lidOffset, lidY) => computeTextOrSvgBox3D(f, lidOffset, lidY),
  "screen-clamp": (f, lidOffset, lidY) => {
    const swapped = Math.abs(f.rotation ?? 0) % 180 === 90;
    const w = swapped ? f.pcbHeight : f.pcbWidth;
    const h = swapped ? f.pcbWidth : f.pcbHeight;
    return f.face === "lid"
      ? {
          center: new THREE.Vector3(f.u + lidOffset.x, lidY(f.v), getLidTopWorldZ()),
          normal: new THREE.Vector3(0, 0, 1),
          w,
          h,
          isRound: false,
          onLid: true,
        }
      : wallAttachmentBox3D(f.face, f.u, f.v, w, h, f.angleDeg);
  },
  "sma-bracket": (f) => {
    const { width, totalH, centerV } = getSmaBracketVerticalSpan(f);
    return wallAttachmentBox3D(f.face, f.u, centerV, width, totalH, f.angleDeg);
  },
};

export function computeFeatureBox3D(f: EnclosureFeature, lidOffset: { x: number; y: number }): FeatureBox3D | null {
  const flatMirror = state.lidViewMode === "flat";
  const lidY = (y: number) => (flatMirror ? state.model.depth - y : y + lidOffset.y);
  const resolve = BOX3D_RESOLVERS[f.kind] as Box3DResolver<EnclosureFeature["kind"]>;
  return resolve(f, lidOffset, lidY);
}
