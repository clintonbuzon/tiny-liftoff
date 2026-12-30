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
  radialSegments = 22
): THREE.Group {
  const bellGroup = new THREE.Group();

  const points: THREE.Vector2[] = [];
  const steps = 10;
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
    const rimGeo = new THREE.TorusGeometry(r * 1.005, exitRadius * 0.035, 8, radialSegments);
    const rimMesh = new THREE.Mesh(rimGeo, exteriorMat);
    rimMesh.rotation.x = Math.PI / 2;
    rimMesh.position.y = height * frac;
    bellGroup.add(rimMesh);
  }

  return bellGroup;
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

    // =========================================================================
    // STAGE 1: HEAVY BOOSTER (y = 0 .. 16.0)
    // =========================================================================
    const s1TankGeo = new THREE.CylinderGeometry(1.62, 1.65, 13.4, 36);
    const s1Tank = new THREE.Mesh(s1TankGeo, stage1HullMat);
    s1Tank.position.y = 2.1 + 13.4 / 2;
    s1Tank.castShadow = true;
    s1Tank.receiveShadow = true;
    stage1.add(s1Tank);

    // Lower gunmetal thrust skirt (y = 1.05 .. 2.2)
    const thrustSkirt = new THREE.Mesh(new THREE.CylinderGeometry(1.66, 1.76, 1.25, 36), gunmetalMat);
    thrustSkirt.position.y = 1.65;
    thrustSkirt.castShadow = true;
    stage1.add(thrustSkirt);

    // Bottom thermal engine deck
    const engineDeck = new THREE.Mesh(new THREE.CylinderGeometry(1.68, 1.68, 0.22, 32), carbonMat);
    engineDeck.position.y = 1.08;
    stage1.add(engineDeck);

    // Upper interstage collar & machined separation ring
    const s1TopRing = new THREE.Mesh(new THREE.CylinderGeometry(1.58, 1.63, 0.62, 36), carbonMat);
    s1TopRing.position.y = 15.7;
    stage1.add(s1TopRing);

    const s1SepFlange = new THREE.Mesh(new THREE.TorusGeometry(1.6, 0.055, 8, 36), brushedTitaniumMat);
    s1SepFlange.rotation.x = Math.PI / 2;
    s1SepFlange.position.y = 15.96;
    stage1.add(s1SepFlange);

    // 4 sculpted gunmetal aerodynamic leg/stabilizer fairings
    for (let i = 0; i < 4; i++) {
      const angle = (i * Math.PI) / 2 + Math.PI / 4;
      const finGroup = new THREE.Group();
      finGroup.rotation.y = angle;

      const fairing = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.28, 3.8, 12), gunmetalMat);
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
    const racewayMain = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 13.1, 10), brushedTitaniumMat);
    racewayMain.position.set(1.68, 8.7, 0);
    stage1.add(racewayMain);

    const racewayAux = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.065, 11.2, 8), gunmetalMat);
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
        20
      );
      bell.position.set(offset.x, 0.0, offset.z);
      stage1.add(bell);
    }

    // =========================================================================
    // STAGE 2: ORBITAL CORE (y = 0 .. 9.5)
    // =========================================================================
    const interstageMat = carbonMat.clone();
    interstageMat.side = THREE.DoubleSide;
    const interstage = new THREE.Mesh(
      new THREE.CylinderGeometry(1.56, 1.6, 2.75, 36, 1, true),
      interstageMat
    );
    interstage.position.y = 2.75 / 2;
    interstage.castShadow = true;
    stage2.add(interstage);

    const s2BaseRing = new THREE.Mesh(new THREE.TorusGeometry(1.58, 0.055, 8, 36), brushedTitaniumMat);
    s2BaseRing.rotation.x = Math.PI / 2;
    s2BaseRing.position.y = 0.06;
    stage2.add(s2BaseRing);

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

    const vacBell = buildEngineBell(0.32, 0.96, 2.45, vacExteriorMat, vacGlowMat, 26);
    vacBell.position.y = 0.12;
    stage2.add(vacBell);

    const s2Tank = new THREE.Mesh(new THREE.CylinderGeometry(1.52, 1.56, 6.0, 36), stage2HullMat);
    s2Tank.position.y = 2.75 + 3.0;
    s2Tank.castShadow = true;
    s2Tank.receiveShadow = true;
    stage2.add(s2Tank);

    const s2Adapter = new THREE.Mesh(new THREE.CylinderGeometry(1.48, 1.52, 0.75, 36), gunmetalMat);
    s2Adapter.position.y = 8.75 + 0.375;
    stage2.add(s2Adapter);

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
    const heatShield = new THREE.Mesh(new THREE.LatheGeometry(hsPoints, 36), heatShieldMat);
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
    const capMesh = new THREE.Mesh(new THREE.LatheGeometry(capPoints, 36), capsuleHullMat);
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

    const bayMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.66, 0.68, 0.2, 24), carbonMat);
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
    const noseMesh = new THREE.Mesh(new THREE.LatheGeometry(nosePoints, 24), brushedTitaniumMat);
    noseMesh.castShadow = true;
    noseCap.add(noseMesh);

    const dockRing = new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.04, 8, 20), gunmetalMat);
    dockRing.rotation.x = Math.PI / 2;
    dockRing.position.y = 0.56;
    noseCap.add(dockRing);

    noseCap.position.y = 4.3;
    stage3.add(noseCap);

    // =========================================================================
    // TRIPLE REALISTIC STRIPED PARACHUTES
    // =========================================================================
    const chuteCanopyMat = new THREE.MeshStandardMaterial({
      map: chuteTex,
      roughness: 0.8,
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

    for (let i = 0; i < canopyCount; i++) {
      const az = (i * Math.PI * 2) / canopyCount + Math.PI / 6;
      const chuteArm = new THREE.Group();
      chuteArm.rotation.y = az;

      const tiltedCluster = new THREE.Group();
      tiltedCluster.rotation.z = -spreadAngle;

      const domeGeo = new THREE.SphereGeometry(
        canopyRadius,
        24,
        12,
        0,
        Math.PI * 2,
        0.08,
        Math.PI * 0.44
      );
      const dome = new THREE.Mesh(domeGeo, chuteCanopyMat);
      dome.position.y = lineLength;
      dome.scale.set(1.0, 0.82, 1.0);
      dome.castShadow = true;
      tiltedCluster.add(dome);

      const cordPositions: number[] = [];
      const hemY = lineLength + canopyRadius * 0.82 * Math.cos(0.08 + Math.PI * 0.44);
      const hemR = canopyRadius * Math.sin(0.08 + Math.PI * 0.44);
      const cordCount = 8;
      for (let c = 0; c < cordCount; c++) {
        const ca = (c * Math.PI * 2) / cordCount;
        cordPositions.push(0, 0, 0);
        cordPositions.push(Math.cos(ca) * hemR, hemY, Math.sin(ca) * hemR);
      }
      const cordGeo = new THREE.BufferGeometry();
      cordGeo.setAttribute('position', new THREE.Float32BufferAttribute(cordPositions, 3));
      const cords = new THREE.LineSegments(cordGeo, cordMat);
      tiltedCluster.add(cords);

      chuteArm.add(tiltedCluster);
      parachutes.add(chuteArm);
      chuteCanopies.push(tiltedCluster);
    }

    parachutes.position.set(0, 4.35, 0);
    parachutes.visible = false;
    parachutes.scale.setScalar(0.001);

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
      },
    };
  },
};
