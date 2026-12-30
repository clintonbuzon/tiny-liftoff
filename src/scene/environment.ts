import * as THREE from 'three';
import type { FlightPhase } from '../core/stateMachine';

function createEarthTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  // Deep sunlit ocean gradient
  const ocean = ctx.createLinearGradient(0, 0, 0, canvas.height);
  ocean.addColorStop(0, '#c8dff2'); // north polar cap
  ocean.addColorStop(0.11, '#1d56a8');
  ocean.addColorStop(0.5, '#0e4799');
  ocean.addColorStop(0.89, '#194f9e');
  ocean.addColorStop(1, '#dcebf7'); // south polar cap
  ctx.fillStyle = ocean;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Stylized realistic continental landmasses (procedural soft blobs)
  const continents = [
    { x: 210, y: 185, rx: 95, ry: 58, color: '#3b7a4b' },
    { x: 265, y: 265, rx: 52, ry: 72, color: '#45834e' },
    { x: 520, y: 175, rx: 118, ry: 64, color: '#4b824f' },
    { x: 540, y: 275, rx: 64, ry: 70, color: '#b49a67' }, // Sahara/Africa tone
    { x: 760, y: 190, rx: 130, ry: 68, color: '#3f7648' },
    { x: 830, y: 335, rx: 56, ry: 38, color: '#9c8356' },
  ];

  for (const c of continents) {
    ctx.save();
    ctx.translate(c.x, c.y);
    ctx.beginPath();
    for (let i = 0; i <= 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      const wobble = 0.78 + 0.24 * Math.sin(a * 3 + c.x) + 0.12 * Math.cos(a * 5 + c.y);
      const px = Math.cos(a) * c.rx * wobble;
      const py = Math.sin(a) * c.ry * wobble;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fillStyle = c.color;
    ctx.fill();
    ctx.restore();
  }

  // Swirling bright white global cloud bands
  ctx.fillStyle = 'rgba(255, 255, 255, 0.42)';
  for (let i = 0; i < 65; i++) {
    const cx = (i * 173) % canvas.width;
    const cy = 65 + ((i * 97) % (canvas.height - 130));
    const rw = 36 + (i % 5) * 24;
    const rh = 7 + (i % 4) * 5;
    ctx.beginPath();
    ctx.ellipse(cx, cy, rw, rh, ((i % 7) - 3) * 0.08, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

function createOceanNormalPattern(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#0e5da8';
  ctx.fillRect(0, 0, 256, 256);

  for (let i = 0; i < 180; i++) {
    const x = (i * 53) % 256;
    const y = (i * 89) % 256;
    const w = 16 + (i % 5) * 8;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(130, 210, 255, 0.14)' : 'rgba(6, 48, 96, 0.18)';
    ctx.fillRect(x, y, w, 3);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(36, 36);
  return tex;
}

export class SpaceEnvironment {
  public readonly root = new THREE.Group();

  private skyUniforms: {
    uTopColor: { value: THREE.Color };
    uHorizonColor: { value: THREE.Color };
    uBottomColor: { value: THREE.Color };
    uSunDir: { value: THREE.Vector3 };
    uSpaceFactor: { value: number };
  };

  private skyMesh: THREE.Mesh;
  private starPoints: THREE.Points;
  private starMat: THREE.PointsMaterial;

  private islandGroup = new THREE.Group();
  private umbilicalArmPivot = new THREE.Group();
  private lowerUmbilicalPivot = new THREE.Group();
  private oceanMesh: THREE.Mesh;
  private oceanTex: THREE.CanvasTexture;

  private cloudGroup = new THREE.Group();
  private cloudItems: Array<{ mesh: THREE.Group; baseY: number; radius: number; angle: number; driftSpeed: number }> = [];

  private earthGroup = new THREE.Group();
  private earthSphere: THREE.Mesh;
  private earthHaloMat: THREE.ShaderMaterial;

  private readonly dayTop = new THREE.Color(0x1f6fd6);
  private readonly dayHorizon = new THREE.Color(0x9bd0ff);
  private readonly dayBottom = new THREE.Color(0x1a5b9c);

  private readonly stratTop = new THREE.Color(0x061029);
  private readonly stratHorizon = new THREE.Color(0x1e5cb3);
  private readonly stratBottom = new THREE.Color(0x08234a);

  private readonly spaceTop = new THREE.Color(0x02040b);
  private readonly spaceHorizon = new THREE.Color(0x040917);
  private readonly spaceBottom = new THREE.Color(0x030714);

  private landingCoastBlend = 0;

  constructor() {
    // =========================================================================
    // 1. PROCEDURAL ATMOSPHERE SKY DOME (smooth ground -> stratosphere -> space)
    // =========================================================================
    this.skyUniforms = {
      uTopColor: { value: this.dayTop.clone() },
      uHorizonColor: { value: this.dayHorizon.clone() },
      uBottomColor: { value: this.dayBottom.clone() },
      uSunDir: { value: new THREE.Vector3(65, 92, 55).normalize() },
      uSpaceFactor: { value: 0 },
    };

    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: this.skyUniforms,
      vertexShader: /* glsl */ `
        varying vec3 vWorldDir;
        void main() {
          vWorldDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uTopColor;
        uniform vec3 uHorizonColor;
        uniform vec3 uBottomColor;
        uniform vec3 uSunDir;
        uniform float uSpaceFactor;
        varying vec3 vWorldDir;

        void main() {
          vec3 dir = normalize(vWorldDir);
          float h = dir.y;
          vec3 col;
          if (h >= 0.0) {
            float t = pow(clamp(h, 0.0, 1.0), 0.55);
            col = mix(uHorizonColor, uTopColor, t);
          } else {
            float t = pow(clamp(-h, 0.0, 1.0), 0.65);
            col = mix(uHorizonColor, uBottomColor, t);
          }

          // Subtle crisp solar glare disc
          float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);
          float sunHalo = pow(sunDot, 16.0) * (0.28 * (1.0 - uSpaceFactor * 0.55));
          float sunCore = pow(sunDot, 420.0) * 1.1;
          col += vec3(1.0, 0.94, 0.82) * (sunHalo + sunCore);

          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });

    this.skyMesh = new THREE.Mesh(new THREE.SphereGeometry(28_000, 32, 20), skyMat);
    this.root.add(this.skyMesh);

    // =========================================================================
    // 2. TWINKLING STARFIELD (fades smoothly in above 14 km!)
    // =========================================================================
    const starCount = 1400;
    const starPositions = new Float32Array(starCount * 3);
    const starColors = new Float32Array(starCount * 3);
    const colorChoices = [
      new THREE.Color(0xffffff),
      new THREE.Color(0xcce4ff),
      new THREE.Color(0xfff1d6),
      new THREE.Color(0xb8d4ff),
    ];

    for (let i = 0; i < starCount; i++) {
      const u = Math.random();
      const v = Math.random();
      const theta = 2 * Math.PI * u;
      const phi = Math.acos(2 * v - 1);
      const r = 18_500;
      starPositions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      starPositions[i * 3 + 1] = r * Math.cos(phi);
      starPositions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);

      const c = colorChoices[i % colorChoices.length];
      const brightness = 0.65 + Math.random() * 0.35;
      starColors[i * 3] = c.r * brightness;
      starColors[i * 3 + 1] = c.g * brightness;
      starColors[i * 3 + 2] = c.b * brightness;
    }

    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
    starGeo.setAttribute('color', new THREE.BufferAttribute(starColors, 3));

    this.starMat = new THREE.PointsMaterial({
      size: 56,
      sizeAttenuation: true,
      vertexColors: true,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.starPoints = new THREE.Points(starGeo, this.starMat);
    this.root.add(this.starPoints);

    // =========================================================================
    // 3. SHIMMERING BLUE OCEAN
    // =========================================================================
    this.oceanTex = createOceanNormalPattern();
    const oceanGeo = new THREE.CircleGeometry(9_000, 64);
    oceanGeo.rotateX(-Math.PI / 2);
    const oceanMat = new THREE.MeshStandardMaterial({
      map: this.oceanTex,
      color: 0x1574c4,
      roughness: 0.24,
      metalness: 0.16,
    });
    this.oceanMesh = new THREE.Mesh(oceanGeo, oceanMat);
    this.oceanMesh.position.y = -3.2;
    this.oceanMesh.receiveShadow = true;
    this.root.add(this.oceanMesh);

    // =========================================================================
    // 4. COASTAL ISLAND LAUNCHPAD + RED-AND-WHITE LATTICE TOWER
    // =========================================================================
    this.buildCoastalLaunchpad();
    this.root.add(this.islandGroup);

    // =========================================================================
    // 5. VOLUMETRIC-STYLE FLUFFY 3D CLOUD LAYERS
    // =========================================================================
    this.buildClouds();
    this.root.add(this.cloudGroup);

    // =========================================================================
    // 6. CURVED SUNLIT EARTH SPHERE + BLUE ATMOSPHERIC LIMB GLOW (Space view!)
    // =========================================================================
    const earthRadius = 4_200;
    const earthGeo = new THREE.SphereGeometry(earthRadius, 56, 36);
    const earthMat = new THREE.MeshStandardMaterial({
      map: createEarthTexture(),
      roughness: 0.72,
      metalness: 0.06,
    });
    this.earthSphere = new THREE.Mesh(earthGeo, earthMat);
    this.earthGroup.add(this.earthSphere);

    // Atmospheric Fresnel blue glow rim around Earth
    this.earthHaloMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.BackSide,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uOpacity: { value: 0 },
      },
      vertexShader: /* glsl */ `
        varying vec3 vNormal;
        varying vec3 vViewDir;
        void main() {
          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          vNormal = normalize(normalMatrix * normal);
          vViewDir = normalize(-mvPos.xyz);
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uOpacity;
        varying vec3 vNormal;
        varying vec3 vViewDir;
        void main() {
          float rim = pow(clamp(1.0 + dot(vNormal, vViewDir), 0.0, 1.0), 3.0);
          vec3 glow = vec3(0.28, 0.68, 1.0) * rim * 1.5;
          gl_FragColor = vec4(glow, rim * uOpacity);
        }
      `,
    });
    const haloMesh = new THREE.Mesh(new THREE.SphereGeometry(earthRadius * 1.045, 48, 32), this.earthHaloMat);
    this.earthGroup.add(haloMesh);

    this.earthGroup.position.set(0, -earthRadius - 320, -200);
    this.earthGroup.visible = false;
    this.root.add(this.earthGroup);
  }

  private buildCoastalLaunchpad(): void {
    const sandMat = new THREE.MeshStandardMaterial({ color: 0xdcc79c, roughness: 0.92, metalness: 0.0 });
    const grassMat = new THREE.MeshStandardMaterial({ color: 0x3f7f48, roughness: 0.88, metalness: 0.02 });
    const concreteMat = new THREE.MeshStandardMaterial({ color: 0x9aa3ad, roughness: 0.84, metalness: 0.06 });
    const darkConcreteMat = new THREE.MeshStandardMaterial({ color: 0x454c57, roughness: 0.9, metalness: 0.08 });
    const towerRedMat = new THREE.MeshStandardMaterial({ color: 0xc93524, roughness: 0.45, metalness: 0.55 });
    const towerWhiteMat = new THREE.MeshStandardMaterial({ color: 0xe6ebf2, roughness: 0.45, metalness: 0.45 });
    const steelMat = new THREE.MeshStandardMaterial({ color: 0x525c6b, roughness: 0.42, metalness: 0.72 });
    const yellowHazardMat = new THREE.MeshStandardMaterial({ color: 0xeab308, roughness: 0.5, metalness: 0.25 });

    // Sandy coastal island beach rim
    const beachGeo = new THREE.CylinderGeometry(72, 118, 2.8, 32);
    const beach = new THREE.Mesh(beachGeo, sandMat);
    beach.position.set(6, -3.5, -4);
    beach.receiveShadow = true;
    this.islandGroup.add(beach);

    // Green lush coastal terrain plateau
    const grassGeo = new THREE.CylinderGeometry(62, 74, 1.9, 32);
    const grass = new THREE.Mesh(grassGeo, grassMat);
    grass.position.set(5, -2.1, -3);
    grass.receiveShadow = true;
    this.islandGroup.add(grass);

    // Elevated concrete launch complex apron
    const apronGeo = new THREE.CylinderGeometry(24, 28, 1.3, 24);
    const apron = new THREE.Mesh(apronGeo, concreteMat);
    apron.position.set(0, -1.25, 0);
    apron.receiveShadow = true;
    this.islandGroup.add(apron);

    // Raised launch pedestal + flame trench right under rocket engines (top surface at y = -0.05)
    const padDeckLeft = new THREE.Mesh(new THREE.BoxGeometry(7.2, 1.3, 14), concreteMat);
    padDeckLeft.position.set(-6.2, -0.65, 0);
    padDeckLeft.receiveShadow = true;
    padDeckLeft.castShadow = true;
    this.islandGroup.add(padDeckLeft);

    const padDeckRight = new THREE.Mesh(new THREE.BoxGeometry(7.2, 1.3, 14), concreteMat);
    padDeckRight.position.set(6.2, -0.65, 0);
    padDeckRight.receiveShadow = true;
    padDeckRight.castShadow = true;
    this.islandGroup.add(padDeckRight);

    // Dark flame deflector trench floor
    const trench = new THREE.Mesh(new THREE.BoxGeometry(6.4, 0.3, 18), darkConcreteMat);
    trench.position.set(0, -1.1, 0);
    this.islandGroup.add(trench);

    // Launch ring mount around engine base
    const mountRing = new THREE.Mesh(new THREE.TorusGeometry(2.55, 0.28, 10, 28), steelMat);
    mountRing.rotation.x = Math.PI / 2;
    mountRing.position.y = 0.05;
    mountRing.castShadow = true;
    this.islandGroup.add(mountRing);

    // 4 Hold-down clamps around rocket skirt
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2;
      const clamp = new THREE.Mesh(new THREE.BoxGeometry(0.65, 1.15, 0.7), yellowHazardMat);
      clamp.position.set(Math.cos(a) * 2.55, 0.45, Math.sin(a) * 2.55);
      clamp.rotation.y = -a;
      clamp.castShadow = true;
      this.islandGroup.add(clamp);
    }

    // 4 Lightning-protection masts around perimeter
    const mastPositions = [
      [-19, -15],
      [19, -15],
      [-19, 15],
      [19, 15],
    ];
    for (const [mx, mz] of mastPositions) {
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.36, 36, 8), towerWhiteMat);
      mast.position.set(mx, 17, mz);
      mast.castShadow = true;
      this.islandGroup.add(mast);

      const redTip = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.16, 4.5, 8), towerRedMat);
      redTip.position.set(mx, 36.5, mz);
      this.islandGroup.add(redTip);
    }

    // Water deluge tank + nozzles
    const waterTank = new THREE.Mesh(new THREE.SphereGeometry(3.2, 16, 12), towerWhiteMat);
    waterTank.position.set(17, 7.5, -6);
    waterTank.castShadow = true;
    this.islandGroup.add(waterTank);
    const tankLeg = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.5, 7.5, 12), steelMat);
    tankLeg.position.set(17, 3.2, -6);
    this.islandGroup.add(tankLeg);

    // =========================================================================
    // ICONIC RED-AND-WHITE STEEL LATTICE LAUNCH TOWER (left of rocket at x = -8.6)
    // =========================================================================
    const towerX = -8.6;
    const towerZ = -1.2;
    const towerHeight = 34.5;
    const towerHalf = 1.65;

    // 4 vertical corner columns alternating red/white sections
    const levels = 7;
    const segH = towerHeight / levels;
    const corners = [
      [-towerHalf, -towerHalf],
      [towerHalf, -towerHalf],
      [-towerHalf, towerHalf],
      [towerHalf, towerHalf],
    ];

    for (let lvl = 0; lvl < levels; lvl++) {
      const mat = lvl % 2 === 0 ? towerRedMat : towerWhiteMat;
      const yCenter = lvl * segH + segH / 2;

      for (const [cx, cz] of corners) {
        const col = new THREE.Mesh(new THREE.BoxGeometry(0.32, segH, 0.32), mat);
        col.position.set(towerX + cx, yCenter, towerZ + cz);
        col.castShadow = true;
        this.islandGroup.add(col);
      }

      // Horizontal level deck frame
      const deckY = (lvl + 1) * segH;
      const deck = new THREE.Mesh(
        new THREE.BoxGeometry(towerHalf * 2 + 0.4, 0.24, towerHalf * 2 + 0.4),
        steelMat
      );
      deck.position.set(towerX, deckY, towerZ);
      this.islandGroup.add(deck);

      // Diagonal X-brace on front & back faces for crisp steel lattice silhouette
      const diagLen = Math.hypot(towerHalf * 2, segH);
      const diagAngle = Math.atan2(towerHalf * 2, segH);
      const brace = new THREE.Mesh(new THREE.BoxGeometry(0.14, diagLen, 0.14), mat);
      brace.position.set(towerX, yCenter, towerZ + towerHalf);
      brace.rotation.z = lvl % 2 === 0 ? diagAngle : -diagAngle;
      this.islandGroup.add(brace);

      const braceBack = new THREE.Mesh(new THREE.BoxGeometry(0.14, diagLen, 0.14), mat);
      braceBack.position.set(towerX, yCenter, towerZ - towerHalf);
      braceBack.rotation.z = lvl % 2 === 0 ? -diagAngle : diagAngle;
      this.islandGroup.add(braceBack);
    }

    // Tower top crane mast
    const topMast = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.24, 5.5, 8), towerRedMat);
    topMast.position.set(towerX, towerHeight + 2.7, towerZ);
    this.islandGroup.add(topMast);

    // =========================================================================
    // ANIMATED RETRACTING UMBILICAL ARMS (swing back dramatically at T-2!)
    // =========================================================================
    // Upper Crew Access Arm (level with Stage 3 capsule at y = 26.8)
    this.umbilicalArmPivot.position.set(towerX + towerHalf, 26.8, towerZ);
    const crewWalkway = new THREE.Mesh(new THREE.BoxGeometry(6.2, 0.72, 0.86), towerWhiteMat);
    crewWalkway.position.set(3.1, 0, 0.6);
    crewWalkway.castShadow = true;
    this.umbilicalArmPivot.add(crewWalkway);

    const crewHatchDock = new THREE.Mesh(new THREE.BoxGeometry(0.95, 1.05, 1.05), towerRedMat);
    crewHatchDock.position.set(6.0, 0, 0.95);
    this.umbilicalArmPivot.add(crewHatchDock);
    this.islandGroup.add(this.umbilicalArmPivot);

    // Mid Propellant Umbilical Swing Arm (level with Stage 2 interstage at y = 16.5)
    this.lowerUmbilicalPivot.position.set(towerX + towerHalf, 16.5, towerZ);
    const midArm = new THREE.Mesh(new THREE.BoxGeometry(5.8, 0.44, 0.48), towerRedMat);
    midArm.position.set(2.9, 0, 0.75);
    midArm.castShadow = true;
    this.lowerUmbilicalPivot.add(midArm);
    this.islandGroup.add(this.lowerUmbilicalPivot);

    // Cute distant coastal hills/trees clusters on island perimeter
    const treeMat = new THREE.MeshStandardMaterial({ color: 0x2f6b3a, roughness: 0.9 });
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * Math.PI * 2;
      const dist = 36 + (i % 3) * 8;
      const tree = new THREE.Mesh(new THREE.DodecahedronGeometry(2.2 + (i % 3) * 0.7, 0), treeMat);
      tree.position.set(Math.cos(a) * dist + 5, -0.5, Math.sin(a) * dist - 3);
      tree.scale.set(1.2, 0.75, 1.2);
      this.islandGroup.add(tree);
    }
  }

  private buildClouds(): void {
    const cloudMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.95,
      metalness: 0.0,
      transparent: true,
      opacity: 0.9,
    });
    const puffGeo = new THREE.IcosahedronGeometry(1, 1);

    // 26 sculpted multi-puff clouds distributed from low sky (95m) up to upper troposphere (950m visual band)
    for (let i = 0; i < 26; i++) {
      const cluster = new THREE.Group();
      const puffCount = 4 + (i % 3);
      const baseScale = 12 + (i % 5) * 6;

      for (let p = 0; p < puffCount; p++) {
        const puff = new THREE.Mesh(puffGeo, cloudMat);
        const angle = (p / puffCount) * Math.PI * 2;
        const spread = baseScale * 0.72;
        puff.position.set(
          Math.cos(angle) * spread * (p === 0 ? 0 : 0.85),
          p === 0 ? baseScale * 0.25 : (p % 2) * baseScale * 0.14,
          Math.sin(angle) * spread * (p === 0 ? 0 : 0.7)
        );
        const s = baseScale * (p === 0 ? 1.05 : 0.65 + (p % 3) * 0.15);
        puff.scale.set(s * 1.35, s * 0.62, s * 1.1);
        cluster.add(puff);
      }

      const angle = (i / 26) * Math.PI * 2 + (i % 3) * 0.35;
      const radius = 58 + (i % 6) * 42;
      const baseY = 95 + i * 36;
      cluster.position.set(Math.cos(angle) * radius, baseY, Math.sin(angle) * radius);

      this.cloudGroup.add(cluster);
      this.cloudItems.push({
        mesh: cluster,
        baseY,
        radius,
        angle,
        driftSpeed: 0.008 + (i % 4) * 0.004,
      });
    }
  }

  public update(
    dt: number,
    altitudeMeters: number,
    phase: FlightPhase,
    umbilicalOpenProgress: number,
    timeSec: number
  ): void {
    // 1. Animate umbilical tower arms swinging cleanly away from rocket
    const smoothOpen = umbilicalOpenProgress * umbilicalOpenProgress * (3 - 2 * umbilicalOpenProgress);
    this.umbilicalArmPivot.rotation.y = smoothOpen * 1.32;
    this.lowerUmbilicalPivot.rotation.y = smoothOpen * 1.25;

    // 2. Smooth continuous sky-to-stratosphere-to-space color blend
    const tStrat = THREE.MathUtils.clamp(altitudeMeters / 36_000, 0, 1);
    const tSpace = THREE.MathUtils.clamp((altitudeMeters - 28_000) / 56_000, 0, 1);

    const topCol = this.dayTop.clone().lerp(this.stratTop, tStrat).lerp(this.spaceTop, tSpace);
    const horCol = this.dayHorizon.clone().lerp(this.stratHorizon, tStrat).lerp(this.spaceHorizon, tSpace);
    const botCol = this.dayBottom.clone().lerp(this.stratBottom, tStrat).lerp(this.spaceBottom, tSpace);

    this.skyUniforms.uTopColor.value.copy(topCol);
    this.skyUniforms.uHorizonColor.value.copy(horCol);
    this.skyUniforms.uBottomColor.value.copy(botCol);
    this.skyUniforms.uSpaceFactor.value = tSpace;

    // 3. Stars twinkle smoothly into view in stratosphere & space
    const starVis = THREE.MathUtils.clamp((altitudeMeters - 14_000) / 36_000, 0, 1);
    this.starMat.opacity = starVis * (0.88 + 0.12 * Math.sin(timeSec * 2.1));
    this.starPoints.visible = starVis > 0.01;
    this.starPoints.rotation.y = timeSec * 0.002;

    // 4. Coastal island & ocean placement (floating origin relative to altitudeMeters!)
    const isReturning = phase === 'REENTRY_DESCENT' || phase === 'CHUTE_DESCENT' || phase === 'LANDED';
    const targetCoastBlend = isReturning ? 1 : 0;
    if (phase === 'PAD_IDLE') {
      this.landingCoastBlend = 0;
    } else {
      this.landingCoastBlend += (targetCoastBlend - this.landingCoastBlend) * Math.min(1, dt * 2.5);
    }

    // Offset island out to the sunlit coastal horizon during ocean splashdown!
    const islandShiftX = THREE.MathUtils.lerp(0, 290, this.landingCoastBlend);
    const islandY = -altitudeMeters;
    this.islandGroup.position.set(islandShiftX, islandY, 0);
    this.islandGroup.visible = altitudeMeters < 18_000;

    // Ocean sits at -3.2m when standing on raised concrete pad, and rises smoothly to y = -0.35m for splashdown waterline!
    const waterOffset = THREE.MathUtils.lerp(-3.2, -0.35, this.landingCoastBlend);
    this.oceanMesh.position.y = waterOffset - altitudeMeters;
    this.oceanMesh.visible = altitudeMeters < 32_000;
    // Gentle animated water shimmer scroll
    this.oceanTex.offset.set(timeSec * 0.018, timeSec * 0.011);

    // 5. Layered 3D clouds (strong visual speed sensation during troposphere climb & parachute descent!)
    const cloudVisible = altitudeMeters < 26_000;
    this.cloudGroup.visible = cloudVisible;
    if (cloudVisible) {
      // Compress cloud altitude slightly above 200m so clouds rush past gloriously between 0.5km and 14km!
      const cloudShiftY =
        altitudeMeters < 120
          ? altitudeMeters
          : 120 + (altitudeMeters - 120) * 0.052;
      for (const item of this.cloudItems) {
        item.angle += item.driftSpeed * dt;
        item.mesh.position.set(
          Math.cos(item.angle) * item.radius,
          item.baseY - cloudShiftY,
          Math.sin(item.angle) * item.radius
        );
      }
    }

    // 6. Curved sunlit Earth sphere below in upper stratosphere & Low Earth Orbit!
    const earthShow = THREE.MathUtils.clamp((altitudeMeters - 16_000) / 34_000, 0, 1);
    this.earthGroup.visible = earthShow > 0.01;
    if (this.earthGroup.visible) {
      const earthRadius = 4_200;
      // Smoothly drop horizon away as altitude climbs from 16km -> 120km
      const orbitAltVisual = THREE.MathUtils.lerp(180, 1_150, earthShow);
      this.earthGroup.position.set(0, -earthRadius - orbitAltVisual, -240);
      this.earthSphere.rotation.y += dt * 0.012;
      this.earthSphere.rotation.x = 0.22;
      this.earthHaloMat.uniforms.uOpacity.value = earthShow * 0.95;
    }
  }
}
