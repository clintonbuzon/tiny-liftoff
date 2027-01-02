import * as THREE from 'three';
import type { RocketBuildResult, RocketSpec } from './types';

function seededNoise(i: number): number {
  const x = Math.sin(i * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

/**
 * Generates paired albedo + roughness textures for Stage 1:
 * weathered matte off-white upper tank, brushed satin stainless steel lower barrel,
 * fine circumferential weld seams, subtle soot/grime weathering, and technical markings.
 */
function createStage1Textures(): { map: THREE.CanvasTexture; roughnessMap: THREE.CanvasTexture; metalnessMap: THREE.CanvasTexture } {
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

  // 1. Upper weathered matte off-white cryo hull (y = 0..640)
  const whiteGrad = ctx.createLinearGradient(0, 0, 0, 640);
  whiteGrad.addColorStop(0, '#c8cbc8');
  whiteGrad.addColorStop(0.25, '#d9dad4');
  whiteGrad.addColorStop(0.7, '#d0d1cb');
  whiteGrad.addColorStop(1, '#bbbdb8');
  ctx.fillStyle = whiteGrad;
  ctx.fillRect(0, 0, w, 640);

  // Roughness: matte painted aluminum (~0.62)
  rCtx.fillStyle = '#9e9e9e';
  rCtx.fillRect(0, 0, w, 640);
  // Metalness: painted hull (~0.18)
  mCtx.fillStyle = '#2e2e2e';
  mCtx.fillRect(0, 0, w, 640);

  // 2. Lower brushed satin stainless steel tank barrel (y = 640..1024) — signature Option 2 look!
  const steelGrad = ctx.createLinearGradient(0, 640, 0, h);
  steelGrad.addColorStop(0, '#969896');
  steelGrad.addColorStop(0.45, '#86898a');
  steelGrad.addColorStop(0.82, '#696c6e');
  steelGrad.addColorStop(1, '#3c3e42'); // exhaust soot darkening near skirt
  ctx.fillStyle = steelGrad;
  ctx.fillRect(0, 640, w, h - 640);

  // Brushed horizontal grain lines on stainless section
  for (let i = 0; i < 420; i++) {
    const y = 640 + seededNoise(i) * (h - 640);
    const alpha = 0.04 + seededNoise(i + 100) * 0.07;
    ctx.fillStyle = i % 2 === 0 ? `rgba(255,250,240,${alpha})` : `rgba(30,32,36,${alpha})`;
    ctx.fillRect(0, y, w, 1 + (i % 2));
  }

  // Roughness: satin brushed steel (~0.36)
  rCtx.fillStyle = '#5c5c5c';
  rCtx.fillRect(0, 640, w, h - 640);
  // Metalness: true steel (~0.78)
  mCtx.fillStyle = '#c8c8c8';
  mCtx.fillRect(0, 640, w, h - 640);

  // 3. Organic flight weathering streaks & subtle cryo condensation grime across entire hull
  for (let i = 0; i < 240; i++) {
    const x = seededNoise(i * 3) * w;
    const y = seededNoise(i * 3 + 1) * h;
    const sw = 6 + seededNoise(i * 3 + 2) * 38;
    const sh = 18 + seededNoise(i * 7) * 95;
    ctx.fillStyle = i % 3 === 0 ? 'rgba(42, 40, 36, 0.055)' : 'rgba(225, 222, 214, 0.05)';
    ctx.fillRect(x, y, sw, sh);
  }

  // 4. Crisp machined vertical & circumferential panel weld seams
  ctx.strokeStyle = 'rgba(35, 38, 44, 0.34)';
  ctx.lineWidth = 2;
  for (let x = 0; x < w; x += 64) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  }
  for (let y = 72; y < h; y += 92) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
    // Subtle sunlit highlight right below weld seam
    ctx.strokeStyle = 'rgba(245, 240, 230, 0.16)';
    ctx.beginPath();
    ctx.moveTo(0, y + 2);
    ctx.lineTo(w, y + 2);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(35, 38, 44, 0.34)';
  }

  // 5. Restrained industrial charcoal technical roll markers & instrumentation ports (no bright colors!)
  ctx.fillStyle = '#22262c';
  ctx.fillRect(0, 0, w, 124); // dark weathered upper collar band
  rCtx.fillStyle = '#8a8a8a';
  rCtx.fillRect(0, 0, w, 124);
  mCtx.fillStyle = '#404040';
  mCtx.fillRect(0, 0, w, 124);

  // Subtle dark graphite calibration rectangles
  ctx.fillStyle = '#272b32';
  for (let i = 0; i < 4; i++) {
    ctx.fillRect(i * 128 + 38, 250, 44, 72);
    ctx.fillRect(i * 128 + 34, 830, 52, 92);
  }

  // Thin weathered bronze-steel ring dividing upper white and lower steel barrel
  ctx.fillStyle = '#3b3c3e';
  ctx.fillRect(0, 634, w, 10);

  const map = new THREE.CanvasTexture(colCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.anisotropy = 4;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;

  const metalnessMap = new THREE.CanvasTexture(metalCanvas);
  metalnessMap.wrapS = THREE.RepeatWrapping;

  return { map, roughnessMap, metalnessMap };
}

function createStage2Textures(): { map: THREE.CanvasTexture; roughnessMap: THREE.CanvasTexture } {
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

  // Satin brushed silver-ivory aerospace upper tank
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, '#c9cac4');
  grad.addColorStop(0.5, '#d5d5ce');
  grad.addColorStop(1, '#adb0ac');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  rCtx.fillStyle = '#6c6c6c';
  rCtx.fillRect(0, 0, w, h);

  // Subtle weathered streaks
  for (let i = 0; i < 120; i++) {
    ctx.fillStyle = i % 2 === 0 ? 'rgba(35,34,30,0.05)' : 'rgba(240,236,228,0.06)';
    ctx.fillRect(seededNoise(i * 5) * w, seededNoise(i * 5 + 1) * h, 10 + (i % 4) * 8, 35 + (i % 5) * 14);
  }

  // Machined weld ribs
  ctx.strokeStyle = 'rgba(32, 36, 42, 0.28)';
  ctx.lineWidth = 2;
  for (let x = 0; x < w; x += 64) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  }
  for (let y = 64; y < h; y += 84) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }

  // Crisp dark charcoal instrumentation collar near top
  ctx.fillStyle = '#20242b';
  ctx.fillRect(0, 38, w, 34);
  ctx.fillStyle = '#75685a'; // muted titanium/bronze trim line
  ctx.fillRect(0, 76, w, 8);

  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.anisotropy = 4;

  const roughnessMap = new THREE.CanvasTexture(rCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;

  return { map, roughnessMap };
}

/**
 * Option 2 signature: dark obsidian-charcoal thermal-tile crew capsule
 * with subtle ceramic seam grid and muted warm titanium heat-shield ring.
 */
function createCapsuleTexture(): THREE.CanvasTexture {
  const w = 512;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, '#363b42');
  grad.addColorStop(0.28, '#232830');
  grad.addColorStop(0.84, '#1b1f26');
  grad.addColorStop(0.92, '#7d7870'); // weathered titanium flange above heat shield
  grad.addColorStop(1, '#262321');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Fine TPS thermal tile grid seams
  ctx.strokeStyle = 'rgba(210, 215, 220, 0.11)';
  ctx.lineWidth = 1.5;
  for (let x = 0; x < w; x += 24) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h * 0.88);
    ctx.stroke();
  }
  for (let y = 0; y < h * 0.88; y += 32) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }

  // Subtle tile-to-tile tonal variation (authentic heat-shield ceramic sheen)
  for (let i = 0; i < 160; i++) {
    const tx = Math.floor(seededNoise(i * 2) * 21) * 24;
    const ty = Math.floor(seededNoise(i * 2 + 1) * 14) * 32;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.08)';
    ctx.fillRect(tx + 1, ty + 1, 22, 30);
  }

  // Subtle muted copper-bronze thermal seal ring near base
  ctx.fillStyle = '#8b5e3c';
  ctx.fillRect(0, 442, w, 8);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Authentic aerospace terracotta-orange & warm ivory parachute gores (muted, realistic fabric).
 */
function createParachuteTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  const stripes = 12;
  const stripeW = canvas.width / stripes;
  for (let i = 0; i < stripes; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#c45424' : '#e4dfd5';
    ctx.fillRect(i * stripeW, 0, stripeW + 1, canvas.height);
  }

  // Crown vent ring & horizontal ripstop reinforcement bands
  ctx.fillStyle = '#a8441b';
  ctx.fillRect(0, 0, canvas.width, 24);
  ctx.fillStyle = 'rgba(28, 25, 22, 0.14)';
  ctx.fillRect(0, canvas.height * 0.52, canvas.width, 4);
  ctx.fillRect(0, canvas.height - 14, canvas.width, 6);

  ctx.strokeStyle = 'rgba(20, 22, 26, 0.22)';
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
  tex.anisotropy = 4;
  return tex;
}

function buildEngineBell(
  throatRadius: number,
  exitRadius: number,
  height: number,
  exteriorMat: THREE.Material,
  glowMat: THREE.MeshStandardMaterial,
  radialSegments = 40
): THREE.Group {
  const bellGroup = new THREE.Group();

  const points: THREE.Vector2[] = [];
  const steps = 14;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const y = t * height;
    let r: number;
    if (t < 0.85) {
      const k = t / 0.85;
      r = exitRadius - (exitRadius - throatRadius) * Math.pow(k, 1.45);
    } else {
      const k = (t - 0.85) / 0.15;
      r = throatRadius + exitRadius * 0.18 * k;
    }
    points.push(new THREE.Vector2(r, y));
  }

  const outerGeo = new THREE.LatheGeometry(points, radialSegments);
  const outerMesh = new THREE.Mesh(outerGeo, exteriorMat);
  outerMesh.castShadow = true;
  bellGroup.add(outerMesh);

  const innerPoints = points.map((p) => new THREE.Vector2(Math.max(0.02, p.x * 0.92), p.y + 0.02));
  const innerGeo = new THREE.LatheGeometry(innerPoints, radialSegments);
  const innerMesh = new THREE.Mesh(innerGeo, glowMat);
  bellGroup.add(innerMesh);

  // Cooling manifold bands
  for (const frac of [0.06, 0.38]) {
    const r = THREE.MathUtils.lerp(exitRadius, throatRadius, frac * 0.85);
    const rimGeo = new THREE.TorusGeometry(r * 1.005, exitRadius * 0.035, 12, radialSegments);
    const rimMesh = new THREE.Mesh(rimGeo, exteriorMat);
    rimMesh.rotation.x = Math.PI / 2;
    rimMesh.position.y = height * frac;
    bellGroup.add(rimMesh);
  }

  return bellGroup;
}

/**
 * Builds a single articulated metallic separation clamp latch pivoted at local (0, 0, 0).
 * Mounted at (+flangeRadius, y, 0) inside an azimuth-rotated mount group so rotating
 * clampPivot.rotation.z negatively (e.g. 0 -> -1.35 rad) swings the latch arm cleanly outward.
 */
function buildSeparationClamp(
  armMat: THREE.Material,
  hingeMat: THREE.Material,
  scale = 1.0
): THREE.Group {
  const pivot = new THREE.Group();

  // Hinge knuckle pin along local Z (tangent to hull circumference)
  const knuckle = new THREE.Mesh(
    new THREE.CylinderGeometry(0.052 * scale, 0.052 * scale, 0.24 * scale, 16),
    hingeMat
  );
  knuckle.rotation.x = Math.PI / 2;
  pivot.add(knuckle);

  // Main articulated brushed-titanium clamp arm bridging upward across the stage seam
  const arm = new THREE.Mesh(
    new THREE.BoxGeometry(0.075 * scale, 0.44 * scale, 0.16 * scale),
    armMat
  );
  arm.position.set(0.042 * scale, 0.20 * scale, 0);
  arm.castShadow = true;
  pivot.add(arm);

  // Structural stiffening rib on outer face catching golden-hour specular light
  const rib = new THREE.Mesh(
    new THREE.BoxGeometry(0.035 * scale, 0.34 * scale, 0.065 * scale),
    hingeMat
  );
  rib.position.set(0.088 * scale, 0.18 * scale, 0);
  pivot.add(rib);

  // Upper locking jaw gripping the mating stage flange when closed
  const jaw = new THREE.Mesh(
    new THREE.BoxGeometry(0.145 * scale, 0.085 * scale, 0.18 * scale),
    hingeMat
  );
  jaw.position.set(0.005 * scale, 0.41 * scale, 0);
  pivot.add(jaw);

  return pivot;
}

const STAGE1_ENGINE_OFFSETS: ReadonlyArray<{ x: number; z: number; scale: number }> = [
  { x: 0, z: 0, scale: 1.05 },
  { x: 0.92, z: 0, scale: 0.92 },
  { x: -0.92, z: 0, scale: 0.92 },
  { x: 0, z: 0.92, scale: 0.92 },
  { x: 0, z: -0.92, scale: 0.92 },
];

export const aurora3Spec: RocketSpec = {
  id: 'aurora-3',
  name: 'Aurora III',
  stages: [
    {
      id: 'aurora3-stage1',
      heightM: 16.0,
      radiusM: 1.65,
      dryMassKg: 26_000,
      fuelMassKg: 184_000,
      thrustN: 10_260_000,
      burnSeconds: 46.5,
      engineCount: 5,
      plumeStyle: 'kerolox',
      engineOffsets: STAGE1_ENGINE_OFFSETS,
    },
    {
      id: 'aurora3-stage2',
      heightM: 9.5,
      radiusM: 1.55,
      dryMassKg: 6_500,
      fuelMassKg: 48_000,
      thrustN: 2_760_000,
      burnSeconds: 35.0,
      engineCount: 1,
      plumeStyle: 'hydrolox',
      engineOffsets: [{ x: 0, z: 0, scale: 1.45 }],
    },
    {
      id: 'aurora3-capsule',
      heightM: 5.2,
      radiusM: 1.5,
      dryMassKg: 5_200,
      fuelMassKg: 600,
      thrustN: 75_000,
      burnSeconds: 3.0,
      engineCount: 4,
      plumeStyle: 'methalox',
      engineOffsets: [
        { x: 0.95, z: 0, scale: 0.25 },
        { x: -0.95, z: 0, scale: 0.25 },
        { x: 0, z: 0.95, scale: 0.25 },
        { x: 0, z: -0.95, scale: 0.25 },
      ],
    },
  ],

  buildMeshes(): RocketBuildResult {
    const stage1 = new THREE.Group();
    stage1.name = 'aurora3-stage1';
    const stage2 = new THREE.Group();
    stage2.name = 'aurora3-stage2';
    const stage3 = new THREE.Group();
    stage3.name = 'aurora3-stage3';
    const parachutes = new THREE.Group();
    parachutes.name = 'aurora3-parachutes';

    const s1Maps = createStage1Textures();
    const s2Maps = createStage2Textures();
    const capsuleTex = createCapsuleTexture();
    const chuteTex = createParachuteTexture();

    // Physically-based weathered aerospace materials (reacting to Golden-Hour PMREM envMap!)
    const stage1HullMat = new THREE.MeshStandardMaterial({
      map: s1Maps.map,
      roughnessMap: s1Maps.roughnessMap,
      metalnessMap: s1Maps.metalnessMap,
      roughness: 1.0,
      metalness: 1.0,
    });
    const stage2HullMat = new THREE.MeshStandardMaterial({
      map: s2Maps.map,
      roughnessMap: s2Maps.roughnessMap,
      roughness: 0.9,
      metalness: 0.45,
    });
    const capsuleHullMat = new THREE.MeshPhysicalMaterial({
      map: capsuleTex,
      roughness: 0.46,
      metalness: 0.34,
      clearcoat: 0.22,
      clearcoatRoughness: 0.38,
    });
    const carbonMat = new THREE.MeshStandardMaterial({
      color: 0x22252b,
      roughness: 0.62,
      metalness: 0.38,
    });
    const gunmetalMat = new THREE.MeshStandardMaterial({
      color: 0x454a52,
      roughness: 0.38,
      metalness: 0.84,
    });
    const brushedTitaniumMat = new THREE.MeshStandardMaterial({
      color: 0x9aa0a6,
      roughness: 0.32,
      metalness: 0.88,
    });
    const sootNozzleMat = new THREE.MeshStandardMaterial({
      color: 0x2c2d31,
      roughness: 0.42,
      metalness: 0.82,
      side: THREE.DoubleSide,
    });
    const heatShieldMat = new THREE.MeshStandardMaterial({
      color: 0x231f1d,
      roughness: 0.86,
      metalness: 0.16,
    });
    const windowMat = new THREE.MeshPhysicalMaterial({
      color: 0x101822,
      roughness: 0.06,
      metalness: 0.45,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
    });

    const stage1NozzleGlow: THREE.MeshStandardMaterial[] = [];
    const stage2NozzleGlow: THREE.MeshStandardMaterial[] = [];
    const stage1Clamps: THREE.Object3D[] = [];
    const stage2Clamps: THREE.Object3D[] = [];

    const carbonDoubleMat = carbonMat.clone();
    carbonDoubleMat.side = THREE.DoubleSide;
    const gunmetalDoubleMat = gunmetalMat.clone();
    gunmetalDoubleMat.side = THREE.DoubleSide;

    // =========================================================================
    // STAGE 1: HEAVY BOOSTER (y = 0 .. 16.0)
    // =========================================================================
    const s1TankGeo = new THREE.CylinderGeometry(1.62, 1.65, 13.28, 56);
    const s1Tank = new THREE.Mesh(s1TankGeo, stage1HullMat);
    s1Tank.position.y = 2.1 + 13.28 / 2;
    s1Tank.castShadow = true;
    s1Tank.receiveShadow = true;
    stage1.add(s1Tank);

    // Lower gunmetal thrust skirt (y = 1.05 .. 2.2)
    const thrustSkirt = new THREE.Mesh(new THREE.CylinderGeometry(1.66, 1.76, 1.25, 56), gunmetalMat);
    thrustSkirt.position.y = 1.65;
    thrustSkirt.castShadow = true;
    stage1.add(thrustSkirt);

    // Bottom thermal engine deck
    const engineDeck = new THREE.Mesh(new THREE.CylinderGeometry(1.68, 1.68, 0.22, 48), carbonMat);
    engineDeck.position.y = 1.08;
    stage1.add(engineDeck);

    // Open upper interstage collar & machined metallic interior bay (y = 15.3 .. 15.98)
    const s1TopRing = new THREE.Mesh(
      new THREE.CylinderGeometry(1.58, 1.625, 0.64, 56, 1, true),
      carbonDoubleMat
    );
    s1TopRing.position.y = 15.66;
    stage1.add(s1TopRing);

    const s1InnerLiner = new THREE.Mesh(
      new THREE.CylinderGeometry(1.48, 1.52, 0.60, 56, 1, true),
      gunmetalDoubleMat
    );
    s1InnerLiner.position.y = 15.66;
    stage1.add(s1InnerLiner);

    const s1TopLip = new THREE.Mesh(new THREE.RingGeometry(1.46, 1.60, 56), brushedTitaniumMat);
    s1TopLip.rotation.x = -Math.PI / 2;
    s1TopLip.position.y = 15.97;
    stage1.add(s1TopLip);

    // 8 internal structural stringer ribs lining the Stage 1 interstage interior
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      const rib = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.56, 0.08), brushedTitaniumMat);
      rib.position.set(Math.cos(a) * 1.46, 15.66, Math.sin(a) * 1.46);
      rib.rotation.y = -a;
      stage1.add(rib);
    }

    // Domed metallic LOX upper bulkhead cap revealed as Stage 1 pulls away
    const s1LoxDome = new THREE.Mesh(
      new THREE.SphereGeometry(1.46, 48, 16, 0, Math.PI * 2, 0, Math.PI * 0.5),
      brushedTitaniumMat
    );
    s1LoxDome.position.y = 15.34;
    s1LoxDome.scale.set(1.0, 0.34, 1.0);
    stage1.add(s1LoxDome);

    const s1DomeWeldRing = new THREE.Mesh(new THREE.TorusGeometry(1.46, 0.042, 10, 48), gunmetalMat);
    s1DomeWeldRing.rotation.x = Math.PI / 2;
    s1DomeWeldRing.position.y = 15.36;
    stage1.add(s1DomeWeldRing);

    const s1PolarBoss = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.36, 0.14, 32), gunmetalMat);
    s1PolarBoss.position.y = 15.82;
    stage1.add(s1PolarBoss);

    const s1PolarCap = new THREE.Mesh(new THREE.CylinderGeometry(0.20, 0.22, 0.06, 24), brushedTitaniumMat);
    s1PolarCap.position.y = 15.90;
    stage1.add(s1PolarCap);

    // 4 central pneumatic separation pusher rods mounted on the LOX upper dome
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2;
      const pusherGroup = new THREE.Group();
      pusherGroup.rotation.y = a;

      const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.10, 0.34, 20), gunmetalMat);
      sleeve.position.set(0.82, 15.56, 0);
      pusherGroup.add(sleeve);

      const piston = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.42, 16), brushedTitaniumMat);
      piston.position.set(0.82, 15.74, 0);
      pusherGroup.add(piston);

      const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.04, 24), brushedTitaniumMat);
      pad.position.set(0.82, 15.95, 0);
      pusherGroup.add(pad);

      const brace = new THREE.Mesh(new THREE.BoxGeometry(0.50, 0.055, 0.06), gunmetalMat);
      brace.position.set(0.54, 15.78, 0);
      brace.rotation.z = -0.18;
      pusherGroup.add(brace);

      stage1.add(pusherGroup);
    }

    const s1SepFlange = new THREE.Mesh(new THREE.TorusGeometry(1.6, 0.055, 12, 56), brushedTitaniumMat);
    s1SepFlange.rotation.x = Math.PI / 2;
    s1SepFlange.position.y = 15.96;
    stage1.add(s1SepFlange);

    // 4 articulated metallic separation clamp latches around Stage 1 top flange (y = 15.92)
    for (let i = 0; i < 4; i++) {
      const angle = (i * Math.PI) / 2 + Math.PI / 4;
      const clampMount = new THREE.Group();
      clampMount.position.y = 15.92;
      clampMount.rotation.y = angle;

      const clampPivot = buildSeparationClamp(brushedTitaniumMat, gunmetalMat, 1.0);
      clampPivot.name = `stage1-clamp-${i}`;
      clampPivot.position.set(1.62, 0, 0);
      clampMount.add(clampPivot);

      stage1.add(clampMount);
      stage1Clamps.push(clampPivot);
    }

    // 4 sculpted gunmetal aerodynamic leg/stabilizer fairings
    for (let i = 0; i < 4; i++) {
      const angle = (i * Math.PI) / 2 + Math.PI / 4;
      const finGroup = new THREE.Group();
      finGroup.rotation.y = angle;

      const fairing = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.28, 3.8, 24), gunmetalMat);
      fairing.position.set(1.74, 2.95, 0);
      fairing.rotation.z = 0.06;
      fairing.castShadow = true;
      finGroup.add(fairing);

      const bladeShape = new THREE.Shape();
      bladeShape.moveTo(0, 0);
      bladeShape.lineTo(0.82, -0.18);
      bladeShape.lineTo(0.82, 0.52);
      bladeShape.lineTo(0, 2.15);
      bladeShape.closePath();

      const bladeGeo = new THREE.ExtrudeGeometry(bladeShape, {
        depth: 0.09,
        bevelEnabled: true,
        bevelThickness: 0.02,
        bevelSize: 0.018,
        bevelSegments: 2,
      });
      bladeGeo.translate(0, 0, -0.045);
      const blade = new THREE.Mesh(bladeGeo, carbonMat);
      blade.position.set(1.64, 1.32, 0);
      blade.castShadow = true;
      finGroup.add(blade);

      stage1.add(finGroup);
    }

    // Dual external LOX / avionics raceways + clamp collars
    const racewayMain = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 13.1, 20), brushedTitaniumMat);
    racewayMain.position.set(1.68, 8.7, 0);
    stage1.add(racewayMain);

    const racewayAux = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.065, 11.2, 16), gunmetalMat);
    racewayAux.position.set(-1.67, 7.8, 0.16);
    stage1.add(racewayAux);

    // 5 clustered heavy inconel engine bells
    for (const offset of STAGE1_ENGINE_OFFSETS) {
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
        0.22 * offset.scale,
        0.48 * offset.scale,
        1.12,
        sootNozzleMat,
        glowMat,
        36
      );
      bell.position.set(offset.x, 0.0, offset.z);
      stage1.add(bell);
    }

    // =========================================================================
    // STAGE 2: ORBITAL CORE (y = 0 .. 9.5)
    // =========================================================================
    const interstage = new THREE.Mesh(
      new THREE.CylinderGeometry(1.56, 1.6, 2.75, 56, 1, true),
      carbonDoubleMat
    );
    interstage.position.y = 2.75 / 2;
    interstage.castShadow = true;
    stage2.add(interstage);

    const s2BaseRing = new THREE.Mesh(new THREE.TorusGeometry(1.58, 0.055, 12, 56), brushedTitaniumMat);
    s2BaseRing.rotation.x = Math.PI / 2;
    s2BaseRing.position.y = 0.06;
    stage2.add(s2BaseRing);

    // Internal interstage structural frame & aft engine thrust bulkhead ceiling (y = 0 .. 2.75)
    const s2InterstageFrame = new THREE.Mesh(new THREE.TorusGeometry(1.52, 0.038, 10, 48), gunmetalMat);
    s2InterstageFrame.rotation.x = Math.PI / 2;
    s2InterstageFrame.position.y = 1.38;
    stage2.add(s2InterstageFrame);

    const s2AftBulkhead = new THREE.Mesh(new THREE.CylinderGeometry(1.53, 1.55, 0.14, 48), gunmetalMat);
    s2AftBulkhead.position.y = 2.70;
    stage2.add(s2AftBulkhead);

    const vacGlowMat = new THREE.MeshStandardMaterial({
      color: 0x382218,
      emissive: new THREE.Color(0xff6b21),
      emissiveIntensity: 0,
      roughness: 0.42,
      metalness: 0.48,
      side: THREE.DoubleSide,
    });
    stage2NozzleGlow.push(vacGlowMat);

    const vacExteriorMat = new THREE.MeshStandardMaterial({
      color: 0x30343b,
      emissive: new THREE.Color(0xe64a10),
      emissiveIntensity: 0,
      roughness: 0.36,
      metalness: 0.78,
      side: THREE.DoubleSide,
    });
    stage2NozzleGlow.push(vacExteriorMat);

    const vacBell = buildEngineBell(0.32, 0.96, 2.45, vacExteriorMat, vacGlowMat, 48);
    vacBell.position.y = 0.12;
    stage2.add(vacBell);

    // Gleaming metallic vacuum engine gimbal collar & twin TVC actuators (y = 2.1 .. 2.68)
    const gimbalCollar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.46, 0.42, 0.36, 36),
      brushedTitaniumMat
    );
    gimbalCollar.position.y = 2.42;
    stage2.add(gimbalCollar);

    const gimbalFlange = new THREE.Mesh(new THREE.TorusGeometry(0.48, 0.048, 12, 36), gunmetalMat);
    gimbalFlange.rotation.x = Math.PI / 2;
    gimbalFlange.position.y = 2.34;
    stage2.add(gimbalFlange);

    for (const sideSign of [-1, 1]) {
      const actuatorHousing = new THREE.Mesh(
        new THREE.CylinderGeometry(0.055, 0.065, 0.56, 16),
        gunmetalMat
      );
      actuatorHousing.position.set(0, 2.50, sideSign * 0.78);
      actuatorHousing.rotation.x = sideSign * 1.05;
      stage2.add(actuatorHousing);

      const actuatorRod = new THREE.Mesh(
        new THREE.CylinderGeometry(0.032, 0.032, 0.42, 14),
        brushedTitaniumMat
      );
      actuatorRod.position.set(0, 2.39, sideSign * 0.58);
      actuatorRod.rotation.x = sideSign * 1.05;
      stage2.add(actuatorRod);
    }

    // Turbopump assembly & angled metallic gas-generator exhaust pipe beside the vacuum nozzle bell
    const turboHousing = new THREE.Mesh(
      new THREE.CylinderGeometry(0.20, 0.22, 0.48, 24),
      gunmetalMat
    );
    turboHousing.position.set(0.66, 2.26, 0.24);
    stage2.add(turboHousing);

    for (const fy of [2.04, 2.48]) {
      const turboFlange = new THREE.Mesh(
        new THREE.CylinderGeometry(0.245, 0.245, 0.05, 24),
        brushedTitaniumMat
      );
      turboFlange.position.set(0.66, fy, 0.24);
      stage2.add(turboFlange);
    }

    const turboElbow = new THREE.Mesh(
      new THREE.TorusGeometry(0.22, 0.065, 12, 24, Math.PI * 0.55),
      brushedTitaniumMat
    );
    turboElbow.position.set(0.46, 2.26, 0.24);
    turboElbow.rotation.z = Math.PI * 0.45;
    stage2.add(turboElbow);

    const exhaustPipe = new THREE.Mesh(
      new THREE.CylinderGeometry(0.085, 0.12, 1.98, 24),
      brushedTitaniumMat
    );
    exhaustPipe.position.set(0.94, 1.22, 0.24);
    exhaustPipe.rotation.z = 0.18;
    stage2.add(exhaustPipe);

    const exhaustTip = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.024, 10, 24), sootNozzleMat);
    exhaustTip.rotation.x = Math.PI / 2;
    exhaustTip.rotation.y = 0.18;
    exhaustTip.position.set(1.12, 0.25, 0.24);
    stage2.add(exhaustTip);

    // Opposite-side cryogenic feed line into combustion chamber
    const cryoFeedLine = new THREE.Mesh(
      new THREE.CylinderGeometry(0.065, 0.065, 0.85, 18),
      brushedTitaniumMat
    );
    cryoFeedLine.position.set(-0.56, 2.28, -0.18);
    cryoFeedLine.rotation.z = -0.26;
    stage2.add(cryoFeedLine);

    const s2Tank = new THREE.Mesh(new THREE.CylinderGeometry(1.52, 1.56, 6.0, 56), stage2HullMat);
    s2Tank.position.y = 2.75 + 3.0;
    s2Tank.castShadow = true;
    s2Tank.receiveShadow = true;
    stage2.add(s2Tank);

    // Open upper payload adapter collar (y = 8.75 .. 9.50) housing Stage 2 bulkhead & separation ring
    const s2Adapter = new THREE.Mesh(
      new THREE.CylinderGeometry(1.48, 1.52, 0.75, 56, 1, true),
      gunmetalDoubleMat
    );
    s2Adapter.position.y = 8.75 + 0.375;
    stage2.add(s2Adapter);

    const s2AdapterLiner = new THREE.Mesh(
      new THREE.CylinderGeometry(1.38, 1.44, 0.68, 48, 1, true),
      carbonDoubleMat
    );
    s2AdapterLiner.position.y = 9.12;
    stage2.add(s2AdapterLiner);

    // Domed metallic Stage 2 top bulkhead revealed when Stage 3 capsule separates into Orbit
    const s2TopDome = new THREE.Mesh(
      new THREE.SphereGeometry(1.39, 48, 16, 0, Math.PI * 2, 0, Math.PI * 0.5),
      brushedTitaniumMat
    );
    s2TopDome.position.y = 8.84;
    s2TopDome.scale.set(1.0, 0.34, 1.0);
    stage2.add(s2TopDome);

    const s2TopBoss = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.30, 0.11, 32), gunmetalMat);
    s2TopBoss.position.y = 9.33;
    stage2.add(s2TopBoss);

    // 4 compact metallic payload separation pusher struts inside Stage 2 adapter
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2;
      const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.055, 0.36, 16), brushedTitaniumMat);
      strut.position.set(Math.cos(a) * 0.92, 9.28, Math.sin(a) * 0.92);
      stage2.add(strut);

      const strutPad = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.035, 20), gunmetalMat);
      strutPad.position.set(Math.cos(a) * 0.92, 9.46, Math.sin(a) * 0.92);
      stage2.add(strutPad);
    }

    // Visible brushed-titanium payload separation ring & top mating bevel
    const s2PayloadRing = new THREE.Mesh(
      new THREE.TorusGeometry(1.48, 0.052, 12, 56),
      brushedTitaniumMat
    );
    s2PayloadRing.rotation.x = Math.PI / 2;
    s2PayloadRing.position.y = 9.48;
    stage2.add(s2PayloadRing);

    const s2PayloadLip = new THREE.Mesh(new THREE.RingGeometry(1.37, 1.49, 56), brushedTitaniumMat);
    s2PayloadLip.rotation.x = -Math.PI / 2;
    s2PayloadLip.position.y = 9.49;
    stage2.add(s2PayloadLip);

    // 4 articulated metallic separation clamp latches around Stage 2 top adapter (y = 9.45)
    for (let i = 0; i < 4; i++) {
      const angle = (i * Math.PI) / 2 + Math.PI / 4;
      const clampMount = new THREE.Group();
      clampMount.position.y = 9.45;
      clampMount.rotation.y = angle;

      const clampPivot = buildSeparationClamp(brushedTitaniumMat, gunmetalMat, 0.92);
      clampPivot.name = `stage2-clamp-${i}`;
      clampPivot.position.set(1.50, 0, 0);
      clampMount.add(clampPivot);

      stage2.add(clampMount);
      stage2Clamps.push(clampPivot);
    }

    // =========================================================================
    // STAGE 3: OBSIDIAN THERMAL-TILE CREW CAPSULE (y = 0 .. 5.2)
    // =========================================================================
    const hsPoints = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(0.65, 0.04),
      new THREE.Vector2(1.18, 0.16),
      new THREE.Vector2(1.52, 0.38),
      new THREE.Vector2(1.5, 0.48),
    ];
    const heatShield = new THREE.Mesh(new THREE.LatheGeometry(hsPoints, 56), heatShieldMat);
    heatShield.castShadow = true;
    stage3.add(heatShield);

    const capPoints = [
      new THREE.Vector2(1.5, 0.46),
      new THREE.Vector2(1.47, 1.05),
      new THREE.Vector2(1.26, 2.3),
      new THREE.Vector2(0.95, 3.6),
      new THREE.Vector2(0.72, 4.25),
      new THREE.Vector2(0.66, 4.32),
    ];
    const capMesh = new THREE.Mesh(new THREE.LatheGeometry(capPoints, 56), capsuleHullMat);
    capMesh.castShadow = true;
    capMesh.receiveShadow = true;
    stage3.add(capMesh);

    // 3 sleek recessed viewport windows with brushed titanium bezels
    for (let i = 0; i < 3; i++) {
      const winAngle = (i * Math.PI * 2) / 3 + 0.35;
      const winGroup = new THREE.Group();
      winGroup.rotation.y = winAngle;

      const bezel = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.6, 0.54), brushedTitaniumMat);
      bezel.position.set(1.18, 2.48, 0);
      bezel.rotation.z = 0.25;
      winGroup.add(bezel);

      const glass = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.46, 0.4), windowMat);
      glass.position.set(1.2, 2.48, 0);
      glass.rotation.z = 0.25;
      winGroup.add(glass);

      stage3.add(winGroup);
    }

    // 4 subtle metallic RCS thruster pods
    for (let i = 0; i < 4; i++) {
      const rcsAngle = (i * Math.PI) / 2;
      const pod = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.36, 0.22), gunmetalMat);
      pod.position.set(Math.cos(rcsAngle) * 1.38, 1.15, Math.sin(rcsAngle) * 1.38);
      pod.rotation.y = -rcsAngle;
      stage3.add(pod);
    }

    const bayMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.66, 0.68, 0.2, 48), carbonMat);
    bayMesh.position.y = 4.34;
    stage3.add(bayMesh);

    // Brushed titanium docking nose cap (pops off cleanly on chute deploy)
    const noseCap = new THREE.Group();
    noseCap.name = 'noseCap';
    const nosePoints = [
      new THREE.Vector2(0.68, 0.0),
      new THREE.Vector2(0.62, 0.32),
      new THREE.Vector2(0.45, 0.65),
      new THREE.Vector2(0.22, 0.85),
      new THREE.Vector2(0.0, 0.9),
    ];
    const noseMesh = new THREE.Mesh(new THREE.LatheGeometry(nosePoints, 48), brushedTitaniumMat);
    noseMesh.castShadow = true;
    noseCap.add(noseMesh);

    const dockRing = new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.04, 12, 48), gunmetalMat);
    dockRing.rotation.x = Math.PI / 2;
    dockRing.position.y = 0.56;
    noseCap.add(dockRing);

    noseCap.position.y = 4.3;
    stage3.add(noseCap);

    // =========================================================================
    // TRIPLE REALISTIC STRIPED RINGSAIL PARACHUTES (CLOTH SHADER + BACKLIT NYLON)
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
    const canopyCount = 3;
    const canopyRadius = 3.15;
    const lineLength = 9.5;
    const spreadAngle = 0.34;
    const domeGeo = new THREE.SphereGeometry(
      canopyRadius,
      48,
      20,
      0,
      Math.PI * 2,
      0.08,
      Math.PI * 0.44
    );

    for (let i = 0; i < canopyCount; i++) {
      const az = (i * Math.PI * 2) / canopyCount + Math.PI / 6;
      const chuteArm = new THREE.Group();
      chuteArm.rotation.y = az;

      const tiltedCluster = new THREE.Group();
      tiltedCluster.name = `chute-canopy-${i}`;
      tiltedCluster.rotation.z = -spreadAngle;

      const phaseOffset = i * 2.094;
      const canopyMat = i === 0 ? baseChuteCanopyMat : baseChuteCanopyMat.clone();
      canopyMat.customProgramCacheKey = () => 'aurora3-ringsail-cloth-v1';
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

    parachutes.position.set(0, 4.35, 0);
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
        chuteCanopies,
        stage1Clamps,
        stage2Clamps,
        updateChuteCloth,
      },
    };
  },
};
