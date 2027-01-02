import * as THREE from 'three';
import type { RocketBuildResult, RocketSpec } from './types';

const NOSE_CAP_Y = 3.75;
const CHUTE_MOUNT_Y = 3.85;
const F9_RADIUS = 1.24;
const DRAGON_BASE_RADIUS = 1.28;

function seededNoise(i: number): number {
  const x = Math.sin(i * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

/**
 * Generates paired albedo + roughness + metalness textures for the Falcon 9 Block 5
 * first-stage booster: crisp matte off-white fuselage with authentic progressive
 * kerosene/re-entry soot streaking toward the lower engine bay, circumferential
 * tank weld seams, longitudinal LOX raceway markings, and restrained technical stencils.
 */
function createBoosterTextures(): {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  metalnessMap: THREE.CanvasTexture;
} {
  const w = 512;
  const h = 1024;

  const colCanvas = document.createElement('canvas');
  colCanvas.width = w;
  colCanvas.height = h;
  const ctx = colCanvas.getContext('2d')!;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = w;
  roughCanvas.height = h;
  const rCtx = roughCanvas.getContext('2d')!;

  const metalCanvas = document.createElement('canvas');
  metalCanvas.width = w;
  metalCanvas.height = h;
  const mCtx = metalCanvas.getContext('2d')!;

  // Base off-white thermal paint transitioning into subtle flown-booster soot lower down
  const baseGrad = ctx.createLinearGradient(0, 0, 0, h);
  baseGrad.addColorStop(0.0, '#d8d7d0');
  baseGrad.addColorStop(0.14, '#e3e2dc');
  baseGrad.addColorStop(0.42, '#dbd9d2');
  baseGrad.addColorStop(0.64, '#c4beb3');
  baseGrad.addColorStop(0.80, '#968e82');
  baseGrad.addColorStop(0.92, '#5a534c');
  baseGrad.addColorStop(1.0, '#2a2623');
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, w, h);

  // Roughness: matte painted aluminum (~0.62) roughening slightly in soot zone (~0.84)
  const roughGrad = rCtx.createLinearGradient(0, 0, 0, h);
  roughGrad.addColorStop(0.0, '#9e9e9e');
  roughGrad.addColorStop(0.60, '#a8a8a8');
  roughGrad.addColorStop(0.88, '#c8c8c8');
  roughGrad.addColorStop(1.0, '#dcdcdc');
  rCtx.fillStyle = roughGrad;
  rCtx.fillRect(0, 0, w, h);

  // Metalness: low painted aluminum hull (~0.14), slightly lower on soot
  const metalGrad = mCtx.createLinearGradient(0, 0, 0, h);
  metalGrad.addColorStop(0.0, '#262626');
  metalGrad.addColorStop(0.75, '#222222');
  metalGrad.addColorStop(1.0, '#141414');
  mCtx.fillStyle = metalGrad;
  mCtx.fillRect(0, 0, w, h);

  // Asymmetric longitudinal soot plumes rising from the engine bay (authentic Block 5 look)
  for (let i = 0; i < 64; i++) {
    const x = seededNoise(i * 7 + 1) * w;
    const plumeH = 220 + seededNoise(i * 7 + 2) * 520;
    const plumeW = 10 + seededNoise(i * 7 + 3) * 34;
    const alpha = 0.045 + seededNoise(i * 7 + 4) * 0.085;
    const g = ctx.createLinearGradient(x, h, x, h - plumeH);
    g.addColorStop(0.0, `rgba(28, 25, 22, ${alpha * 1.4})`);
    g.addColorStop(0.45, `rgba(54, 48, 42, ${alpha})`);
    g.addColorStop(1.0, 'rgba(60, 54, 46, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - plumeW * 0.5, h - plumeH, plumeW, plumeH);
  }

  // Subtle vertical LOX cryo condensation grime streaks across upper/mid tank
  for (let i = 0; i < 160; i++) {
    const x = seededNoise(i * 3 + 11) * w;
    const y = seededNoise(i * 3 + 12) * h * 0.86;
    const sw = 3 + seededNoise(i * 3 + 13) * 14;
    const sh = 24 + seededNoise(i * 5 + 14) * 110;
    ctx.fillStyle =
      i % 3 === 0 ? 'rgba(38, 35, 31, 0.045)' : 'rgba(242, 240, 234, 0.045)';
    ctx.fillRect(x, y, sw, sh);
  }

  // Crisp circumferential weld seams with subtle sunlit highlight beneath
  for (let y = 64; y < h; y += 84) {
    ctx.strokeStyle = 'rgba(34, 36, 40, 0.28)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(250, 248, 242, 0.16)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, y + 2);
    ctx.lineTo(w, y + 2);
    ctx.stroke();
  }

  // Vertical tank skin weld seams
  ctx.strokeStyle = 'rgba(38, 40, 44, 0.18)';
  ctx.lineWidth = 1.5;
  for (let x = 0; x < w; x += 64) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  }

  // Subtle dark longitudinal LOX raceway & flight-termination stripe accents
  ctx.fillStyle = 'rgba(32, 34, 38, 0.34)';
  ctx.fillRect(126, 0, 6, h);
  ctx.fillRect(382, 0, 6, h);

  // Restrained black upper thermal collar line bordering the carbon interstage
  ctx.fillStyle = '#1f2227';
  ctx.fillRect(0, 0, w, 24);
  // Subtle lower soot-blackened leg shadow scallops matching the 4 folded legs
  for (let i = 0; i < 4; i++) {
    const cx = (i + 0.5) * (w / 4);
    const sg = ctx.createRadialGradient(cx, h * 0.94, 8, cx, h * 0.90, 56);
    sg.addColorStop(0, 'rgba(22, 20, 18, 0.45)');
    sg.addColorStop(1, 'rgba(22, 20, 18, 0)');
    ctx.fillStyle = sg;
    ctx.fillRect(cx - 60, h * 0.78, 120, h * 0.22);
  }

  // Subtle vertical dark-graphite aerospace technical markings (two opposite flanks)
  ctx.save();
  ctx.fillStyle = 'rgba(26, 29, 34, 0.78)';
  ctx.font = 'bold 26px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const fx of [64, 320]) {
    const letters = ['F', 'A', 'L', 'C', 'O', 'N', ' ', '9'];
    for (let li = 0; li < letters.length; li++) {
      ctx.fillText(letters[li], fx, 152 + li * 34);
    }
    // Small restrained fiducial calibration bar near upper stage edge
    ctx.fillRect(fx - 14, 72, 28, 8);
    ctx.fillStyle = 'rgba(24, 28, 34, 0.62)';
    ctx.fillRect(fx - 10, 480, 20, 4);
    ctx.fillStyle = 'rgba(26, 29, 34, 0.78)';
  }
  ctx.restore();

  // Subtle access ports & instrumentation hatches
  ctx.strokeStyle = 'rgba(30, 34, 38, 0.42)';
  ctx.lineWidth = 1.5;
  for (let i = 0; i < 4; i++) {
    const px = i * 128 + 20;
    ctx.strokeRect(px, 520, 18, 28);
    ctx.strokeRect(px + 68, 280, 14, 20);
  }

  const map = new THREE.CanvasTexture(colCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.anisotropy = 8;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.anisotropy = 8;

  const metalnessMap = new THREE.CanvasTexture(metalCanvas);
  metalnessMap.wrapS = THREE.RepeatWrapping;
  metalnessMap.anisotropy = 8;

  return { map, roughnessMap, metalnessMap };
}

/**
 * Matte-black woven carbon-fiber composite interstage texture with subtle stringer ribs
 * and aerodynamic soot dusting near the rims.
 */
function createInterstageTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#1b1d22';
  ctx.fillRect(0, 0, size, size);

  // Subtle crosshatch carbon-weave sheen
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.04)';
  ctx.lineWidth = 1;
  for (let i = 0; i < size; i += 8) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, size);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(size, i);
    ctx.stroke();
  }

  // Slight vertical flight grime & stringer shading
  for (let i = 0; i < 48; i++) {
    const x = seededNoise(i * 4 + 3) * size;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(90, 82, 72, 0.06)' : 'rgba(0, 0, 0, 0.14)';
    ctx.fillRect(x, 0, 4 + (i % 5) * 2, size);
  }

  // Machined seam bands along top and bottom separation edges
  ctx.fillStyle = 'rgba(130, 134, 140, 0.24)';
  ctx.fillRect(0, 0, size, 6);
  ctx.fillRect(0, size - 6, size, 6);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  return tex;
}

/**
 * Clean matte off-white Second Stage propellant tank texture with crisp weld seams,
 * subtle LOX frost weathering, and dark adapter flange trims.
 */
function createStage2Textures(): {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} {
  const w = 512;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const rCanvas = document.createElement('canvas');
  rCanvas.width = w;
  rCanvas.height = h;
  const rCtx = rCanvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0.0, '#e0dfda');
  grad.addColorStop(0.5, '#eae9e3');
  grad.addColorStop(1.0, '#d5d4ce');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  rCtx.fillStyle = '#9c9c9c';
  rCtx.fillRect(0, 0, w, h);

  for (let i = 0; i < 90; i++) {
    ctx.fillStyle = i % 2 === 0 ? 'rgba(35,34,32,0.035)' : 'rgba(255,254,248,0.045)';
    ctx.fillRect(
      seededNoise(i * 5 + 2) * w,
      seededNoise(i * 5 + 3) * h,
      8 + (i % 4) * 6,
      26 + (i % 5) * 14
    );
  }

  // Crisp tank weld seams
  ctx.strokeStyle = 'rgba(38, 40, 44, 0.24)';
  ctx.lineWidth = 2;
  for (let y = 78; y < h; y += 92) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }
  for (let x = 0; x < w; x += 64) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  }

  // Dark separation band at top (S2 / Trunk seam) & subtle lower trim
  ctx.fillStyle = '#20242a';
  ctx.fillRect(0, 0, w, 26);
  ctx.fillRect(0, h - 18, w, 18);

  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.anisotropy = 8;

  const roughnessMap = new THREE.CanvasTexture(rCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.anisotropy = 8;

  return { map, roughnessMap };
}

/**
 * Crew Dragon Trunk PBR texture: one half wrapped in rich dark-blue/black
 * photovoltaic solar cells with metallic busbars (low roughness, moderate metalness),
 * the other half matte off-white thermal radiator panels with structural rib seams.
 */
function createTrunkTextures(): {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  metalnessMap: THREE.CanvasTexture;
} {
  const w = 512;
  const h = 256;

  const colCanvas = document.createElement('canvas');
  colCanvas.width = w;
  colCanvas.height = h;
  const ctx = colCanvas.getContext('2d')!;

  const rCanvas = document.createElement('canvas');
  rCanvas.width = w;
  rCanvas.height = h;
  const rCtx = rCanvas.getContext('2d')!;

  const mCanvas = document.createElement('canvas');
  mCanvas.width = w;
  mCanvas.height = h;
  const mCtx = mCanvas.getContext('2d')!;

  // White thermal radiator half (u = 0.5 .. 1.0)
  ctx.fillStyle = '#e5e4df';
  ctx.fillRect(w * 0.5, 0, w * 0.5, h);
  rCtx.fillStyle = '#b4b4b4';
  rCtx.fillRect(w * 0.5, 0, w * 0.5, h);
  mCtx.fillStyle = '#1c1c1c';
  mCtx.fillRect(w * 0.5, 0, w * 0.5, h);

  ctx.strokeStyle = 'rgba(34, 38, 44, 0.28)';
  ctx.lineWidth = 2;
  for (let x = w * 0.5; x < w; x += 32) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.moveTo(w * 0.5, h * 0.5);
  ctx.lineTo(w, h * 0.5);
  ctx.stroke();

  // Dark-blue/black photovoltaic solar array half (u = 0.0 .. 0.5)
  const cellW = 16;
  const cellH = 16;
  for (let y = 16; y < h - 16; y += cellH) {
    for (let x = 0; x < w * 0.5; x += cellW) {
      const tint = seededNoise(x * 0.7 + y * 1.3);
      const r = Math.floor(11 + tint * 10);
      const g = Math.floor(18 + tint * 14);
      const b = Math.floor(38 + tint * 22);
      ctx.fillStyle = `rgb(${r},${g},${b})`;
      ctx.fillRect(x, y, cellW - 1, cellH - 1);
    }
  }

  // Glossy glass finish over solar wafers
  rCtx.fillStyle = '#363636';
  rCtx.fillRect(0, 16, w * 0.5, h - 32);
  mCtx.fillStyle = '#7c7c7c';
  mCtx.fillRect(0, 16, w * 0.5, h - 32);

  // Crisp metallic silver-slate busbar lines & rib dividers across solar cells
  ctx.strokeStyle = 'rgba(130, 152, 184, 0.36)';
  ctx.lineWidth = 1;
  for (let x = 0; x <= w * 0.5; x += 32) {
    ctx.beginPath();
    ctx.moveTo(x, 16);
    ctx.lineTo(x, h - 16);
    ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(14, 18, 26, 0.65)';
  ctx.lineWidth = 3;
  for (let x = 0; x <= w * 0.5; x += 64) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(145, 162, 188, 0.22)';
  ctx.lineWidth = 1;
  for (let y = 32; y < h - 16; y += 32) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w * 0.5, y);
    ctx.stroke();
  }

  // Upper & lower dark carbon adapter flange collars spanning full circumference
  ctx.fillStyle = '#1e2127';
  ctx.fillRect(0, 0, w, 16);
  ctx.fillRect(0, h - 18, w, 18);
  rCtx.fillStyle = '#929292';
  rCtx.fillRect(0, 0, w, 16);
  rCtx.fillRect(0, h - 18, w, 18);
  mCtx.fillStyle = '#383838';
  mCtx.fillRect(0, 0, w, 16);
  mCtx.fillRect(0, h - 18, w, 18);

  const map = new THREE.CanvasTexture(colCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.anisotropy = 8;

  const roughnessMap = new THREE.CanvasTexture(rCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.anisotropy = 8;

  const metalnessMap = new THREE.CanvasTexture(mCanvas);
  metalnessMap.wrapS = THREE.RepeatWrapping;
  metalnessMap.anisotropy = 8;

  return { map, roughnessMap, metalnessMap };
}

/**
 * Crew Dragon capsule outer thermal shell: crisp matte white composite tiles with
 * subtle dark ceramic seam lines, slight re-entry darkening above the PICA-X shield,
 * side crew hatch outline, and dark upper bay collar.
 */
function createDragonTexture(): THREE.CanvasTexture {
  const w = 512;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0.0, '#22252b'); // top nosecone collar rim
  grad.addColorStop(0.06, '#e8e7e2');
  grad.addColorStop(0.65, '#eae9e4');
  grad.addColorStop(0.84, '#d9d4cb');
  grad.addColorStop(0.94, '#a69d92'); // subtle re-entry kiss above heat shield
  grad.addColorStop(1.0, '#36322f');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Subtle black thermal tile & panel seam lines
  ctx.strokeStyle = 'rgba(28, 30, 34, 0.24)';
  ctx.lineWidth = 1.5;
  for (let x = 0; x < w; x += 32) {
    ctx.beginPath();
    ctx.moveTo(x, h * 0.06);
    ctx.lineTo(x, h * 0.94);
    ctx.stroke();
  }
  for (let y = 72; y < h * 0.94; y += 54) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }

  // Darker lower thermal-tile belt bordering the PICA-X heat shield
  ctx.strokeStyle = 'rgba(20, 22, 26, 0.42)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, h * 0.87);
  ctx.lineTo(w, h * 0.87);
  ctx.stroke();

  // Subtle crew hatch outline on -X flank (U ~ 0.75) facing coastal crew walkway
  ctx.strokeStyle = 'rgba(26, 28, 34, 0.56)';
  ctx.lineWidth = 3;
  ctx.strokeRect(w * 0.70, h * 0.36, 48, 84);
  ctx.fillStyle = 'rgba(18, 22, 28, 0.85)';
  ctx.fillRect(w * 0.70 + 14, h * 0.36 + 18, 20, 20); // small hatch viewport accent

  // Small dark technical panel vents & restrained graphite stencil on open mid-belly
  ctx.fillStyle = 'rgba(28, 31, 36, 0.76)';
  ctx.font = 'bold 20px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('DRAGON', w * 0.25, h * 0.72);
  ctx.fillStyle = 'rgba(30, 32, 36, 0.65)';
  ctx.fillRect(w * 0.25 - 24, h * 0.76, 48, 5);
  ctx.fillRect(w * 0.49, h * 0.28, 12, 18);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  return tex;
}

/**
 * Iconic Crew Dragon Mark 3 orange-and-white striped ringsail parachute texture
 * with realistic ripstop seam bands and crown vent ring.
 */
function createDragonParachuteTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  const stripes = 12;
  const stripeW = canvas.width / stripes;
  for (let i = 0; i < stripes; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#cc4d1e' : '#ebe6dc';
    ctx.fillRect(i * stripeW, 0, stripeW + 1, canvas.height);
  }

  // Crown vent reinforcement band & concentric ringsail slot stitching
  ctx.fillStyle = '#a53d16';
  ctx.fillRect(0, 0, canvas.width, 22);
  ctx.fillStyle = 'rgba(26, 22, 18, 0.16)';
  ctx.fillRect(0, canvas.height * 0.34, canvas.width, 3);
  ctx.fillRect(0, canvas.height * 0.60, canvas.width, 4);
  ctx.fillRect(0, canvas.height - 14, canvas.width, 6);

  ctx.strokeStyle = 'rgba(20, 22, 26, 0.24)';
  ctx.lineWidth = 2;
  for (let i = 0; i <= stripes; i++) {
    ctx.beginPath();
    ctx.moveTo(i * stripeW, 0);
    ctx.lineTo(i * stripeW, canvas.height);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  return tex;
}

/**
 * Lean parabolic engine bell geometry (outer inconel/niobium wall + inner emissive core).
 */
function buildEngineBell(
  throatRadius: number,
  exitRadius: number,
  height: number,
  exteriorMat: THREE.Material,
  glowMat: THREE.MeshStandardMaterial,
  radialSegments: number,
  steps: number,
  addBands = false
): THREE.Group {
  const bellGroup = new THREE.Group();

  const points: THREE.Vector2[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const y = t * height;
    let r: number;
    if (t < 0.84) {
      const k = t / 0.84;
      r = exitRadius - (exitRadius - throatRadius) * Math.pow(k, 1.42);
    } else {
      const k = (t - 0.84) / 0.16;
      r = throatRadius + exitRadius * 0.16 * k;
    }
    points.push(new THREE.Vector2(r, y));
  }

  const outerMesh = new THREE.Mesh(new THREE.LatheGeometry(points, radialSegments), exteriorMat);
  outerMesh.castShadow = addBands;
  bellGroup.add(outerMesh);

  const innerPoints = points.map((p) => new THREE.Vector2(Math.max(0.02, p.x * 0.91), p.y + 0.015));
  const innerMesh = new THREE.Mesh(new THREE.LatheGeometry(innerPoints, radialSegments), glowMat);
  bellGroup.add(innerMesh);

  if (addBands) {
    for (const frac of [0.05, 0.36]) {
      const r = THREE.MathUtils.lerp(exitRadius, throatRadius, frac * 0.84);
      const band = new THREE.Mesh(
        new THREE.TorusGeometry(r * 1.006, exitRadius * 0.032, 4, radialSegments),
        exteriorMat
      );
      band.rotation.x = Math.PI / 2;
      band.position.y = height * frac;
      bellGroup.add(band);
    }
  }

  return bellGroup;
}

/**
 * Builds a single articulated metallic separation clamp latch pivoted at local (0, 0, 0).
 * Rotating clampPivot.rotation.z negatively swings the latch arm outward cleanly.
 */
function buildSeparationClamp(
  armMat: THREE.Material,
  hingeMat: THREE.Material,
  scale = 1.0
): THREE.Group {
  const pivot = new THREE.Group();

  const knuckle = new THREE.Mesh(
    new THREE.CylinderGeometry(0.044 * scale, 0.044 * scale, 0.19 * scale, 10),
    hingeMat
  );
  knuckle.rotation.x = Math.PI / 2;
  pivot.add(knuckle);

  const arm = new THREE.Mesh(
    new THREE.BoxGeometry(0.062 * scale, 0.36 * scale, 0.13 * scale),
    armMat
  );
  arm.position.set(0.036 * scale, 0.16 * scale, 0);
  pivot.add(arm);

  const jaw = new THREE.Mesh(
    new THREE.BoxGeometry(0.115 * scale, 0.072 * scale, 0.15 * scale),
    hingeMat
  );
  jaw.position.set(0.004 * scale, 0.34 * scale, 0);
  pivot.add(jaw);

  return pivot;
}

/**
 * Sculpted lofted shell hugging the cylindrical Stage 1 booster hull (r = F9_RADIUS)
 * for an authentic folded Falcon 9 Block 5 matte-black carbon-fiber landing leg.
 */
function createFoldedLandingLegGeometry(): THREE.BufferGeometry {
  const segU = 6;
  const segV = 8;
  const yMin = 0.80;
  const height = 5.75;

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let iv = 0; iv <= segV; iv++) {
    const v = iv / segV;
    const y = yMin + v * height;
    const halfTheta = 0.35 * Math.sin(Math.pow(1 - v, 0.72) * Math.PI * 0.5);
    const maxLift = 0.018 + 0.25 * Math.pow(1 - v, 0.85);

    for (let iu = 0; iu <= segU; iu++) {
      const uNorm = iu / segU;
      const u = uNorm * 2 - 1; // -1 .. +1
      const theta = u * halfTheta;
      const arch = Math.pow(Math.max(0, Math.cos(u * Math.PI * 0.5)), 0.72);
      const r = F9_RADIUS - 0.01 + maxLift * arch;

      positions.push(r * Math.cos(theta), y, r * Math.sin(theta));
      uvs.push(uNorm, v);
    }
  }

  const row = segU + 1;
  // Winding (a, c, b) and (b, c, d) yields outward (+X/+R) normals: (+Y) x (+Z) = +X
  for (let iv = 0; iv < segV; iv++) {
    for (let iu = 0; iu < segU; iu++) {
      const a = iv * row + iu;
      const b = a + 1;
      const c = a + row;
      const d = c + 1;
      indices.push(a, c, b);
      indices.push(b, c, d);
    }
  }

  // Bottom hinge cap closing the leg base so it reads solid from underneath
  const centerIdx = positions.length / 3;
  positions.push(F9_RADIUS + 0.08, yMin - 0.04, 0);
  uvs.push(0.5, 0);
  for (let iu = 0; iu < segU; iu++) {
    indices.push(iu, iu + 1, centerIdx);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Forged dark-titanium Block 5 waffle grid fin folded cleanly downward against the
 * carbon-fiber interstage wall with real open cross-lattice ribs.
 */
function buildTitaniumGridFin(titaniumMat: THREE.Material, hingeMat: THREE.Material): THREE.Group {
  const finGroup = new THREE.Group();

  // Actuation hinge fairing mounted near upper interstage rim
  const hingePod = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.28, 0.24), hingeMat);
  hingePod.position.set(1.26, 16.46, 0);
  finGroup.add(hingePod);

  const panel = new THREE.Group();
  panel.position.set(1.33, 16.36, 0);
  panel.rotation.z = 0.035; // subtle flare clearance outside interstage cylinder

  const w = 0.78;
  const h = 1.08;
  const d = 0.105;
  const rimT = 0.045;
  const barT = 0.022;

  // Outer forged frame
  const left = new THREE.Mesh(new THREE.BoxGeometry(d, h, rimT), titaniumMat);
  left.position.set(0, -h * 0.5, -w * 0.5 + rimT * 0.5);
  panel.add(left);

  const right = new THREE.Mesh(new THREE.BoxGeometry(d, h, rimT), titaniumMat);
  right.position.set(0, -h * 0.5, w * 0.5 - rimT * 0.5);
  panel.add(right);

  const top = new THREE.Mesh(new THREE.BoxGeometry(d, rimT, w), titaniumMat);
  top.position.set(0, -rimT * 0.5, 0);
  panel.add(top);

  const bot = new THREE.Mesh(new THREE.BoxGeometry(d * 1.06, rimT * 1.15, w), titaniumMat);
  bot.position.set(0, -h + rimT * 0.5, 0);
  panel.add(bot);

  // Open 4x5 titanium waffle grid ribs catching golden-hour specular glints
  for (let i = 1; i <= 3; i++) {
    const zPos = -w * 0.5 + (w * i) / 4;
    const vRib = new THREE.Mesh(new THREE.BoxGeometry(d * 0.9, h - rimT * 1.6, barT), titaniumMat);
    vRib.position.set(0, -h * 0.5, zPos);
    panel.add(vRib);
  }
  for (let j = 1; j <= 4; j++) {
    const yPos = -(h * j) / 5;
    const hRib = new THREE.Mesh(new THREE.BoxGeometry(d * 0.9, barT, w - rimT * 1.6), titaniumMat);
    hRib.position.set(0, yPos, 0);
    panel.add(hRib);
  }

  finGroup.add(panel);
  return finGroup;
}

/**
 * Evaluates Crew Dragon's outer gumdrop radius at local height y (0.42 .. 3.76)
 * so SuperDraco thruster blisters and windows conform snugly to the pressure shell.
 */
function dragonHullRadiusAtY(y: number): number {
  const profile: Array<[number, number]> = [
    [0.42, DRAGON_BASE_RADIUS],
    [0.90, 1.26],
    [1.50, 1.18],
    [2.20, 1.02],
    [2.85, 0.79],
    [3.32, 0.58],
    [3.56, 0.45],
    [3.76, 0.43],
  ];
  if (y <= profile[0][0]) return profile[0][1];
  for (let i = 1; i < profile.length; i++) {
    if (y <= profile[i][0]) {
      const [y0, r0] = profile[i - 1];
      const [y1, r1] = profile[i];
      const t = (y - y0) / (y1 - y0);
      return r0 + (r1 - r0) * t;
    }
  }
  return profile[profile.length - 1][1];
}

/**
 * Sculpted Crew Dragon SuperDraco abort thruster blister hugging the gumdrop wall,
 * tapering organically upward into the shell with a twin-nozzle exhaust shelf at the base.
 */
function createSuperDracoBlisterGeometry(): THREE.BufferGeometry {
  const segU = 6;
  const segV = 6;
  const yMin = 0.58;
  const yMax = 2.18;

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let iv = 0; iv <= segV; iv++) {
    const v = iv / segV;
    const y = yMin + v * (yMax - yMin);
    const hullR = dragonHullRadiusAtY(y);
    // Broad at lower thruster shelf, tapering cleanly into the white shell above
    const halfTheta = 0.21 * Math.sin(Math.pow(1 - v, 0.68) * Math.PI * 0.5);
    const maxLift = 0.015 + 0.19 * Math.pow(1 - v, 0.78);

    for (let iu = 0; iu <= segU; iu++) {
      const uNorm = iu / segU;
      const u = uNorm * 2 - 1;
      const theta = u * halfTheta;
      const arch = Math.pow(Math.max(0, Math.cos(u * Math.PI * 0.5)), 0.58);
      const r = hullR - 0.015 + maxLift * arch;

      positions.push(r * Math.cos(theta), y, r * Math.sin(theta));
      uvs.push(uNorm, v);
    }
  }

  const row = segU + 1;
  for (let iv = 0; iv < segV; iv++) {
    for (let iu = 0; iu < segU; iu++) {
      const a = iv * row + iu;
      const b = a + 1;
      const c = a + row;
      const d = c + 1;
      indices.push(a, c, b);
      indices.push(b, c, d);
    }
  }

  // Flat recessed thruster nozzle face closing the bottom lip
  const baseR = dragonHullRadiusAtY(yMin);
  const centerIdx = positions.length / 3;
  positions.push(baseR + 0.09, yMin - 0.02, 0);
  uvs.push(0.5, 0);
  for (let iu = 0; iu < segU; iu++) {
    indices.push(iu, iu + 1, centerIdx);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

// Authentic Octaweb layout: 1 center Merlin 1D + 8 outer ring engines inside r = 1.24 m
const FALCON9_STAGE1_ENGINE_OFFSETS: ReadonlyArray<{ x: number; z: number; scale: number }> = [
  { x: 0, z: 0, scale: 0.72 },
  ...Array.from({ length: 8 }, (_, i) => {
    const a = (i * Math.PI) / 4;
    return {
      x: Math.cos(a) * 0.74,
      z: Math.sin(a) * 0.74,
      scale: 0.68,
    };
  }),
];

export const falcon9Spec: RocketSpec = {
  id: 'falcon-9',
  name: 'Falcon 9',
  icon: 'falcon9',
  chuteCenterY: 6.1,
  cryoVentPos: { x: 1.32, y: 15.2, z: 0 },
  stages: [
    {
      id: 'falcon9-stage1',
      heightM: 17.0,
      radiusM: F9_RADIUS,
      dryMassKg: 22_000,
      fuelMassKg: 196_000,
      thrustN: 10_650_000,
      burnSeconds: 46.0,
      engineCount: 9,
      plumeStyle: 'kerolox',
      engineOffsets: FALCON9_STAGE1_ENGINE_OFFSETS,
    },
    {
      id: 'falcon9-stage2',
      heightM: 7.4,
      radiusM: F9_RADIUS,
      dryMassKg: 4_800,
      fuelMassKg: 52_000,
      thrustN: 2_820_000,
      burnSeconds: 36.0,
      engineCount: 1,
      plumeStyle: 'kerolox',
      engineOffsets: [{ x: 0, z: 0, scale: 1.28 }],
    },
    {
      id: 'falcon9-dragon',
      heightM: 4.4,
      radiusM: DRAGON_BASE_RADIUS,
      dryMassKg: 6_200,
      fuelMassKg: 800,
      thrustN: 95_000,
      burnSeconds: 3.0,
      engineCount: 4,
      plumeStyle: 'methalox',
      engineOffsets: [
        { x: 0.88, z: 0, scale: 0.22 },
        { x: -0.88, z: 0, scale: 0.22 },
        { x: 0, z: 0.88, scale: 0.22 },
        { x: 0, z: -0.88, scale: 0.22 },
      ],
    },
  ],

  buildMeshes(): RocketBuildResult {
    const stage1 = new THREE.Group();
    stage1.name = 'falcon9-stage1';
    const stage2 = new THREE.Group();
    stage2.name = 'falcon9-stage2';
    const stage3 = new THREE.Group();
    stage3.name = 'falcon9-stage3';
    const parachutes = new THREE.Group();
    parachutes.name = 'falcon9-parachutes';

    const boosterMaps = createBoosterTextures();
    const interstageTex = createInterstageTexture();
    const s2Maps = createStage2Textures();
    const trunkMaps = createTrunkTextures();
    const dragonTex = createDragonTexture();
    const chuteTex = createDragonParachuteTexture();

    // Physically-based weathered aerospace materials matching golden-hour PMREM lighting
    const boosterHullMat = new THREE.MeshStandardMaterial({
      map: boosterMaps.map,
      roughnessMap: boosterMaps.roughnessMap,
      metalnessMap: boosterMaps.metalnessMap,
      roughness: 1.0,
      metalness: 1.0,
    });
    const interstageMat = new THREE.MeshStandardMaterial({
      map: interstageTex,
      roughness: 0.66,
      metalness: 0.32,
      side: THREE.DoubleSide,
    });
    const s2HullMat = new THREE.MeshStandardMaterial({
      map: s2Maps.map,
      roughnessMap: s2Maps.roughnessMap,
      roughness: 0.9,
      metalness: 0.16,
    });
    const trunkMat = new THREE.MeshStandardMaterial({
      map: trunkMaps.map,
      roughnessMap: trunkMaps.roughnessMap,
      metalnessMap: trunkMaps.metalnessMap,
      roughness: 1.0,
      metalness: 1.0,
    });
    const dragonHullMat = new THREE.MeshPhysicalMaterial({
      map: dragonTex,
      roughness: 0.44,
      metalness: 0.12,
      clearcoat: 0.24,
      clearcoatRoughness: 0.34,
    });
    const dragonWhiteMat = new THREE.MeshPhysicalMaterial({
      color: 0xe6e5df,
      roughness: 0.42,
      metalness: 0.1,
      clearcoat: 0.24,
      clearcoatRoughness: 0.35,
    });
    const carbonMat = new THREE.MeshStandardMaterial({
      color: 0x1d1f24,
      roughness: 0.64,
      metalness: 0.28,
    });
    const titaniumDarkMat = new THREE.MeshStandardMaterial({
      color: 0x3b3f47,
      roughness: 0.42,
      metalness: 0.86,
    });
    const brushedTitaniumMat = new THREE.MeshStandardMaterial({
      color: 0x9aa0a6,
      roughness: 0.34,
      metalness: 0.88,
    });
    const racewayWhiteMat = new THREE.MeshStandardMaterial({
      color: 0xd0cfc8,
      roughness: 0.58,
      metalness: 0.18,
    });
    const sootNozzleMat = new THREE.MeshStandardMaterial({
      color: 0x26272b,
      roughness: 0.46,
      metalness: 0.8,
      side: THREE.DoubleSide,
    });
    const heatShieldMat = new THREE.MeshStandardMaterial({
      color: 0x211d1b,
      roughness: 0.88,
      metalness: 0.14,
    });
    const windowMat = new THREE.MeshPhysicalMaterial({
      color: 0x0b121c,
      roughness: 0.06,
      metalness: 0.42,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
    });
    const gunmetalDoubleMat = new THREE.MeshStandardMaterial({
      color: 0x343840,
      roughness: 0.46,
      metalness: 0.78,
      side: THREE.DoubleSide,
    });

    const stage1NozzleGlow: THREE.MeshStandardMaterial[] = [];
    const stage2NozzleGlow: THREE.MeshStandardMaterial[] = [];
    const stage1Clamps: THREE.Object3D[] = [];
    const stage2Clamps: THREE.Object3D[] = [];

    // =========================================================================
    // STAGE 1: FALCON 9 BLOCK 5 BOOSTER (y = 0 .. 17.0)
    // =========================================================================
    // Soot-blackened Octaweb thermal skirt & bottom engine bay deck (y = 0.78 .. 1.66)
    const octawebSkirt = new THREE.Mesh(
      new THREE.CylinderGeometry(F9_RADIUS, F9_RADIUS + 0.02, 0.82, 32, 1, true),
      carbonMat
    );
    octawebSkirt.position.y = 1.25;
    octawebSkirt.castShadow = true;
    stage1.add(octawebSkirt);

    const engineDeck = new THREE.Mesh(
      new THREE.CylinderGeometry(F9_RADIUS + 0.01, F9_RADIUS + 0.01, 0.16, 28),
      heatShieldMat
    );
    engineDeck.position.y = 0.86;
    stage1.add(engineDeck);

    // Main off-white soot-streaked propellant tank (y = 1.65 .. 15.25)
    const s1TankHeight = 13.6;
    const s1Tank = new THREE.Mesh(
      new THREE.CylinderGeometry(F9_RADIUS, F9_RADIUS, s1TankHeight, 36, 1, true),
      boosterHullMat
    );
    s1Tank.position.y = 1.65 + s1TankHeight * 0.5;
    s1Tank.castShadow = true;
    s1Tank.receiveShadow = true;
    stage1.add(s1Tank);

    // Dual opposing LOX / avionics cable raceways stopping cleanly at the interstage rim
    const racewayMain = new THREE.Mesh(
      new THREE.CylinderGeometry(0.068, 0.072, 13.25, 10),
      racewayWhiteMat
    );
    racewayMain.position.set(F9_RADIUS + 0.02, 8.38, 0);
    stage1.add(racewayMain);

    const racewayAux = new THREE.Mesh(
      new THREE.CylinderGeometry(0.056, 0.058, 13.1, 10),
      racewayWhiteMat
    );
    racewayAux.position.set(-(F9_RADIUS + 0.02), 8.32, 0);
    stage1.add(racewayAux);

    // Small brushed-titanium LOX cryo vent louver aligned with cryoVentPos (1.32, 15.2, 0)
    const cryoLouver = new THREE.Mesh(
      new THREE.BoxGeometry(0.11, 0.22, 0.16),
      brushedTitaniumMat
    );
    cryoLouver.position.set(F9_RADIUS + 0.02, 15.2, 0);
    stage1.add(cryoLouver);

    // 4 folded matte-black carbon-fiber Block 5 landing legs hugging the lower fuselage
    const legGeo = createFoldedLandingLegGeometry();
    for (let i = 0; i < 4; i++) {
      const legMount = new THREE.Group();
      legMount.rotation.y = (i * Math.PI) / 2 + Math.PI / 4;

      const legShell = new THREE.Mesh(legGeo, carbonMat);
      legShell.castShadow = true;
      legShell.receiveShadow = true;
      legMount.add(legShell);

      // Brushed-titanium lower deploy hinge clevis
      const hinge = new THREE.Mesh(
        new THREE.BoxGeometry(0.16, 0.18, 0.26),
        titaniumDarkMat
      );
      hinge.position.set(F9_RADIUS + 0.06, 0.88, 0);
      legMount.add(hinge);

      stage1.add(legMount);
    }

    // Black composite upper interstage (y = 15.25 .. 17.00); meets Stage 2's matching black collar
    const s1InterstageH = 1.75;
    const s1InterstageOuter = new THREE.Mesh(
      new THREE.CylinderGeometry(F9_RADIUS, F9_RADIUS, s1InterstageH, 36, 1, true),
      interstageMat
    );
    s1InterstageOuter.position.y = 15.25 + s1InterstageH * 0.5;
    s1InterstageOuter.castShadow = true;
    stage1.add(s1InterstageOuter);

    const s1InterstageLiner = new THREE.Mesh(
      new THREE.CylinderGeometry(1.16, 1.18, s1InterstageH - 0.04, 28, 1, true),
      gunmetalDoubleMat
    );
    s1InterstageLiner.position.y = 15.25 + s1InterstageH * 0.5;
    stage1.add(s1InterstageLiner);

    const s1TopLip = new THREE.Mesh(
      new THREE.RingGeometry(1.15, F9_RADIUS + 0.01, 32),
      brushedTitaniumMat
    );
    s1TopLip.rotation.x = -Math.PI / 2;
    s1TopLip.position.y = 16.995;
    stage1.add(s1TopLip);

    // 8 internal stringer ribs inside the open interstage rim
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      const rib = new THREE.Mesh(new THREE.BoxGeometry(0.05, 1.55, 0.06), brushedTitaniumMat);
      rib.position.set(Math.cos(a) * 1.15, 16.12, Math.sin(a) * 1.15);
      rib.rotation.y = -a;
      stage1.add(rib);
    }

    // Domed metallic LOX upper bulkhead + central carbon-titanium pusher column revealed on sep
    const s1LoxDome = new THREE.Mesh(
      new THREE.SphereGeometry(1.16, 18, 6, 0, Math.PI * 2, 0, Math.PI * 0.5),
      brushedTitaniumMat
    );
    s1LoxDome.position.y = 15.26;
    s1LoxDome.scale.set(1.0, 0.34, 1.0);
    stage1.add(s1LoxDome);

    const pusherCol = new THREE.Mesh(
      new THREE.CylinderGeometry(0.11, 0.14, 0.88, 10),
      titaniumDarkMat
    );
    pusherCol.position.y = 16.02;
    stage1.add(pusherCol);

    const pusherPad = new THREE.Mesh(
      new THREE.CylinderGeometry(0.20, 0.20, 0.05, 10),
      brushedTitaniumMat
    );
    pusherPad.position.y = 16.48;
    stage1.add(pusherPad);

    // 4 folded dark-titanium Block 5 waffle grid fins near the upper interstage rim
    for (let i = 0; i < 4; i++) {
      const finMount = new THREE.Group();
      finMount.rotation.y = (i * Math.PI) / 2 + Math.PI / 4;
      finMount.add(buildTitaniumGridFin(titaniumDarkMat, carbonMat));
      stage1.add(finMount);
    }

    // 2 cold-gas nitrogen attitude-control RCS thruster pods near the top interstage rim
    for (const side of [-1, 1]) {
      const rcsPod = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.18, 0.12), brushedTitaniumMat);
      rcsPod.position.set(0, 16.72, side * (F9_RADIUS + 0.03));
      stage1.add(rcsPod);
    }

    // 4 articulated metallic separation clamp latches at Stage 1/2 seam (offset from grid fins!)
    for (let i = 0; i < 4; i++) {
      const clampMount = new THREE.Group();
      clampMount.position.y = 16.92;
      clampMount.rotation.y = (i * Math.PI) / 2;

      const clampPivot = buildSeparationClamp(brushedTitaniumMat, titaniumDarkMat, 0.92);
      clampPivot.name = `stage1-clamp-${i}`;
      clampPivot.position.set(F9_RADIUS + 0.01, 0, 0);
      clampMount.add(clampPivot);

      stage1.add(clampMount);
      stage1Clamps.push(clampPivot);
    }

    // Octaweb: 9 Merlin 1D engine bells (1 center + 8 ring) with emissive inner glow
    for (const offset of FALCON9_STAGE1_ENGINE_OFFSETS) {
      const glowMat = new THREE.MeshStandardMaterial({
        color: 0x362014,
        emissive: new THREE.Color(0xff9636),
        emissiveIntensity: 0,
        roughness: 0.48,
        metalness: 0.35,
        side: THREE.BackSide,
      });
      stage1NozzleGlow.push(glowMat);

      const bell = buildEngineBell(
        0.145 * offset.scale,
        0.34 * offset.scale,
        0.88,
        sootNozzleMat,
        glowMat,
        10,
        3,
        false
      );
      bell.position.set(offset.x, 0.0, offset.z);
      stage1.add(bell);
    }

    // =========================================================================
    // STAGE 2: SECOND STAGE + CREW DRAGON TRUNK (y = 0 .. 7.4)
    // =========================================================================
    // Matching black composite lower interstage collar enclosing the MVac bell on stack
    // Starts at y = 0.14 so the glowing niobium MVac rim peeks cleanly below during Stage 2 burn
    const s2Interstage = new THREE.Mesh(
      new THREE.CylinderGeometry(F9_RADIUS, F9_RADIUS, 2.02, 28, 1, true),
      interstageMat
    );
    s2Interstage.position.y = 0.14 + 1.01;
    s2Interstage.castShadow = true;
    stage2.add(s2Interstage);

    const s2BaseRing = new THREE.Mesh(
      new THREE.TorusGeometry(F9_RADIUS - 0.01, 0.042, 4, 24),
      brushedTitaniumMat
    );
    s2BaseRing.rotation.x = Math.PI / 2;
    s2BaseRing.position.y = 0.16;
    stage2.add(s2BaseRing);

    const s2AftBulkhead = new THREE.Mesh(
      new THREE.CylinderGeometry(F9_RADIUS - 0.02, F9_RADIUS - 0.02, 0.12, 20),
      titaniumDarkMat
    );
    s2AftBulkhead.position.y = 2.16;
    stage2.add(s2AftBulkhead);

    // Large niobium C-103 Merlin Vacuum (MVac) radiative bell glowing orange during ascent
    const mvacGlowMat = new THREE.MeshStandardMaterial({
      color: 0x382218,
      emissive: new THREE.Color(0xff6b21),
      emissiveIntensity: 0,
      roughness: 0.42,
      metalness: 0.48,
      side: THREE.DoubleSide,
    });
    stage2NozzleGlow.push(mvacGlowMat);

    const mvacExteriorMat = new THREE.MeshStandardMaterial({
      color: 0x30343b,
      emissive: new THREE.Color(0xe64a10),
      emissiveIntensity: 0,
      roughness: 0.36,
      metalness: 0.82,
      side: THREE.DoubleSide,
    });
    stage2NozzleGlow.push(mvacExteriorMat);

    const mvacBell = buildEngineBell(0.24, 0.88, 2.08, mvacExteriorMat, mvacGlowMat, 20, 5, true);
    mvacBell.position.y = 0.02;
    stage2.add(mvacBell);

    // Compact gimbal collar, twin TVC actuators & gas-generator exhaust stub
    const gimbalCollar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.36, 0.32, 0.28, 18),
      brushedTitaniumMat
    );
    gimbalCollar.position.y = 1.98;
    stage2.add(gimbalCollar);

    for (const side of [-1, 1]) {
      const actuator = new THREE.Mesh(
        new THREE.CylinderGeometry(0.042, 0.048, 0.48, 8),
        brushedTitaniumMat
      );
      actuator.position.set(0, 1.96, side * 0.56);
      actuator.rotation.x = side * 0.95;
      stage2.add(actuator);
    }

    const ggStub = new THREE.Mesh(
      new THREE.CylinderGeometry(0.068, 0.095, 1.48, 10),
      brushedTitaniumMat
    );
    ggStub.position.set(0.84, 1.12, 0.2);
    ggStub.rotation.z = 0.16;
    stage2.add(ggStub);

    // Clean matte-white Second Stage tank (y = 2.15 .. 5.20)
    const s2TankH = 3.05;
    const s2Tank = new THREE.Mesh(
      new THREE.CylinderGeometry(F9_RADIUS, F9_RADIUS, s2TankH, 36, 1, true),
      s2HullMat
    );
    s2Tank.position.y = 2.15 + s2TankH * 0.5;
    s2Tank.castShadow = true;
    s2Tank.receiveShadow = true;
    stage2.add(s2Tank);

    // Slim LOX cable raceway along Stage 2 tank
    const s2Raceway = new THREE.Mesh(
      new THREE.CylinderGeometry(0.055, 0.055, s2TankH - 0.15, 8),
      racewayWhiteMat
    );
    s2Raceway.position.set(F9_RADIUS + 0.015, 2.15 + s2TankH * 0.5, 0);
    stage2.add(s2Raceway);

    // Dark Stage 2 / Trunk separation ring (y = 5.20)
    const s2TrunkSeam = new THREE.Mesh(
      new THREE.TorusGeometry(F9_RADIUS + 0.005, 0.036, 4, 28),
      carbonMat
    );
    s2TrunkSeam.rotation.x = Math.PI / 2;
    s2TrunkSeam.position.y = 5.2;
    stage2.add(s2TrunkSeam);

    // Crew Dragon Trunk (y = 5.20 .. 7.40): half dark-blue solar array, half white radiator
    const trunkH = 2.2;
    const trunkShell = new THREE.Mesh(
      new THREE.CylinderGeometry(DRAGON_BASE_RADIUS, F9_RADIUS, trunkH, 32, 1, true),
      trunkMat
    );
    trunkShell.position.y = 5.2 + trunkH * 0.5;
    trunkShell.castShadow = true;
    trunkShell.receiveShadow = true;
    stage2.add(trunkShell);

    // Subtle vertical rib dividers along the solar-cell half of the trunk (U=0..0.5 -> theta=0..PI)
    for (let i = 0; i <= 4; i++) {
      const a = (i * Math.PI) / 4;
      const rib = new THREE.Mesh(new THREE.BoxGeometry(0.032, trunkH - 0.12, 0.045), carbonMat);
      rib.position.set(Math.sin(a) * 1.26, 6.3, Math.cos(a) * 1.26);
      rib.rotation.y = a;
      stage2.add(rib);
    }

    // 2 small sleek vertical aerodynamic stabilizer fins flanking the trunk
    const finShape = new THREE.Shape();
    finShape.moveTo(0, 0);
    finShape.lineTo(0.46, 0.04);
    finShape.lineTo(0.42, 0.65);
    finShape.lineTo(0.04, 1.92);
    finShape.lineTo(0, 1.92);
    finShape.closePath();
    const finGeo = new THREE.ExtrudeGeometry(finShape, {
      depth: 0.045,
      bevelEnabled: true,
      bevelThickness: 0.01,
      bevelSize: 0.008,
      bevelSegments: 1,
    });
    finGeo.translate(0, 0, -0.0225);

    for (const side of [-1, 1]) {
      const fin = new THREE.Mesh(finGeo, dragonWhiteMat);
      fin.rotation.y = side > 0 ? -Math.PI * 0.5 : Math.PI * 0.5;
      fin.position.set(0, 5.28, side * 1.21);
      fin.castShadow = true;
      stage2.add(fin);
    }

    // Open upper trunk adapter ring & cargo bay bulkhead revealed after capsule separation
    const trunkLiner = new THREE.Mesh(
      new THREE.CylinderGeometry(1.16, 1.16, 0.52, 20, 1, true),
      gunmetalDoubleMat
    );
    trunkLiner.position.y = 7.12;
    stage2.add(trunkLiner);

    const trunkBulkhead = new THREE.Mesh(
      new THREE.CylinderGeometry(1.16, 1.16, 0.08, 20),
      carbonMat
    );
    trunkBulkhead.position.y = 6.86;
    stage2.add(trunkBulkhead);

    const trunkTopRing = new THREE.Mesh(
      new THREE.TorusGeometry(1.25, 0.042, 4, 24),
      brushedTitaniumMat
    );
    trunkTopRing.rotation.x = Math.PI / 2;
    trunkTopRing.position.y = 7.38;
    stage2.add(trunkTopRing);

    const trunkTopLip = new THREE.Mesh(
      new THREE.RingGeometry(1.15, 1.27, 24),
      brushedTitaniumMat
    );
    trunkTopLip.rotation.x = -Math.PI / 2;
    trunkTopLip.position.y = 7.39;
    stage2.add(trunkTopLip);

    // 4 articulated separation clamp latches at Stage 2/3 Trunk seam (y = 7.34)
    for (let i = 0; i < 4; i++) {
      const clampMount = new THREE.Group();
      clampMount.position.y = 7.34;
      clampMount.rotation.y = (i * Math.PI) / 2 + Math.PI / 4;

      const clampPivot = buildSeparationClamp(brushedTitaniumMat, titaniumDarkMat, 0.85);
      clampPivot.name = `stage2-clamp-${i}`;
      clampPivot.position.set(1.27, 0, 0);
      clampMount.add(clampPivot);

      stage2.add(clampMount);
      stage2Clamps.push(clampPivot);
    }

    // =========================================================================
    // STAGE 3: CREW DRAGON CAPSULE (y = 0 .. 4.4)
    // =========================================================================
    // Dark ablative PICA-X convex base heat shield (y = 0 .. 0.44)
    const hsPoints = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(0.56, 0.04),
      new THREE.Vector2(1.02, 0.16),
      new THREE.Vector2(DRAGON_BASE_RADIUS + 0.02, 0.36),
      new THREE.Vector2(DRAGON_BASE_RADIUS, 0.44),
    ];
    const heatShield = new THREE.Mesh(new THREE.LatheGeometry(hsPoints, 24), heatShieldMat);
    heatShield.castShadow = true;
    stage3.add(heatShield);

    // Sleek smooth white gumdrop pressure shell matching dragonHullRadiusAtY exactly
    const capProfile: THREE.Vector2[] = [
      new THREE.Vector2(DRAGON_BASE_RADIUS, 0.42),
      new THREE.Vector2(1.26, 0.90),
      new THREE.Vector2(1.18, 1.50),
      new THREE.Vector2(1.02, 2.20),
      new THREE.Vector2(0.79, 2.85),
      new THREE.Vector2(0.58, 3.32),
      new THREE.Vector2(0.45, 3.56),
      new THREE.Vector2(0.43, 3.76),
    ];
    const capMesh = new THREE.Mesh(new THREE.LatheGeometry(capProfile, 28), dragonHullMat);
    capMesh.castShadow = true;
    capMesh.receiveShadow = true;
    stage3.add(capMesh);

    // Dark recessed panoramic window strip (2 flanking viewport clusters + nose sensor strip)
    for (let i = 0; i < 3; i++) {
      const winAngle = i === 0 ? 0 : i === 1 ? 1.05 : -1.05;
      const winGroup = new THREE.Group();
      winGroup.rotation.y = winAngle;

      const winY = i === 0 ? 2.46 : 2.38;
      const hullR = dragonHullRadiusAtY(winY);
      const slopeTilt = 0.34;

      const bezelW = i === 0 ? 0.56 : 0.36;
      const bezelH = i === 0 ? 0.24 : 0.34;

      const bezel = new THREE.Mesh(new THREE.BoxGeometry(0.11, bezelH, bezelW), carbonMat);
      bezel.position.set(hullR - 0.01, winY, 0);
      bezel.rotation.z = slopeTilt;
      winGroup.add(bezel);

      const glass = new THREE.Mesh(
        new THREE.BoxGeometry(0.125, bezelH - 0.06, bezelW - 0.08),
        windowMat
      );
      glass.position.set(hullR, winY, 0);
      glass.rotation.z = slopeTilt;
      winGroup.add(glass);

      stage3.add(winGroup);
    }

    // 4 sculpted black SuperDraco thruster blisters with twin recessed thruster ports
    const blisterGeo = createSuperDracoBlisterGeometry();
    for (let i = 0; i < 4; i++) {
      const podMount = new THREE.Group();
      podMount.rotation.y = (i * Math.PI) / 2 + Math.PI / 4;

      const blister = new THREE.Mesh(blisterGeo, carbonMat);
      blister.castShadow = true;
      podMount.add(blister);

      for (const nz of [-0.075, 0.075]) {
        const port = new THREE.Mesh(
          new THREE.CylinderGeometry(0.036, 0.044, 0.14, 6),
          sootNozzleMat
        );
        port.position.set(DRAGON_BASE_RADIUS + 0.055, 0.56, nz);
        port.rotation.z = -0.22;
        podMount.add(port);
      }

      stage3.add(podMount);
    }

    // Stowed parachute bay collar ring at top of capsule shoulder
    const bayCollar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.43, 0.45, 0.18, 20),
      carbonMat
    );
    bayCollar.position.y = 3.74;
    stage3.add(bayCollar);

    // Hinged white rounded nosecone cap with matte-black thermal nose tip (mounted at noseCapY = 3.75)
    const noseCap = new THREE.Group();
    noseCap.name = 'noseCap';

    const noseWhitePoints = [
      new THREE.Vector2(0.44, 0.0),
      new THREE.Vector2(0.40, 0.21),
      new THREE.Vector2(0.30, 0.41),
      new THREE.Vector2(0.20, 0.51),
    ];
    const noseWhiteMesh = new THREE.Mesh(
      new THREE.LatheGeometry(noseWhitePoints, 20),
      dragonWhiteMat
    );
    noseWhiteMesh.castShadow = true;
    noseCap.add(noseWhiteMesh);

    const noseTipPoints = [
      new THREE.Vector2(0.205, 0.505),
      new THREE.Vector2(0.14, 0.58),
      new THREE.Vector2(0.06, 0.635),
      new THREE.Vector2(0.0, 0.65),
    ];
    const noseTipMesh = new THREE.Mesh(new THREE.LatheGeometry(noseTipPoints, 16), heatShieldMat);
    noseTipMesh.castShadow = true;
    noseCap.add(noseTipMesh);

    // Subtle dark hinge knuckle & seam rim on nosecone base
    const hingeKnuckle = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.09, 0.16), titaniumDarkMat);
    hingeKnuckle.position.set(-0.42, 0.04, 0);
    noseCap.add(hingeKnuckle);

    const noseSeam = new THREE.Mesh(new THREE.TorusGeometry(0.44, 0.016, 4, 20), carbonMat);
    noseSeam.rotation.x = Math.PI / 2;
    noseSeam.position.y = 0.01;
    noseCap.add(noseSeam);

    noseCap.position.y = NOSE_CAP_Y;
    stage3.add(noseCap);

    // =========================================================================
    // 4 ICONIC CREW DRAGON STRIPED RINGSAIL PARACHUTES (CLOTH SHADER)
    // =========================================================================
    const sharedClothUniforms = {
      uTime: { value: 0 },
      uAirspeed: { value: 18 },
      uReef: { value: 1 },
      uSunDir: { value: new THREE.Vector3(90, 95, 45).normalize() },
    };

    const baseChuteCanopyMat = new THREE.MeshStandardMaterial({
      map: chuteTex,
      roughness: 0.78,
      metalness: 0.02,
      side: THREE.DoubleSide,
    });
    const cordMat = new THREE.LineBasicMaterial({
      color: 0xd9d6ce,
      transparent: true,
      opacity: 0.78,
    });

    const chuteCanopies: THREE.Group[] = [];
    const canopyCount = 4;
    // Sized so adjacent canopies at 90° separation keep crisp sunlit clearance at max spread (-0.36 rad)
    const canopyRadius = 2.18;
    const lineLength = 9.7;
    const spreadAngle = 0.36;
    const domeGeo = new THREE.SphereGeometry(
      canopyRadius,
      24,
      8,
      0,
      Math.PI * 2,
      0.08,
      Math.PI * 0.44
    );

    for (let i = 0; i < canopyCount; i++) {
      const az = (i * Math.PI) / 2 + Math.PI / 4;
      const chuteArm = new THREE.Group();
      chuteArm.rotation.y = az;

      const tiltedCluster = new THREE.Group();
      tiltedCluster.name = `chute-canopy-${i}`;
      tiltedCluster.rotation.z = -spreadAngle;

      const phaseOffset = i * (Math.PI / 2);
      const canopyMat = i === 0 ? baseChuteCanopyMat : baseChuteCanopyMat.clone();
      canopyMat.customProgramCacheKey = () => 'falcon9-ringsail-cloth-v1';
      canopyMat.onBeforeCompile = (shader) => {
        shader.uniforms.uTime = sharedClothUniforms.uTime;
        shader.uniforms.uAirspeed = sharedClothUniforms.uAirspeed;
        shader.uniforms.uReef = sharedClothUniforms.uReef;
        shader.uniforms.uSunDir = sharedClothUniforms.uSunDir;
        shader.uniforms.uPhaseOffset = { value: phaseOffset };

        shader.vertexShader = shader.vertexShader
          .replace(
            '#include <common>',
            `#include <common>
            uniform float uTime;
            uniform float uAirspeed;
            uniform float uReef;
            uniform float uPhaseOffset;
            varying vec3 vChuteWorldPos;`
          )
          .replace(
            '#include <beginnormal_vertex>',
            `#include <beginnormal_vertex>
            {
              float _rLen = max(length(position), 0.0001);
              float _theta = acos(clamp(position.y / _rLen, -1.0, 1.0));
              float _thetaNorm = clamp((_theta - 0.08) / (3.14159265 * 0.44), 0.0, 1.0);
              float _azimuth = atan(position.z, position.x);
              float _sin6 = sin(_azimuth * 6.0);
              float _dGoreDaz = 6.0 * cos(_azimuth * 6.0) * (_sin6 / sqrt(_sin6 * _sin6 + 0.02));
              float _goreSlope = _dGoreDaz * 0.11 * sin(_thetaNorm * 3.14159) * (0.35 + 0.65 * uReef);
              vec3 _azTan = vec3(-sin(_azimuth), 0.0, cos(_azimuth));
              objectNormal = normalize(objectNormal - _azTan * (_goreSlope * 0.24));
            }`
          )
          .replace(
            '#include <begin_vertex>',
            `#include <begin_vertex>
            {
              float _rLen = max(length(transformed), 0.0001);
              float _theta = acos(clamp(transformed.y / _rLen, -1.0, 1.0));
              float _thetaNorm = clamp((_theta - 0.08) / (3.14159265 * 0.44), 0.0, 1.0);
              float _azimuth = atan(transformed.z, transformed.x);
              float _skirtMask = smoothstep(0.15, 1.0, _thetaNorm);

              float goreBulge = abs(sin(_azimuth * 6.0)) * 0.11 * sin(_thetaNorm * 3.14159) * (0.35 + 0.65 * uReef);
              float breathe = sin(uTime * 5.2 + uPhaseOffset) * 0.065 * _skirtMask;
              float ripple = sin(_thetaNorm * 20.0 - uTime * (9.5 + clamp(uAirspeed, 0.0, 50.0) * 0.45) + _azimuth * 3.0) * 0.032 * _skirtMask;

              float radialScale = 1.0 + goreBulge + breathe + ripple;
              transformed.xz *= radialScale;
              transformed.y += goreBulge * _rLen * 0.22;
            }`
          )
          .replace(
            '#include <project_vertex>',
            `#include <project_vertex>
            vChuteWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`
          );

        shader.fragmentShader = shader.fragmentShader
          .replace(
            '#include <common>',
            `#include <common>
            uniform vec3 uSunDir;
            varying vec3 vChuteWorldPos;`
          )
          .replace(
            '#include <opaque_fragment>',
            `{
              vec3 viewDir = normalize(cameraPosition - vChuteWorldPos);
              float backlit = pow(clamp(dot(-uSunDir, viewDir), 0.0, 1.0), 2.8) * 0.32;
              float ambientTrans = 0.12 * smoothstep(-0.05, 0.35, uSunDir.y);
              vec3 warmSunTint = vec3(1.04, 0.94, 0.80);
              outgoingLight += (backlit + ambientTrans) * diffuseColor.rgb * warmSunTint;
            }
            #include <opaque_fragment>`
          );
      };

      const dome = new THREE.Mesh(domeGeo, canopyMat);
      dome.name = 'canopy-dome';
      dome.position.y = lineLength;
      dome.scale.set(1.0, 0.82, 1.0);
      dome.castShadow = true;
      tiltedCluster.add(dome);

      const cordPositions: number[] = [];
      const hemY = lineLength + canopyRadius * 0.82 * Math.cos(0.08 + Math.PI * 0.44);
      const hemR = canopyRadius * Math.sin(0.08 + Math.PI * 0.44);
      const cordCount = 12;
      for (let c = 0; c < cordCount; c++) {
        const ca = (c * Math.PI * 2) / cordCount;
        cordPositions.push(0, 0, 0);
        cordPositions.push(Math.cos(ca) * hemR, hemY, Math.sin(ca) * hemR);
      }
      const cordGeo = new THREE.BufferGeometry();
      cordGeo.setAttribute('position', new THREE.Float32BufferAttribute(cordPositions, 3));
      const cords = new THREE.LineSegments(cordGeo, cordMat);
      cords.name = 'canopy-cords';
      tiltedCluster.add(cords);

      chuteArm.add(tiltedCluster);
      parachutes.add(chuteArm);
      chuteCanopies.push(tiltedCluster);
    }

    parachutes.position.set(0, CHUTE_MOUNT_Y, 0);
    parachutes.visible = false;
    parachutes.scale.setScalar(0.001);

    const updateChuteCloth = (
      timeSec: number,
      airspeedMps: number,
      reefFactor: number,
      sunDir: THREE.Vector3
    ): void => {
      sharedClothUniforms.uTime.value = timeSec;
      sharedClothUniforms.uAirspeed.value = airspeedMps;
      sharedClothUniforms.uReef.value = reefFactor;
      if (sunDir.lengthSq() > 1e-6) {
        sharedClothUniforms.uSunDir.value.copy(sunDir).normalize();
      }
    };

    return {
      stage1,
      stage2,
      stage3,
      parachutes,
      handles: {
        stage1NozzleGlow,
        stage2NozzleGlow,
        noseCap,
        noseCapY: NOSE_CAP_Y,
        chuteMountY: CHUTE_MOUNT_Y,
        beaconPos: { x: 0.45, y: 3.55, z: 0 },
        chuteCanopies,
        stage1Clamps,
        stage2Clamps,
        updateChuteCloth,
      },
    };
  },
};
