import * as THREE from 'three';
import type { RocketBuildResult, RocketSpec } from './types';

function createStage1HullTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 1024;
  const ctx = canvas.getContext('2d')!;

  // Base aerospace matte white
  const grad = ctx.createLinearGradient(0, 0, 0, canvas.height);
  grad.addColorStop(0, '#eef2f6');
  grad.addColorStop(0.78, '#e6ebf0');
  grad.addColorStop(0.92, '#cfd6de');
  grad.addColorStop(1, '#9ea7b2'); // subtle exhaust soot near bottom skirt
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Subtle vertical weld seams
  ctx.strokeStyle = 'rgba(70, 82, 98, 0.14)';
  ctx.lineWidth = 2;
  for (let x = 0; x < canvas.width; x += 64) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, canvas.height);
    ctx.stroke();
  }

  // Horizontal circumferential ring seams
  ctx.strokeStyle = 'rgba(55, 65, 81, 0.22)';
  ctx.lineWidth = 3;
  for (let y = 90; y < canvas.height; y += 128) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(canvas.width, y);
    ctx.stroke();
  }

  // Iconic Saturn-V / aerospace black-and-white roll-pattern band near top
  const bandY = 96;
  const bandH = 112;
  ctx.fillStyle = '#141821';
  const blockW = canvas.width / 8;
  for (let i = 0; i < 8; i++) {
    if (i % 2 === 0) {
      ctx.fillRect(i * blockW, bandY, blockW, bandH);
    }
  }
  // Crisp thin accent stripes framing roll pattern
  ctx.fillStyle = '#1e2430';
  ctx.fillRect(0, bandY - 12, canvas.width, 8);
  ctx.fillRect(0, bandY + bandH + 4, canvas.width, 8);

  // Subtle orange-red aerospace alignment chevron stripe mid-hull
  ctx.fillStyle = '#d9480f';
  ctx.fillRect(0, 480, canvas.width, 16);
  ctx.fillStyle = '#181e29';
  ctx.fillRect(0, 500, canvas.width, 6);

  // Lower black aerodynamic roll quadrants above thrust skirt
  const lowerY = 790;
  const lowerH = 135;
  ctx.fillStyle = '#171c26';
  for (let i = 0; i < 4; i++) {
    if (i % 2 === 0) {
      ctx.fillRect(i * (canvas.width / 4), lowerY, canvas.width / 4, lowerH);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

function createStage2HullTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#edf1f5';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Subtle panel ribs
  ctx.strokeStyle = 'rgba(65, 78, 95, 0.16)';
  ctx.lineWidth = 2;
  for (let x = 0; x < canvas.width; x += 64) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, canvas.height);
    ctx.stroke();
  }
  for (let y = 64; y < canvas.height; y += 96) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(canvas.width, y);
    ctx.stroke();
  }

  // Dark upper instrumentation band
  ctx.fillStyle = '#1a202c';
  ctx.fillRect(0, 44, canvas.width, 34);
  ctx.fillStyle = '#ea580c';
  ctx.fillRect(0, 82, canvas.width, 10);

  // Roll markers
  ctx.fillStyle = '#1a202c';
  for (let i = 0; i < 4; i++) {
    ctx.fillRect(i * 128 + 20, 220, 40, 90);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

function createCapsuleTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  // Clean thermal silver-white hull
  const grad = ctx.createLinearGradient(0, 0, 0, canvas.height);
  grad.addColorStop(0, '#dde3ea');
  grad.addColorStop(0.5, '#f1f5f9');
  grad.addColorStop(0.88, '#e2e8f0');
  grad.addColorStop(1, '#475569');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Thermal tile grid lines
  ctx.strokeStyle = 'rgba(51, 65, 85, 0.16)';
  ctx.lineWidth = 2;
  for (let x = 0; x < canvas.width; x += 32) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, canvas.height);
    ctx.stroke();
  }
  for (let y = 0; y < canvas.height; y += 48) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(canvas.width, y);
    ctx.stroke();
  }

  // Subtle dark orbital stripe near base above heat shield
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(0, 420, canvas.width, 28);
  ctx.fillStyle = '#f97316';
  ctx.fillRect(0, 404, canvas.width, 10);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

function createParachuteTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  // 12 alternating international safety orange and crisp white gores
  const stripes = 12;
  const stripeW = canvas.width / stripes;
  for (let i = 0; i < stripes; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#f97316' : '#f8fafc';
    ctx.fillRect(i * stripeW, 0, stripeW + 1, canvas.height);
  }

  // Horizontal reinforcement vent ring near crown and hem
  ctx.fillStyle = '#ea580c';
  ctx.fillRect(0, 0, canvas.width, 26);
  ctx.fillStyle = 'rgba(15, 23, 42, 0.16)';
  ctx.fillRect(0, canvas.height - 14, canvas.width, 6);

  // Subtle vertical gore stitching lines
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.22)';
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

  // Parabolic bell contour from exit (y = 0) up to throat (y = height)
  const points: THREE.Vector2[] = [];
  const steps = 10;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const y = t * height;
    // Parabolic flare widest at exit (t=0), narrowest at throat (t=0.85), slight collar at top
    let r: number;
    if (t < 0.85) {
      const k = t / 0.85;
      r = exitRadius - (exitRadius - throatRadius) * Math.pow(k, 1.45);
    } else {
      const k = (t - 0.85) / 0.15;
      r = throatRadius + (exitRadius * 0.18) * k;
    }
    points.push(new THREE.Vector2(r, y));
  }

  const outerGeo = new THREE.LatheGeometry(points, radialSegments);
  const outerMesh = new THREE.Mesh(outerGeo, exteriorMat);
  outerMesh.castShadow = true;
  bellGroup.add(outerMesh);

  // Inner glowing throat/exit cone (visible when looking from underneath!)
  const innerPoints = points.map((p) => new THREE.Vector2(Math.max(0.02, p.x * 0.92), p.y + 0.02));
  const innerGeo = new THREE.LatheGeometry(innerPoints, radialSegments);
  const innerMesh = new THREE.Mesh(innerGeo, glowMat);
  bellGroup.add(innerMesh);

  // Reinforcement cooling ring around exit rim
  const rimGeo = new THREE.TorusGeometry(exitRadius * 0.99, exitRadius * 0.045, 8, radialSegments);
  const rimMesh = new THREE.Mesh(rimGeo, exteriorMat);
  rimMesh.rotation.x = Math.PI / 2;
  rimMesh.position.y = 0.04;
  bellGroup.add(rimMesh);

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
      thrustN: 3_650_000,
      burnSeconds: 11.2,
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
      thrustN: 980_000,
      burnSeconds: 9.5,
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

    const stage1Tex = createStage1HullTexture();
    const stage2Tex = createStage2HullTexture();
    const capsuleTex = createCapsuleTexture();
    const chuteTex = createParachuteTexture();

    // Shared PBR aerospace materials
    const stage1HullMat = new THREE.MeshStandardMaterial({
      map: stage1Tex,
      roughness: 0.42,
      metalness: 0.14,
    });
    const stage2HullMat = new THREE.MeshStandardMaterial({
      map: stage2Tex,
      roughness: 0.38,
      metalness: 0.16,
    });
    const capsuleHullMat = new THREE.MeshPhysicalMaterial({
      map: capsuleTex,
      roughness: 0.34,
      metalness: 0.18,
      clearcoat: 0.28,
      clearcoatRoughness: 0.3,
    });
    const carbonMat = new THREE.MeshStandardMaterial({
      color: 0x1a1f29,
      roughness: 0.56,
      metalness: 0.32,
    });
    const darkMetalMat = new THREE.MeshStandardMaterial({
      color: 0x353c48,
      roughness: 0.36,
      metalness: 0.82,
    });
    const titaniumMat = new THREE.MeshStandardMaterial({
      color: 0x8f9aa8,
      roughness: 0.3,
      metalness: 0.86,
    });
    const sootNozzleMat = new THREE.MeshStandardMaterial({
      color: 0x262930,
      roughness: 0.46,
      metalness: 0.78,
      side: THREE.DoubleSide,
    });
    const heatShieldMat = new THREE.MeshStandardMaterial({
      color: 0x241f21,
      roughness: 0.82,
      metalness: 0.15,
    });
    const windowMat = new THREE.MeshPhysicalMaterial({
      color: 0x0b1629,
      roughness: 0.08,
      metalness: 0.35,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
    });

    const stage1NozzleGlow: THREE.MeshStandardMaterial[] = [];
    const stage2NozzleGlow: THREE.MeshStandardMaterial[] = [];

    // =========================================================================
    // STAGE 1: HEAVY BOOSTER (y = 0 .. 16.0)
    // =========================================================================
    const s1TankGeo = new THREE.CylinderGeometry(1.62, 1.65, 13.4, 32);
    const s1Tank = new THREE.Mesh(s1TankGeo, stage1HullMat);
    s1Tank.position.y = 2.1 + 13.4 / 2; // 2.1 .. 15.5
    s1Tank.castShadow = true;
    s1Tank.receiveShadow = true;
    stage1.add(s1Tank);

    // Lower metallic thrust skirt (y = 1.05 .. 2.2)
    const thrustSkirtGeo = new THREE.CylinderGeometry(1.66, 1.76, 1.25, 32);
    const thrustSkirt = new THREE.Mesh(thrustSkirtGeo, darkMetalMat);
    thrustSkirt.position.y = 1.65;
    thrustSkirt.castShadow = true;
    stage1.add(thrustSkirt);

    // Bottom thermal engine deck plate
    const engineDeckGeo = new THREE.CylinderGeometry(1.68, 1.68, 0.22, 32);
    const engineDeck = new THREE.Mesh(engineDeckGeo, carbonMat);
    engineDeck.position.y = 1.08;
    stage1.add(engineDeck);

    // Upper interstage staging collar (y = 15.4 .. 16.0)
    const s1TopRingGeo = new THREE.CylinderGeometry(1.58, 1.63, 0.62, 32);
    const s1TopRing = new THREE.Mesh(s1TopRingGeo, carbonMat);
    s1TopRing.position.y = 15.7;
    stage1.add(s1TopRing);

    const s1SepFlangeGeo = new THREE.TorusGeometry(1.6, 0.055, 8, 32);
    const s1SepFlange = new THREE.Mesh(s1SepFlangeGeo, titaniumMat);
    s1SepFlange.rotation.x = Math.PI / 2;
    s1SepFlange.position.y = 15.96;
    stage1.add(s1SepFlange);

    // 4 aerodynamic base fins / landing-leg fairings
    for (let i = 0; i < 4; i++) {
      const angle = (i * Math.PI) / 2 + Math.PI / 4;
      const finGroup = new THREE.Group();
      finGroup.rotation.y = angle;

      // Sculpted aerodynamic fairing + crisp stabilizer fin
      const fairingGeo = new THREE.BoxGeometry(0.32, 3.2, 0.56);
      const fairing = new THREE.Mesh(fairingGeo, carbonMat);
      fairing.position.set(1.75, 2.7, 0);
      fairing.rotation.z = 0.08;
      fairing.castShadow = true;
      finGroup.add(fairing);

      const bladeShape = new THREE.Shape();
      bladeShape.moveTo(0, 0);
      bladeShape.lineTo(0.85, -0.22);
      bladeShape.lineTo(0.85, 0.55);
      bladeShape.lineTo(0, 2.1);
      bladeShape.closePath();

      const bladeGeo = new THREE.ExtrudeGeometry(bladeShape, {
        depth: 0.1,
        bevelEnabled: true,
        bevelThickness: 0.025,
        bevelSize: 0.02,
        bevelSegments: 2,
      });
      bladeGeo.translate(0, 0, -0.05);
      const blade = new THREE.Mesh(bladeGeo, darkMetalMat);
      blade.position.set(1.62, 1.35, 0);
      blade.castShadow = true;
      finGroup.add(blade);

      stage1.add(finGroup);
    }

    // External LOX feedline raceway running up Stage 1
    const racewayGeo = new THREE.CylinderGeometry(0.11, 0.11, 13.0, 10);
    const raceway = new THREE.Mesh(racewayGeo, titaniumMat);
    raceway.position.set(1.68, 8.7, 0);
    stage1.add(raceway);

    // 5 clustered heavy engine bells (tips right at y = 0)
    for (const offset of STAGE1_ENGINE_OFFSETS) {
      const glowMat = new THREE.MeshStandardMaterial({
        color: 0x3a2010,
        emissive: new THREE.Color(0xff9933),
        emissiveIntensity: 0,
        roughness: 0.5,
        metalness: 0.3,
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
    // STAGE 2: ORBITAL CORE (y = 0 .. 9.5 in local stage2 space)
    // =========================================================================
    // Dark carbon interstage skirt shrouding the vacuum nozzle (y = 0 .. 2.75)
    const interstageGeo = new THREE.CylinderGeometry(1.56, 1.6, 2.75, 32, 1, true);
    const interstageMat = carbonMat.clone();
    interstageMat.side = THREE.DoubleSide;
    const interstage = new THREE.Mesh(interstageGeo, interstageMat);
    interstage.position.y = 2.75 / 2;
    interstage.castShadow = true;
    stage2.add(interstage);

    // Separation clamp ring at Stage 2 base
    const s2BaseRing = new THREE.Mesh(
      new THREE.TorusGeometry(1.58, 0.055, 8, 32),
      titaniumMat
    );
    s2BaseRing.rotation.x = Math.PI / 2;
    s2BaseRing.position.y = 0.06;
    stage2.add(s2BaseRing);

    // Large vacuum-optimized engine bell (radiatively cooled glow!)
    const vacGlowMat = new THREE.MeshStandardMaterial({
      color: 0x3b241a,
      emissive: new THREE.Color(0xff6b21),
      emissiveIntensity: 0,
      roughness: 0.42,
      metalness: 0.45,
      side: THREE.DoubleSide,
    });
    stage2NozzleGlow.push(vacGlowMat);

    const vacExteriorMat = new THREE.MeshStandardMaterial({
      color: 0x2d323c,
      emissive: new THREE.Color(0xea480a),
      emissiveIntensity: 0,
      roughness: 0.38,
      metalness: 0.72,
      side: THREE.DoubleSide,
    });
    stage2NozzleGlow.push(vacExteriorMat);

    const vacBell = buildEngineBell(0.32, 0.96, 2.45, vacExteriorMat, vacGlowMat, 26);
    vacBell.position.y = 0.12;
    stage2.add(vacBell);

    // Stage 2 white upper propellant tank (y = 2.75 .. 8.75)
    const s2TankGeo = new THREE.CylinderGeometry(1.52, 1.56, 6.0, 32);
    const s2Tank = new THREE.Mesh(s2TankGeo, stage2HullMat);
    s2Tank.position.y = 2.75 + 3.0;
    s2Tank.castShadow = true;
    s2Tank.receiveShadow = true;
    stage2.add(s2Tank);

    // Stage 2 upper service ring / capsule adapter (y = 8.75 .. 9.5)
    const s2AdapterGeo = new THREE.CylinderGeometry(1.48, 1.52, 0.75, 32);
    const s2Adapter = new THREE.Mesh(s2AdapterGeo, darkMetalMat);
    s2Adapter.position.y = 8.75 + 0.375;
    stage2.add(s2Adapter);

    // =========================================================================
    // STAGE 3: CREW CAPSULE (y = 0 .. 5.2 in local stage3 space)
    // =========================================================================
    // Curved dark ablative heat shield (y = 0 .. 0.48)
    const hsPoints = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(0.65, 0.04),
      new THREE.Vector2(1.18, 0.16),
      new THREE.Vector2(1.52, 0.38),
      new THREE.Vector2(1.5, 0.48),
    ];
    const hsGeo = new THREE.LatheGeometry(hsPoints, 32);
    const heatShield = new THREE.Mesh(hsGeo, heatShieldMat);
    heatShield.castShadow = true;
    stage3.add(heatShield);

    // Conical crew module pressure hull (y = 0.46 .. 4.3)
    const capPoints = [
      new THREE.Vector2(1.5, 0.46),
      new THREE.Vector2(1.47, 1.05),
      new THREE.Vector2(1.26, 2.3),
      new THREE.Vector2(0.95, 3.6),
      new THREE.Vector2(0.72, 4.25),
      new THREE.Vector2(0.66, 4.32),
    ];
    const capGeo = new THREE.LatheGeometry(capPoints, 32);
    const capMesh = new THREE.Mesh(capGeo, capsuleHullMat);
    capMesh.castShadow = true;
    capMesh.receiveShadow = true;
    stage3.add(capMesh);

    // 3 sleek recessed viewport windows around capsule
    for (let i = 0; i < 3; i++) {
      const winAngle = (i * Math.PI * 2) / 3 + 0.35;
      const winGroup = new THREE.Group();
      winGroup.rotation.y = winAngle;

      // Metallic bezel
      const bezelGeo = new THREE.BoxGeometry(0.14, 0.62, 0.56);
      const bezel = new THREE.Mesh(bezelGeo, darkMetalMat);
      bezel.position.set(1.18, 2.48, 0);
      bezel.rotation.z = 0.25;
      winGroup.add(bezel);

      // Glossy dark viewport glass
      const glassGeo = new THREE.BoxGeometry(0.16, 0.48, 0.42);
      const glass = new THREE.Mesh(glassGeo, windowMat);
      glass.position.set(1.2, 2.48, 0);
      glass.rotation.z = 0.25;
      winGroup.add(glass);

      stage3.add(winGroup);
    }

    // 4 RCS thruster pods around lower-mid perimeter
    for (let i = 0; i < 4; i++) {
      const rcsAngle = (i * Math.PI) / 2;
      const pod = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.38, 0.24), darkMetalMat);
      pod.position.set(Math.cos(rcsAngle) * 1.38, 1.15, Math.sin(rcsAngle) * 1.38);
      pod.rotation.y = -rcsAngle;
      stage3.add(pod);
    }

    // Parachute mortar bay rim at top (revealed when nose cap pops off!)
    const bayGeo = new THREE.CylinderGeometry(0.66, 0.68, 0.2, 24);
    const bayMesh = new THREE.Mesh(bayGeo, carbonMat);
    bayMesh.position.y = 4.34;
    stage3.add(bayMesh);

    // Metallic docking nose cap (y = 4.32 .. 5.2) — pops off on chute deploy
    const noseCap = new THREE.Group();
    noseCap.name = 'noseCap';
    const nosePoints = [
      new THREE.Vector2(0.68, 0.0),
      new THREE.Vector2(0.62, 0.32),
      new THREE.Vector2(0.45, 0.65),
      new THREE.Vector2(0.22, 0.85),
      new THREE.Vector2(0.0, 0.9),
    ];
    const noseGeo = new THREE.LatheGeometry(nosePoints, 24);
    const noseMesh = new THREE.Mesh(noseGeo, titaniumMat);
    noseMesh.castShadow = true;
    noseCap.add(noseMesh);

    // Subtle docking ring collar
    const dockRing = new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.04, 8, 20), darkMetalMat);
    dockRing.rotation.x = Math.PI / 2;
    dockRing.position.y = 0.56;
    noseCap.add(dockRing);

    noseCap.position.y = 4.3;
    stage3.add(noseCap);

    // =========================================================================
    // TRIPLE STRIPED PARACHUTES (anchored at capsule crown y = 4.35)
    // =========================================================================
    const chuteCanopyMat = new THREE.MeshStandardMaterial({
      map: chuteTex,
      roughness: 0.72,
      metalness: 0.02,
      side: THREE.DoubleSide,
    });
    const cordMat = new THREE.LineBasicMaterial({
      color: 0xe2e8f0,
      transparent: true,
      opacity: 0.82,
    });

    const chuteCanopies: THREE.Group[] = [];
    const canopyCount = 3;
    const canopyRadius = 3.15;
    const lineLength = 9.5;
    const spreadAngle = 0.34; // radians tilt outward

    for (let i = 0; i < canopyCount; i++) {
      const az = (i * Math.PI * 2) / canopyCount + Math.PI / 6;
      const chuteArm = new THREE.Group();
      chuteArm.rotation.y = az;

      const tiltedCluster = new THREE.Group();
      tiltedCluster.rotation.z = -spreadAngle;

      // Domed hemisphere canopy (phiLength 2PI, thetaLength ~0.46*PI for realistic inflated shape)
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

      // 8 taut suspension cords from swivel point (0, 0, 0) up to canopy hem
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
