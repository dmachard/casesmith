import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { getLang, onLangChange, setLang, type Lang } from "../i18n";
import { computeFitCameraPose } from "./sceneHelpers";

export interface ThreeViewport {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  renderer: THREE.WebGLRenderer;
  controls: OrbitControls;
  resize: () => void;
  invalidate: () => void;
  setDarkTheme: (isDark: boolean) => void;
  setGridVisible: (visible: boolean) => void;
  setGroundZ: (z: number, cx?: number, cy?: number) => void;
  setTouchOrbitEnabled: (enabled: boolean) => void;
  fitToBox: (width: number, depth: number, height: number) => void;
}

/**
 * Sets up the Three.js CAD viewport (Z-up camera, studio lighting, ground grid,
 * dark/light theme switcher, resize handling, and render loop).
 */
export function createThreeViewport(pane3d: HTMLElement, onBeforeRender?: () => void): ThreeViewport {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(40, 1, 1, 1500);
  camera.position.set(178, -163, 143);
  // CAD Z-up convention so X/Y match the 2D PCB plane and Z is extrusion height
  camera.up.set(0, 0, 1);

  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  } catch (err) {
    const fallback = document.createElement("div");
    fallback.setAttribute("role", "alert");
    fallback.style.cssText =
      "display:grid;place-items:center;height:100%;padding:24px;text-align:center;color:var(--text,#e5e7eb);";
    const msg = document.createElement("p");
    msg.textContent =
      "WebGL could not be initialized. Enable hardware acceleration or try a browser with WebGL support.";
    fallback.appendChild(msg);
    pane3d.appendChild(fallback);
    throw err instanceof Error ? err : new Error("WebGL initialization failed");
  }
  renderer.localClippingEnabled = true;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  // Re-baked explicitly on scene rebuilds instead of every animation frame
  renderer.shadowMap.autoUpdate = false;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.2;
  pane3d.appendChild(renderer.domElement);

  // Work around Three.js OrbitControls calling releasePointerCapture with an uncaptured pointerId on multi-touch lift.
  const dom = renderer.domElement;
  const origReleasePointerCapture = dom.releasePointerCapture?.bind(dom);
  if (origReleasePointerCapture) {
    dom.releasePointerCapture = (pointerId: number) => {
      if (typeof dom.hasPointerCapture === "function" && !dom.hasPointerCapture(pointerId)) return;
      try {
        origReleasePointerCapture(pointerId);
      } catch (err) {
        if (!(err instanceof DOMException && err.name === "NotFoundError")) throw err;
      }
    };
  }

  const controls = new OrbitControls(camera, dom);
  controls.enableDamping = true;

  let pendingRenderFrame: number | null = null;
  let contextLost = false;
  const renderFrame = () => {
    pendingRenderFrame = null;
    if (contextLost) return;
    controls.update();
    onBeforeRender?.();
    renderer.render(scene, camera);
  };
  const invalidate = () => {
    if (contextLost) return;
    if (pendingRenderFrame === null) pendingRenderFrame = requestAnimationFrame(renderFrame);
  };
  renderer.domElement.addEventListener("webglcontextlost", (e) => {
    e.preventDefault();
    contextLost = true;
    if (pendingRenderFrame !== null) {
      cancelAnimationFrame(pendingRenderFrame);
      pendingRenderFrame = null;
    }
  });
  renderer.domElement.addEventListener("webglcontextrestored", () => {
    contextLost = false;
    renderer.shadowMap.needsUpdate = true;
    invalidate();
  });
  controls.addEventListener("change", invalidate);
  for (const event of ["pointerdown", "pointermove", "pointerup", "pointercancel", "wheel", "dblclick"]) {
    renderer.domElement.addEventListener(event, invalidate);
  }
  for (const event of ["click", "keydown", "input", "change"]) {
    window.addEventListener(event, invalidate);
  }

  scene.add(new THREE.AmbientLight(0xffffff, 0.5));
  scene.add(new THREE.HemisphereLight(0xf5f9ff, 0x2a3240, 0.75));
  const keyLight = new THREE.DirectionalLight(0xffffff, 1.45);
  keyLight.position.set(120, -100, 180);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(1024, 1024);
  keyLight.shadow.camera.near = 20;
  keyLight.shadow.camera.far = 500;
  const d = 140;
  keyLight.shadow.camera.left = -d;
  keyLight.shadow.camera.right = d;
  keyLight.shadow.camera.top = d;
  keyLight.shadow.camera.bottom = -d;
  keyLight.shadow.bias = -0.0005;
  scene.add(keyLight);
  const fillLight = new THREE.DirectionalLight(0xc8dcff, 0.55);
  fillLight.position.set(-120, 120, 80);
  scene.add(fillLight);

  // Offset shadow plane and grid slightly below groundZ to avoid z-fighting
  let groundX = 0;
  let groundY = 0;
  let groundZ = 0;
  const shadowFloor = new THREE.Mesh(new THREE.PlaneGeometry(600, 600), new THREE.ShadowMaterial({ opacity: 0.28 }));
  shadowFloor.position.z = -0.05;
  shadowFloor.receiveShadow = true;
  scene.add(shadowFloor);

  let gridVisible = true;
  let grid = new THREE.GridHelper(360, 36, 0xcbd5e1, 0xe2e8f0);
  grid.rotation.x = Math.PI / 2;
  grid.position.z = -0.06;
  scene.add(grid);

  const setGridVisible = (visible: boolean) => {
    gridVisible = visible;
    grid.visible = visible;
    invalidate();
  };

  const setGroundZ = (z: number, cx?: number, cy?: number) => {
    groundZ = z;
    if (cx !== undefined) groundX = cx;
    if (cy !== undefined) groundY = cy;
    shadowFloor.position.set(groundX, groundY, z - 0.05);
    grid.position.set(groundX, groundY, z - 0.06);
    invalidate();
  };

  const setDarkTheme = (isDark: boolean) => {
    document.body.classList.toggle("dark", isDark);
    scene.remove(grid);
    grid.geometry.dispose();
    const gm = Array.isArray(grid.material) ? grid.material : [grid.material];
    for (const m of gm) m.dispose();
    grid = new THREE.GridHelper(360, 36, isDark ? 0x3b4556 : 0xcbd5e1, isDark ? 0x242b36 : 0xe2e8f0);
    grid.rotation.x = Math.PI / 2;
    grid.position.set(groundX, groundY, groundZ - 0.06);
    grid.visible = gridVisible;
    scene.add(grid);
    invalidate();
  };

  const settingsBtn = document.getElementById("settings-btn") as HTMLButtonElement;
  const settingsPopover = document.getElementById("settings-popover")!;
  const themeBtns = Array.from(document.querySelectorAll<HTMLButtonElement>("#theme-pills .seg-btn"));
  const setSettingsOpen = (open: boolean) => {
    settingsPopover.classList.toggle("open", open);
    settingsBtn.classList.toggle("open", open);
  };
  settingsBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    setSettingsOpen(!settingsPopover.classList.contains("open"));
  });
  settingsPopover.addEventListener("click", (e) => e.stopPropagation());
  window.addEventListener("click", () => {
    if (settingsPopover.classList.contains("open")) setSettingsOpen(false);
  });
  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && settingsPopover.classList.contains("open")) setSettingsOpen(false);
  });
  for (const btn of themeBtns) {
    btn.addEventListener("click", () => {
      const isDark = btn.dataset.theme === "dark";
      for (const b of themeBtns) b.classList.toggle("selected", (b.dataset.theme === "dark") === isDark);
      setDarkTheme(isDark);
    });
  }

  const gridBtns = Array.from(document.querySelectorAll<HTMLButtonElement>("#grid-pills .seg-btn"));
  for (const btn of gridBtns) {
    btn.addEventListener("click", () => {
      const visible = btn.dataset.grid !== "hide";
      for (const b of gridBtns) b.classList.toggle("selected", (b.dataset.grid !== "hide") === visible);
      setGridVisible(visible);
    });
  }

  const langBtns = Array.from(document.querySelectorAll<HTMLButtonElement>("#lang-pills .seg-btn"));
  const syncLangPills = (lang: Lang) => {
    for (const b of langBtns) b.classList.toggle("selected", b.dataset.lang === lang);
  };
  syncLangPills(getLang());
  onLangChange(syncLangPills);
  for (const btn of langBtns) {
    btn.addEventListener("click", () => {
      const next = btn.dataset.lang;
      if (next === "en" || next === "fr") setLang(next);
    });
  }

  const resize = () => {
    const w = pane3d.clientWidth || 600;
    const h = pane3d.clientHeight || 500;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
    invalidate();
  };
  window.addEventListener("resize", resize);

  invalidate();

  const setTouchOrbitEnabled = (enabled: boolean) => {
    if (controls.touches) {
      controls.touches.ONE = enabled ? THREE.TOUCH.ROTATE : (null as unknown as THREE.TOUCH);
    }
  };

  const fitToBox = (width: number, depth: number, height: number) => {
    const { position, target } = computeFitCameraPose(width, depth, height, camera.fov, camera.aspect || 1);
    camera.position.set(position[0], position[1], position[2]);
    controls.target.set(target[0], target[1], target[2]);
    controls.update();
    invalidate();
  };

  return {
    scene,
    camera,
    renderer,
    controls,
    resize,
    invalidate,
    setDarkTheme,
    setGridVisible,
    setGroundZ,
    setTouchOrbitEnabled,
    fitToBox,
  };
}
