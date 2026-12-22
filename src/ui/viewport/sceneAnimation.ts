export function getSwivelLidTransform(
  socketX: number,
  px: number,
  py: number,
  z: number,
  theta: number,
  socketY = socketX,
): { position: [number, number, number]; rotation: [number, number, number] } {
  const c = Math.cos(theta);
  const s = Math.sin(theta);
  return {
    rotation: [Math.PI, 0, theta],
    position: [px - (socketX * c - socketY * s), py + (socketX * s + socketY * c), z],
  };
}

/**
 * Compute world position and XYZ Euler rotation for a hinged lid so that its
 * rear pin axis `(0, -yOffset, pivotZ)` stays pinned to `(0, depth + yOffset, height + lidT - pivotZ)`
 * while swinging open by `angleRad` (0 = closed, Math.PI / 4 = 45 deg open).
 */
export function getHingeLidTransform(
  depth: number,
  height: number,
  lidT: number,
  yOffset: number,
  pivotZ: number,
  angleRad: number,
): { position: [number, number, number]; rotation: [number, number, number] } {
  const rx = Math.PI - angleRad;
  const c = Math.cos(rx);
  const s = Math.sin(rx);
  return {
    rotation: [rx, 0, 0],
    position: [0, depth + yOffset - (-yOffset * c - pivotZ * s), height + lidT - pivotZ - (-yOffset * s + pivotZ * c)],
  };
}

function easeInOutQuad(t: number): number {
  return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
}

/** Returns the normalized open factor `[0, 1]` for the assembly demo animation over a 4.8s cycle. */
export function demoOpenFactorAt(elapsedMs: number): number {
  const cycle = elapsedMs % 4800;
  if (cycle < 1600) return easeInOutQuad(cycle / 1600);
  if (cycle < 2400) return 1;
  if (cycle < 4000) return easeInOutQuad(1 - (cycle - 2400) / 1600);
  return 0;
}

/**
 * Splits assembly open progress into lid and PCB factors so sliding/swinging lids
 * clear the enclosure before internal PCBs lift upward.
 */
export function getAssemblyAnimationFactors(
  openFactor: number,
  lidClosure: string | undefined,
  hasVisiblePcb: boolean,
  hasLidScrews = false,
): { lidF: number; pcbF: number; screwF: number } {
  const f = Math.max(0, Math.min(1, openFactor));
  const screwF = Math.min(1, f / 0.25);
  const restF = hasLidScrews ? Math.max(0, (f - 0.25) / 0.75) : f;
  if (!hasVisiblePcb) return { lidF: restF, pcbF: restF, screwF };
  if (lidClosure === "slide") {
    return {
      lidF: Math.min(1, restF / 0.45),
      pcbF: Math.max(0, (restF - 0.45) / 0.55),
      screwF,
    };
  }
  if (lidClosure === "swivel" || lidClosure === "hinge") {
    return {
      lidF: Math.min(1, restF / 0.5),
      pcbF: Math.max(0, (restF - 0.35) / 0.65),
      screwF,
    };
  }
  return { lidF: restF, pcbF: restF, screwF };
}

/**
 * Computes a tight isometric camera position and orbit target around the enclosure
 * so the box fills ~60–65% of the viewport regardless of its dimensions.
 */
export function computeFitCameraPose(
  width: number,
  depth: number,
  height: number,
  fovDeg: number,
  aspect: number,
): { position: [number, number, number]; target: [number, number, number] } {
  const target: [number, number, number] = [width / 2, depth / 2, height / 2];
  const radius = Math.hypot(width, depth, height + 18) / 2;
  const halfFov = (fovDeg * Math.PI) / 360;
  const hHalfFov = Math.atan(Math.tan(halfFov) * Math.max(0.5, aspect));
  const minHalfFov = Math.min(halfFov, hHalfFov);
  const dist = (radius / Math.sin(minHalfFov)) * 1.12;
  const dx = 1.15;
  const dy = -1.05;
  const dz = 0.92;
  const len = Math.hypot(dx, dy, dz);
  return {
    target,
    position: [target[0] + (dx / len) * dist, target[1] + (dy / len) * dist, target[2] + (dz / len) * dist],
  };
}
