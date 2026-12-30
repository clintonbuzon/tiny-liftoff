import * as THREE from 'three';
import type { FlightPhase } from '../core/stateMachine';

function seeded(i: number): number {
  const x = Math.sin(i * 91.3 + 17.7) * 43758.5453;
  return x - Math.floor(x);
}

/**
 * Curved Earth globe texture: deep slate-blue ocean around the launch archipelago pole
 * transitioning naturally into realistic sunlit continents, coastal shelves, and global cloud bands.
 */
function createEarthTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 2048;
  canvas.height = 1024;
  const ctx = canvas.getContext('2d')!;

  // Base deep realistic Atlantic / global ocean matching coastal water tone seamlessly
  const ocean = ctx.createLinearGradient(0, 0, 0, canvas.height);
  ocean.addColorStop(0, '#2a4557'); // launch archipelago ocean pole (matches close ocean seamlessly!)
  ocean.addColorStop(0.16, '#1c3e66');
  ocean.addColorStop(0.5, '#12335e');
  ocean.addColorStop(0.84, '#1b3e68');
  ocean.addColorStop(1, '#c8d6e3'); // distant southern polar ice cap
  ctx.fillStyle = ocean;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Subtle global ocean depth variation
  for (let i = 0; i < 320; i++) {
    const x = seeded(i * 3) * canvas.width;
    const y = 70 + seeded(i * 3 + 1) * (canvas.height - 140);
    const rx = 40 + seeded(i * 3 + 2) * 140;
    const ry = 20 + seeded(i * 7) * 70;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(54, 102, 138, 0.12)' : 'rgba(10, 26, 48, 0.14)';
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, seeded(i * 5) * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }

  // Sweeping natural continents (placed below top 10% so the immediate coastal launch sea stays pure ocean around our 3D archipelago!)
  const continents = [
    { x: 340, y: 270, rx: 220, ry: 120, color: '#476145' },
    { x: 520, y: 460, rx: 145, ry: 165, color: '#556c4b' },
    { x: 960, y: 260, rx: 250, ry: 135, color: '#4a5f47' },
    { x: 1050, y: 500, rx: 165, ry: 155, color: '#9a8460' }, // warm arid desert belt
    { x: 1540, y: 310, rx: 280, ry: 145, color: '#445c44' },
    { x: 1680, y: 630, rx: 135, ry: 95, color: '#8d7858' },
    { x: 185, y: 640, rx: 150, ry: 105, color: '#4d6548' },
  ];

  for (const c of continents) {
    // Shallow coastal turquoise-slate continental shelf halo
    ctx.save();
    ctx.translate(c.x, c.y);
    ctx.beginPath();
    for (let i = 0; i <= 28; i++) {
      const a = (i / 28) * Math.PI * 2;
      const wobble = 0.8 + 0.22 * Math.sin(a * 3 + c.x) + 0.11 * Math.cos(a * 5 + c.y);
      const px = Math.cos(a) * c.rx * 1.12 * wobble;
      const py = Math.sin(a) * c.ry * 1.12 * wobble;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fillStyle = 'rgba(72, 128, 146, 0.26)';
    ctx.fill();

    // Main landmass
    ctx.beginPath();
    for (let i = 0; i <= 28; i++) {
      const a = (i / 28) * Math.PI * 2;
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

  // Soft swirling planetary cloud systems
  ctx.fillStyle = 'rgba(244, 240, 234, 0.34)';
  for (let i = 0; i < 120; i++) {
    const cx = (i * 223) % canvas.width;
    const cy = 120 + ((i * 137) % (canvas.height - 220));
    const rw = 55 + (i % 5) * 42;
    const rh = 11 + (i % 4) * 9;
    ctx.beginPath();
    ctx.ellipse(cx, cy, rw, rh, ((i % 7) - 3) * 0.09, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

function createWeatheredConcreteTexture(): THREE.CanvasTexture {
  const w = 512;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#8b857c';
  ctx.fillRect(0, 0, w, h);

  for (let i = 0; i < 420; i++) {
    const x = seeded(i * 3) * w;
    const y = seeded(i * 3 + 1) * h;
    const r = 6 + seeded(i * 3 + 2) * 34;
    ctx.fillStyle =
      i % 3 === 0
        ? 'rgba(52, 48, 44, 0.07)'
        : i % 3 === 1
          ? 'rgba(176, 166, 150, 0.07)'
          : 'rgba(92, 86, 78, 0.06)';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.strokeStyle = 'rgba(42, 40, 38, 0.36)';
  ctx.lineWidth = 2;
  for (let x = 0; x < w; x += 64) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  }
  for (let y = 0; y < h; y += 64) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }

  const sootGrad = ctx.createRadialGradient(w * 0.5, h * 0.5, 16, w * 0.5, h * 0.5, 165);
  sootGrad.addColorStop(0, 'rgba(24, 22, 20, 0.55)');
  sootGrad.addColorStop(0.45, 'rgba(38, 35, 32, 0.22)');
  sootGrad.addColorStop(1, 'rgba(38, 35, 32, 0)');
  ctx.fillStyle = sootGrad;
  ctx.fillRect(0, 0, w, h);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Fine organic coastal dune grass & scrub texture (eliminates coarse overlapping circles).
 */
function createCoastalScrubTexture(): THREE.CanvasTexture {
  const w = 512;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#4e553b';
  ctx.fillRect(0, 0, w, h);

  for (let i = 0; i < 1600; i++) {
    const x = seeded(i * 4) * w;
    const y = seeded(i * 4 + 1) * h;
    const rx = 3 + seeded(i * 4 + 2) * 14;
    const ry = 2 + seeded(i * 4 + 3) * 9;
    ctx.fillStyle =
      i % 5 === 0
        ? 'rgba(170, 152, 122, 0.24)'
        : i % 3 === 0
          ? 'rgba(54, 62, 40, 0.34)'
          : 'rgba(84, 88, 58, 0.26)';
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, seeded(i * 9) * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 4);
  tex.anisotropy = 4;
  return tex;
}

function createOceanWaveTexture(): THREE.CanvasTexture {
  const w = 512;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#2d4758';
  ctx.fillRect(0, 0, w, h);

  for (let i = 0; i < 950; i++) {
    const x = seeded(i * 5) * w;
    const y = seeded(i * 5 + 1) * h;
    const len = 16 + seeded(i * 5 + 2) * 60;
    const thick = 1.5 + seeded(i * 5 + 3) * 2.8;
    ctx.fillStyle =
      i % 5 === 0
        ? 'rgba(222, 200, 168, 0.14)'
        : i % 2 === 0
          ? 'rgba(78, 112, 130, 0.18)'
          : 'rgba(22, 36, 48, 0.22)';
    ctx.fillRect(x, y, len, thick);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(48, 48);
  tex.anisotropy = 4;
  return tex;
}

function createSoftCloudTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  const puffs = [
    { x: 128, y: 126, r: 78, a: 0.52 },
    { x: 86, y: 138, r: 58, a: 0.42 },
    { x: 172, y: 136, r: 56, a: 0.42 },
    { x: 112, y: 102, r: 54, a: 0.38 },
    { x: 152, y: 108, r: 52, a: 0.36 },
  ];
  for (const p of puffs) {
    const grad = ctx.createRadialGradient(p.x, p.y, p.r * 0.1, p.x, p.y, p.r);
    grad.addColorStop(0, `rgba(255, 246, 232, ${p.a})`);
    grad.addColorStop(0.55, `rgba(232, 224, 214, ${p.a * 0.55})`);
    grad.addColorStop(1, 'rgba(200, 198, 196, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createRadialFeatherAlphaTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(128, 128, 28, 128, 128, 126);
  grad.addColorStop(0, '#ffffff');
  grad.addColorStop(0.62, '#d8d8d8');
  grad.addColorStop(0.86, '#555555');
  grad.addColorStop(1, '#000000');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  return new THREE.CanvasTexture(canvas);
}

/**
 * Unified Golden-Hour Cape Canaveral Spaceport, Coastal Island Archipelago,
 * Always-Visible Curved Earth Globe, and Consistent Sky-to-Space Atmosphere.
 */
export class SpaceEnvironment {
  public readonly root = new THREE.Group();

  private readonly earthRadius = 42_000;

  private skyUniforms: {
    uTopColor: { value: THREE.Color };
    uMidColor: { value: THREE.Color };
    uHorizonColor: { value: THREE.Color };
    uBottomColor: { value: THREE.Color };
    uSunDir: { value: THREE.Vector3 };
    uSpaceFactor: { value: number };
  };

  private skyMesh: THREE.Mesh;
  private starPoints: THREE.Points;
  private starMat: THREE.PointsMaterial;

  // Unified surface group moving continuously with altitude (never pops in/out!)
  private surfaceGroup = new THREE.Group();
  private islandGroup = new THREE.Group();
  private archipelagoGroup = new THREE.Group();
  private umbilicalArmPivot = new THREE.Group();
  private lowerUmbilicalPivot = new THREE.Group();

  private coastalOceanMesh: THREE.Mesh;
  private coastalOceanTex: THREE.CanvasTexture;

  private cloudGroup = new THREE.Group();
  private cloudItems: Array<{ sprite: THREE.Sprite; baseY: number; radius: number; angle: number; driftSpeed: number }> = [];

  // Always-visible curved Earth globe & glowing atmosphere halo
  private earthGroup = new THREE.Group();
  private earthSphere: THREE.Mesh;
  private earthHaloMat: THREE.ShaderMaterial;

  private readonly dayTop = new THREE.Color(0x364d68);
  private readonly dayMid = new THREE.Color(0x7c8e9e);
  private readonly dayHorizon = new THREE.Color(0xdfc09a);
  private readonly dayBottom = new THREE.Color(0x283e4f);

  private readonly stratTop = new THREE.Color(0x070f21);
  private readonly stratMid = new THREE.Color(0x162b4d);
  private readonly stratHorizon = new THREE.Color(0x4c6684);
  private readonly stratBottom = new THREE.Color(0x0c1c36);

  private readonly spaceTop = new THREE.Color(0x02040a);
  private readonly spaceMid = new THREE.Color(0x03060f);
  private readonly spaceHorizon = new THREE.Color(0x050914);
  private readonly spaceBottom = new THREE.Color(0x03060f);

  private landingCoastBlend = 0;

  constructor() {
    // =========================================================================
    // 1. CONSISTENT SKY-TO-SPACE ATMOSPHERE DOME (260 km radius)
    // =========================================================================
    this.skyUniforms = {
      uTopColor: { value: this.dayTop.clone() },
      uMidColor: { value: this.dayMid.clone() },
      uHorizonColor: { value: this.dayHorizon.clone() },
      uBottomColor: { value: this.dayBottom.clone() },
      uSunDir: { value: new THREE.Vector3(110, 42, 48).normalize() },
      uSpaceFactor: { value: 0 },
    };

    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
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
        uniform vec3 uMidColor;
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
            float t1 = smoothstep(0.0, 0.24, h);
            float t2 = pow(clamp((h - 0.10) / 0.90, 0.0, 1.0), 0.68);
            col = mix(uHorizonColor, uMidColor, t1);
            col = mix(col, uTopColor, t2);
          } else {
            float t = pow(clamp(-h, 0.0, 1.0), 0.52);
            col = mix(uHorizonColor * 0.84, uBottomColor, t);
          }

          float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);
          float horizonBand = exp(-abs(h) * 6.0) * (1.0 - uSpaceFactor);
          float mieHaze = pow(sunDot, 4.0) * 0.26 * (1.0 - uSpaceFactor * 0.8) + pow(sunDot, 2.0) * horizonBand * 0.22;
          float sunHalo = pow(sunDot, 28.0) * 0.34 * (1.0 - uSpaceFactor * 0.5);
          float sunCore = pow(sunDot, 520.0) * 1.15;
          col += vec3(1.0, 0.84, 0.62) * (mieHaze + sunHalo + sunCore);

          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });

    this.skyMesh = new THREE.Mesh(new THREE.SphereGeometry(260_000, 36, 24), skyMat);
    this.root.add(this.skyMesh);

    // =========================================================================
    // 2. TWINKLING STARFIELD (consistent sky backdrop above 14 km)
    // =========================================================================
    const starCount = 1800;
    const starPositions = new Float32Array(starCount * 3);
    const starColors = new Float32Array(starCount * 3);
    const colorChoices = [
      new THREE.Color(0xffffff),
      new THREE.Color(0xd2e4f8),
      new THREE.Color(0xf7ead6),
      new THREE.Color(0xc2d8f2),
    ];

    for (let i = 0; i < starCount; i++) {
      const u = seeded(i * 11 + 1);
      const v = seeded(i * 11 + 2);
      const theta = 2 * Math.PI * u;
      const phi = Math.acos(2 * v - 1);
      const r = 210_000;
      starPositions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      starPositions[i * 3 + 1] = r * Math.cos(phi);
      starPositions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);

      const c = colorChoices[i % colorChoices.length];
      const brightness = 0.6 + seeded(i * 11 + 3) * 0.4;
      starColors[i * 3] = c.r * brightness;
      starColors[i * 3 + 1] = c.g * brightness;
      starColors[i * 3 + 2] = c.b * brightness;
    }

    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
    starGeo.setAttribute('color', new THREE.BufferAttribute(starColors, 3));

    this.starMat = new THREE.PointsMaterial({
      size: 620,
      sizeAttenuation: true,
      vertexColors: true,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      fog: false,
      blending: THREE.AdditiveBlending,
    });
    this.starPoints = new THREE.Points(starGeo, this.starMat);
    this.root.add(this.starPoints);

    // =========================================================================
    // 3. ALWAYS-VISIBLE CURVED EARTH GLOBE + ATMOSPHERIC LIMB GLOW
    // =========================================================================
    const earthGeo = new THREE.SphereGeometry(this.earthRadius, 88, 56);
    const earthMat = new THREE.MeshStandardMaterial({
      map: createEarthTexture(),
      roughness: 0.58,
      metalness: 0.16,
      fog: false,
    });
    this.earthSphere = new THREE.Mesh(earthGeo, earthMat);
    this.earthGroup.add(this.earthSphere);

    // Atmospheric Fresnel glow shell (always present, smoothly intensifying as you rise to orbit!)
    this.earthHaloMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      fog: false,
      side: THREE.BackSide,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uOpacity: { value: 0.35 },
        uColor: { value: new THREE.Color(0x6da4dc) },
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
        uniform vec3 uColor;
        varying vec3 vNormal;
        varying vec3 vViewDir;
        void main() {
          float rim = pow(clamp(1.0 + dot(vNormal, vViewDir), 0.0, 1.0), 3.0);
          gl_FragColor = vec4(uColor * rim * 1.55, rim * uOpacity);
        }
      `,
    });
    const haloMesh = new THREE.Mesh(
      new THREE.SphereGeometry(this.earthRadius * 1.032, 64, 42),
      this.earthHaloMat
    );
    this.earthGroup.add(haloMesh);

    this.earthGroup.position.set(0, -this.earthRadius - 3.2, 0);
    this.earthGroup.visible = true; // ALWAYS visible from 0m to 130km!
    this.root.add(this.earthGroup);

    // =========================================================================
    // 4. CURVED NEAR-COAST ANIMATED OCEAN SURFACE (blends seamlessly into Earth globe!)
    // =========================================================================
    this.coastalOceanTex = createOceanWaveTexture();
    const oceanGeo = new THREE.PlaneGeometry(14_000, 14_000, 48, 48);
    oceanGeo.rotateX(-Math.PI / 2);
    // Curve the ocean mesh to hug the exact 42km-radius Earth globe seamlessly!
    const oPos = oceanGeo.attributes.position;
    for (let i = 0; i < oPos.count; i++) {
      const vx = oPos.getX(i);
      const vz = oPos.getZ(i);
      const rSq = vx * vx + vz * vz;
      const drop = rSq / (2 * this.earthRadius);
      oPos.setY(i, -drop);
    }
    oceanGeo.computeVertexNormals();

    const coastalOceanMat = new THREE.MeshStandardMaterial({
      map: this.coastalOceanTex,
      alphaMap: createRadialFeatherAlphaTexture(),
      color: 0x6f8794,
      roughness: 0.26,
      metalness: 0.34,
      transparent: true,
      opacity: 0.96,
      depthWrite: true,
    });
    this.coastalOceanMesh = new THREE.Mesh(oceanGeo, coastalOceanMat);
    this.coastalOceanMesh.position.y = -3.0;
    this.coastalOceanMesh.receiveShadow = true;
    this.surfaceGroup.add(this.coastalOceanMesh);

    // =========================================================================
    // 5. CAPE CANAVERAL LAUNCHPAD ISLAND + SURROUNDING ISLAND ARCHIPELAGO
    // =========================================================================
    const scrubTex = createCoastalScrubTexture();
    this.buildLaunchpadIsland(scrubTex);
    this.buildArchipelagoIslands(scrubTex);
    this.surfaceGroup.add(this.islandGroup);
    this.surfaceGroup.add(this.archipelagoGroup);
    this.root.add(this.surfaceGroup);

    // =========================================================================
    // 6. REALISTIC TROPOSPHERE CLOUD DECKS (1.1 km -> 11 km true 1:1 altitudes!)
    // =========================================================================
    this.buildClouds();
    this.root.add(this.cloudGroup);
  }

  private sphereSurfaceDrop(x: number, z: number): number {
    return (x * x + z * z) / (2 * this.earthRadius);
  }

  private buildLaunchpadIsland(scrubTex: THREE.CanvasTexture): void {
    const concreteTex = createWeatheredConcreteTexture();

    const sandMat = new THREE.MeshStandardMaterial({ color: 0xbba889, roughness: 0.94, metalness: 0.0 });
    const scrubMat = new THREE.MeshStandardMaterial({ map: scrubTex, roughness: 0.94, metalness: 0.0 });
    const concreteMat = new THREE.MeshStandardMaterial({ map: concreteTex, roughness: 0.88, metalness: 0.05 });
    const darkConcreteMat = new THREE.MeshStandardMaterial({ color: 0x343330, roughness: 0.92, metalness: 0.08 });
    const shoalMat = new THREE.MeshStandardMaterial({
      color: 0x4b747a,
      roughness: 0.4,
      metalness: 0.15,
      transparent: true,
      opacity: 0.55,
    });

    const gunmetalSteelMat = new THREE.MeshStandardMaterial({
      color: 0x3f444c,
      roughness: 0.44,
      metalness: 0.76,
    });
    const weatheredSteelMat = new THREE.MeshStandardMaterial({
      color: 0x5c626a,
      roughness: 0.48,
      metalness: 0.68,
    });
    const pipeSteelMat = new THREE.MeshStandardMaterial({
      color: 0x8d9298,
      roughness: 0.36,
      metalness: 0.82,
    });
    const industrialOchreMat = new THREE.MeshStandardMaterial({
      color: 0xa6822b,
      roughness: 0.56,
      metalness: 0.28,
    });

    // Shallow coastal water shelf around launch island
    const shoal = new THREE.Mesh(new THREE.CylinderGeometry(118, 165, 0.5, 36), shoalMat);
    shoal.position.set(6, -3.25, -4);
    this.islandGroup.add(shoal);

    // Coastal dune beach rim
    const beach = new THREE.Mesh(new THREE.CylinderGeometry(82, 134, 2.8, 36), sandMat);
    beach.position.set(6, -3.5, -4);
    beach.receiveShadow = true;
    this.islandGroup.add(beach);

    // Muted olive coastal dune scrubland
    const terrain = new THREE.Mesh(new THREE.CylinderGeometry(68, 84, 1.9, 36), scrubMat);
    terrain.position.set(5, -2.1, -3);
    terrain.receiveShadow = true;
    this.islandGroup.add(terrain);

    // Wide weathered concrete launch apron
    const apron = new THREE.Mesh(new THREE.CylinderGeometry(28, 32, 1.3, 32), concreteMat);
    apron.position.set(0, -1.25, 0);
    apron.receiveShadow = true;
    this.islandGroup.add(apron);

    // Raised scorched concrete launch pedestal + recessed flame trench
    const padDeckLeft = new THREE.Mesh(new THREE.BoxGeometry(7.8, 1.3, 15), concreteMat);
    padDeckLeft.position.set(-6.5, -0.65, 0);
    padDeckLeft.receiveShadow = true;
    padDeckLeft.castShadow = true;
    this.islandGroup.add(padDeckLeft);

    const padDeckRight = new THREE.Mesh(new THREE.BoxGeometry(7.8, 1.3, 15), concreteMat);
    padDeckRight.position.set(6.5, -0.65, 0);
    padDeckRight.receiveShadow = true;
    padDeckRight.castShadow = true;
    this.islandGroup.add(padDeckRight);

    const trench = new THREE.Mesh(new THREE.BoxGeometry(6.8, 0.3, 20), darkConcreteMat);
    trench.position.set(0, -1.12, 0);
    trench.receiveShadow = true;
    this.islandGroup.add(trench);

    const mountRing = new THREE.Mesh(new THREE.TorusGeometry(2.55, 0.3, 12, 32), weatheredSteelMat);
    mountRing.rotation.x = Math.PI / 2;
    mountRing.position.y = 0.06;
    mountRing.castShadow = true;
    this.islandGroup.add(mountRing);

    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2;
      const clamp = new THREE.Mesh(new THREE.BoxGeometry(0.68, 1.18, 0.72), industrialOchreMat);
      clamp.position.set(Math.cos(a) * 2.55, 0.45, Math.sin(a) * 2.55);
      clamp.rotation.y = -a;
      clamp.castShadow = true;
      this.islandGroup.add(clamp);
    }

    // Coastal access road/causeway heading east toward Tracking Island
    const causeway = new THREE.Mesh(new THREE.BoxGeometry(195, 0.8, 6.5), concreteMat);
    causeway.position.set(112, -2.55, -24);
    causeway.rotation.y = 0.18;
    causeway.receiveShadow = true;
    this.islandGroup.add(causeway);

    // Propellant ground conduits & equipment boxes
    const groundPipe1 = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 14, 10), pipeSteelMat);
    groundPipe1.rotation.z = Math.PI / 2;
    groundPipe1.position.set(-14.5, -0.35, 3.2);
    this.islandGroup.add(groundPipe1);

    const groundPipe2 = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 12, 10), pipeSteelMat);
    groundPipe2.rotation.x = Math.PI / 2;
    groundPipe2.position.set(3.2, -0.42, 10.5);
    this.islandGroup.add(groundPipe2);

    const equipBox1 = new THREE.Mesh(new THREE.BoxGeometry(2.8, 1.9, 2.2), weatheredSteelMat);
    equipBox1.position.set(-12.2, 0.35, 1.5);
    equipBox1.castShadow = true;
    equipBox1.receiveShadow = true;
    this.islandGroup.add(equipBox1);

    const equipBox2 = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.6, 2.0), concreteMat);
    equipBox2.position.set(17.5, 0.2, 4.5);
    equipBox2.castShadow = true;
    equipBox2.receiveShadow = true;
    this.islandGroup.add(equipBox2);

    // 4 Lightning-protection masts
    for (const [mx, mz] of [
      [-22, -16],
      [22, -16],
      [-22, 16],
      [22, 16],
    ]) {
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.28, 36, 8), weatheredSteelMat);
      mast.position.set(mx, 17, mz);
      mast.castShadow = true;
      this.islandGroup.add(mast);
    }

    // Industrial gunmetal steel launch tower
    const towerX = -8.6;
    const towerZ = -1.2;
    const towerHeight = 34.5;
    const towerHalf = 1.75;
    const levels = 7;
    const segH = towerHeight / levels;
    const corners = [
      [-towerHalf, -towerHalf],
      [towerHalf, -towerHalf],
      [-towerHalf, towerHalf],
      [towerHalf, towerHalf],
    ];

    const towerBase = new THREE.Mesh(new THREE.BoxGeometry(5.2, 1.2, 5.2), darkConcreteMat);
    towerBase.position.set(towerX, -0.5, towerZ);
    towerBase.receiveShadow = true;
    this.islandGroup.add(towerBase);

    for (let lvl = 0; lvl < levels; lvl++) {
      const yCenter = lvl * segH + segH / 2;

      for (const [cx, cz] of corners) {
        const col = new THREE.Mesh(new THREE.BoxGeometry(0.3, segH, 0.3), gunmetalSteelMat);
        col.position.set(towerX + cx, yCenter, towerZ + cz);
        col.castShadow = true;
        this.islandGroup.add(col);
      }

      const deckY = (lvl + 1) * segH;
      const deck = new THREE.Mesh(
        new THREE.BoxGeometry(towerHalf * 2 + 0.45, 0.2, towerHalf * 2 + 0.45),
        gunmetalSteelMat
      );
      deck.position.set(towerX, deckY, towerZ);
      deck.castShadow = true;
      this.islandGroup.add(deck);

      const railFront = new THREE.Mesh(
        new THREE.BoxGeometry(towerHalf * 2 + 0.3, 0.06, 0.06),
        weatheredSteelMat
      );
      railFront.position.set(towerX, deckY + 0.72, towerZ + towerHalf + 0.14);
      this.islandGroup.add(railFront);

      const diagLen = Math.hypot(towerHalf * 2, segH);
      const diagAngle = Math.atan2(towerHalf * 2, segH);
      for (const sign of [-1, 1]) {
        const braceF = new THREE.Mesh(new THREE.BoxGeometry(0.11, diagLen, 0.11), weatheredSteelMat);
        braceF.position.set(towerX, yCenter, towerZ + towerHalf);
        braceF.rotation.z = sign * diagAngle;
        braceF.castShadow = true;
        this.islandGroup.add(braceF);

        const braceB = new THREE.Mesh(new THREE.BoxGeometry(0.11, diagLen, 0.11), weatheredSteelMat);
        braceB.position.set(towerX, yCenter, towerZ - towerHalf);
        braceB.rotation.z = sign * diagAngle;
        this.islandGroup.add(braceB);
      }

      const braceSide = new THREE.Mesh(new THREE.BoxGeometry(0.11, diagLen, 0.11), gunmetalSteelMat);
      braceSide.position.set(towerX + towerHalf, yCenter, towerZ);
      braceSide.rotation.x = lvl % 2 === 0 ? diagAngle : -diagAngle;
      this.islandGroup.add(braceSide);
    }

    const towerPipe1 = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 29, 10), pipeSteelMat);
    towerPipe1.position.set(towerX + towerHalf + 0.32, 14.5, towerZ + 0.55);
    towerPipe1.castShadow = true;
    this.islandGroup.add(towerPipe1);

    const towerPipe2 = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 25, 8), weatheredSteelMat);
    towerPipe2.position.set(towerX + towerHalf + 0.32, 12.5, towerZ - 0.45);
    this.islandGroup.add(towerPipe2);

    const topMast = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.18, 6.8, 8), weatheredSteelMat);
    topMast.position.set(towerX, towerHeight + 3.4, towerZ);
    this.islandGroup.add(topMast);

    // Retracting umbilical arms
    this.umbilicalArmPivot.position.set(towerX + towerHalf, 26.8, towerZ);
    const crewWalkway = new THREE.Mesh(new THREE.BoxGeometry(6.2, 0.78, 0.86), weatheredSteelMat);
    crewWalkway.position.set(3.1, 0, 0.6);
    crewWalkway.castShadow = true;
    this.umbilicalArmPivot.add(crewWalkway);
    const crewDockCollar = new THREE.Mesh(new THREE.BoxGeometry(0.95, 1.05, 1.05), gunmetalSteelMat);
    crewDockCollar.position.set(6.0, 0, 0.95);
    this.umbilicalArmPivot.add(crewDockCollar);
    this.islandGroup.add(this.umbilicalArmPivot);

    this.lowerUmbilicalPivot.position.set(towerX + towerHalf, 16.5, towerZ);
    const midTopBeam = new THREE.Mesh(new THREE.BoxGeometry(5.8, 0.16, 0.42), gunmetalSteelMat);
    midTopBeam.position.set(2.9, 0.2, 0.75);
    this.lowerUmbilicalPivot.add(midTopBeam);
    const midBotBeam = new THREE.Mesh(new THREE.BoxGeometry(5.8, 0.16, 0.42), gunmetalSteelMat);
    midBotBeam.position.set(2.9, -0.2, 0.75);
    this.lowerUmbilicalPivot.add(midBotBeam);
    this.islandGroup.add(this.lowerUmbilicalPivot);

    // Subtle muted coastal dune bushes
    const bushMat = new THREE.MeshStandardMaterial({ color: 0x3b442d, roughness: 0.96, metalness: 0.0 });
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2 + seeded(i) * 0.2;
      const dist = 38 + seeded(i * 3 + 1) * 24;
      const bush = new THREE.Mesh(new THREE.SphereGeometry(1.3 + seeded(i * 5) * 1.1, 8, 6), bushMat);
      bush.position.set(Math.cos(a) * dist + 5, -1.1, Math.sin(a) * dist - 3);
      bush.scale.set(1.8, 0.44, 1.5);
      bush.receiveShadow = true;
      this.islandGroup.add(bush);
    }
  }

  /**
   * Builds 10 realistic coastal islands, barrier spits, sandy shoals, hills,
   * and a tracking-station island hugging the exact curvature of the 42km Earth globe!
   */
  private buildArchipelagoIslands(scrubTex: THREE.CanvasTexture): void {
    const sandMat = new THREE.MeshStandardMaterial({ color: 0xbba889, roughness: 0.94, metalness: 0.0 });
    const scrubMat = new THREE.MeshStandardMaterial({ map: scrubTex, roughness: 0.94, metalness: 0.0 });
    const ridgeMat = new THREE.MeshStandardMaterial({ color: 0x454e38, roughness: 0.95, metalness: 0.0 });
    const rockMat = new THREE.MeshStandardMaterial({ color: 0x5c5a54, roughness: 0.92, metalness: 0.04 });
    const shoalMat = new THREE.MeshStandardMaterial({
      color: 0x4b747a,
      roughness: 0.42,
      metalness: 0.14,
      transparent: true,
      opacity: 0.48,
    });
    const domeMat = new THREE.MeshStandardMaterial({ color: 0xd8d5ce, roughness: 0.45, metalness: 0.15 });
    const hangarMat = new THREE.MeshStandardMaterial({ color: 0x6c7178, roughness: 0.6, metalness: 0.35 });

    interface IslandDef {
      x: number;
      z: number;
      rx: number;
      rz: number;
      rot: number;
      hillH: number;
      lobes: number;
      hasTrackingStation?: boolean;
    }

    const islands: IslandDef[] = [
      // Nearby Tracking Station Island (connected by causeway to the east!)
      { x: 280, z: -55, rx: 115, rz: 72, rot: 0.35, hillH: 14, lobes: 3, hasTrackingStation: true },
      // Northwest Crescent Barrier Island (visible straight behind rocket on default angle!)
      { x: -245, z: -310, rx: 165, rz: 54, rot: -0.42, hillH: 11, lobes: 3 },
      // Northeast Sandy Atoll / Reef Island
      { x: 160, z: -480, rx: 140, rz: 68, rot: 0.62, hillH: 16, lobes: 3 },
      // Southwest Coastal Bluff Island
      { x: -410, z: 220, rx: 190, rz: 115, rot: 0.25, hillH: 28, lobes: 4 },
      // Southeast Barrier Spit
      { x: 430, z: 340, rx: 210, rz: 78, rot: -0.58, hillH: 18, lobes: 3 },
      // Distant West Mountainous Archipelago Island
      { x: -920, z: -260, rx: 340, rz: 190, rot: 0.18, hillH: 64, lobes: 5 },
      // Distant North Coastal Chain Island
      { x: -120, z: -1150, rx: 460, rz: 160, rot: -0.14, hillH: 52, lobes: 5 },
      // Distant East Outer Island
      { x: 1180, z: -420, rx: 380, rz: 210, rot: 0.48, hillH: 72, lobes: 5 },
      // Far South Horizon Island
      { x: 180, z: 1380, rx: 520, rz: 210, rot: 0.12, hillH: 68, lobes: 5 },
      // Far Northwest Volcanic Ridge Island (breathtaking when unzoomed or climbing past 2 km!)
      { x: -1750, z: -1450, rx: 640, rz: 320, rot: -0.36, hillH: 125, lobes: 5 },
    ];

    islands.forEach((def, idx) => {
      const grp = new THREE.Group();
      const surfY = -3.1 - this.sphereSurfaceDrop(def.x, def.z);
      grp.position.set(def.x, surfY, def.z);
      grp.rotation.y = def.rot;

      // Shallow turquoise-slate shoal shelf
      const shoalGeo = new THREE.CylinderGeometry(1.05, 1.32, 0.5, 22);
      const shoal = new THREE.Mesh(shoalGeo, shoalMat);
      shoal.scale.set(def.rx, 1, def.rz);
      shoal.position.y = -0.2;
      grp.add(shoal);

      // Sandy beach perimeter
      const beachGeo = new THREE.CylinderGeometry(0.84, 1.06, 2.2, 22);
      const beach = new THREE.Mesh(beachGeo, sandMat);
      beach.scale.set(def.rx, 1, def.rz);
      beach.position.y = 0.25;
      beach.receiveShadow = true;
      grp.add(beach);

      // Main coastal vegetated plateau
      const landGeo = new THREE.CylinderGeometry(0.68, 0.86, 2.8, 22);
      const land = new THREE.Mesh(landGeo, scrubMat);
      land.scale.set(def.rx, 1, def.rz);
      land.position.y = 1.4;
      land.receiveShadow = true;
      grp.add(land);

      // Organic multi-lobe coastal hills & ridges
      for (let l = 0; l < def.lobes; l++) {
        const s = idx * 31 + l * 7;
        const ox = (seeded(s) - 0.5) * def.rx * 0.82;
        const oz = (seeded(s + 1) - 0.5) * def.rz * 0.72;
        const hr = Math.min(def.rx, def.rz) * (0.28 + seeded(s + 2) * 0.28);
        const hh = def.hillH * (0.55 + seeded(s + 3) * 0.55);

        const hillGeo = new THREE.ConeGeometry(hr, hh, 12);
        const hill = new THREE.Mesh(hillGeo, l % 2 === 0 ? ridgeMat : rockMat);
        hill.scale.set(1.25, 1.0, 0.95);
        hill.position.set(ox, 1.8 + hh * 0.42, oz);
        hill.receiveShadow = true;
        grp.add(hill);
      }

      // Spaceport telemetry tracking dome & VAB-style hangar on Tracking Island
      if (def.hasTrackingStation) {
        const hangar = new THREE.Mesh(new THREE.BoxGeometry(24, 16, 18), hangarMat);
        hangar.position.set(-18, 9.5, 6);
        hangar.castShadow = true;
        hangar.receiveShadow = true;
        grp.add(hangar);

        const domeBase = new THREE.Mesh(new THREE.CylinderGeometry(6.5, 7.5, 5, 16), rockMat);
        domeBase.position.set(18, 4.5, -8);
        grp.add(domeBase);

        const radarDome = new THREE.Mesh(new THREE.SphereGeometry(7.2, 18, 12), domeMat);
        radarDome.position.set(18, 10.5, -8);
        grp.add(radarDome);
      }

      this.archipelagoGroup.add(grp);
    });
  }

  private buildClouds(): void {
    const cloudTex = createSoftCloudTexture();
    const cloudMat = new THREE.SpriteMaterial({
      map: cloudTex,
      color: 0xf4e8d8,
      transparent: true,
      opacity: 0.68,
      depthWrite: false,
    });

    // Real-scale troposphere cloud layers from 1,200 m up to 11,500 m!
    for (let i = 0; i < 42; i++) {
      const sprite = new THREE.Sprite(cloudMat);
      const angle = (i / 42) * Math.PI * 2 + seeded(i * 7) * 0.45;
      const radius = 260 + (i % 7) * 480;
      const baseY = 1_200 + i * 245;
      const scaleW = 240 + (i % 5) * 140;
      const scaleH = scaleW * 0.36;
      sprite.scale.set(scaleW, scaleH, 1);
      sprite.position.set(Math.cos(angle) * radius, baseY, Math.sin(angle) * radius);

      this.cloudGroup.add(sprite);
      this.cloudItems.push({
        sprite,
        baseY,
        radius,
        angle,
        driftSpeed: 0.002 + (i % 4) * 0.001,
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
    // 1. Retracting umbilical arms
    const smoothOpen = umbilicalOpenProgress * umbilicalOpenProgress * (3 - 2 * umbilicalOpenProgress);
    this.umbilicalArmPivot.rotation.y = smoothOpen * 1.32;
    this.lowerUmbilicalPivot.rotation.y = smoothOpen * 1.25;

    // 2. Smooth consistent Golden-Hour -> Stratosphere -> Black Space sky dome
    const tStrat = THREE.MathUtils.clamp(altitudeMeters / 36_000, 0, 1);
    const tSpace = THREE.MathUtils.clamp((altitudeMeters - 28_000) / 54_000, 0, 1);

    this.skyUniforms.uTopColor.value
      .copy(this.dayTop)
      .lerp(this.stratTop, tStrat)
      .lerp(this.spaceTop, tSpace);
    this.skyUniforms.uMidColor.value
      .copy(this.dayMid)
      .lerp(this.stratMid, tStrat)
      .lerp(this.spaceMid, tSpace);
    this.skyUniforms.uHorizonColor.value
      .copy(this.dayHorizon)
      .lerp(this.stratHorizon, tStrat)
      .lerp(this.spaceHorizon, tSpace);
    this.skyUniforms.uBottomColor.value
      .copy(this.dayBottom)
      .lerp(this.stratBottom, tStrat)
      .lerp(this.spaceBottom, tSpace);
    this.skyUniforms.uSpaceFactor.value = tSpace;

    // 3. Twinkling stars fade smoothly in above 14 km
    const starVis = THREE.MathUtils.clamp((altitudeMeters - 14_000) / 34_000, 0, 1);
    this.starMat.opacity = starVis * (0.9 + 0.1 * Math.sin(timeSec * 2.1));
    this.starPoints.visible = starVis > 0.01;
    this.starPoints.rotation.y = timeSec * 0.0018;

    // 4. Unified continuous Earth globe & coastal surface positioning!
    // Exact 1:1 drop from 0..5,000m so takeoff, island flyover, and parachute splashdown are true physical scale,
    // then gently compressed above 5,000m so the 42km-radius curved Earth stays majestically visible all the way to 130km orbit!
    const globeDropY =
      altitudeMeters <= 5_000
        ? altitudeMeters
        : 5_000 + (altitudeMeters - 5_000) * 0.24;

    const isReturning = phase === 'REENTRY_DESCENT' || phase === 'CHUTE_DESCENT' || phase === 'LANDED';
    const targetCoastBlend = isReturning ? 1 : 0;
    if (phase === 'PAD_IDLE') {
      this.landingCoastBlend = 0;
    } else {
      this.landingCoastBlend += (targetCoastBlend - this.landingCoastBlend) * Math.min(1, dt * 2.2);
    }

    // During ocean splashdown, shift the coastal archipelago slightly aside so capsule lands in open sea near the islands
    const islandShiftX = THREE.MathUtils.lerp(0, 290, this.landingCoastBlend);
    const waterOffset = THREE.MathUtils.lerp(-3.2, -0.35, this.landingCoastBlend);

    // Earth globe is ALWAYS visible — zero pop-in, zero disappearances!
    this.earthGroup.visible = true;
    this.earthGroup.position.set(0, waterOffset - this.earthRadius - globeDropY, 0);
    // Subtle planetary rotation noticeable when high in space
    if (altitudeMeters > 35_000) {
      this.earthSphere.rotation.y += dt * 0.0055;
    } else if (phase === 'PAD_IDLE') {
      this.earthSphere.rotation.y = 0;
    }

    // Atmospheric limb glow transitions smoothly from warm coastal haze -> luminous cyan-blue space rim
    const haloBlend = THREE.MathUtils.clamp((altitudeMeters - 6_000) / 38_000, 0, 1);
    this.earthHaloMat.uniforms.uOpacity.value = THREE.MathUtils.lerp(0.28, 0.96, haloBlend);
    this.earthHaloMat.uniforms.uColor.value
      .setHex(0xdcb890)
      .lerp(new THREE.Color(0x4a9cf5), haloBlend);

    // Launchpad island + archipelago islands + curved coastal wave overlay sit directly on the Earth surface
    this.surfaceGroup.position.set(0, -globeDropY, 0);
    this.surfaceGroup.visible = altitudeMeters < 85_000;
    this.islandGroup.position.set(islandShiftX, 0, 0);
    this.archipelagoGroup.position.set(islandShiftX, 0, 0);

    this.coastalOceanMesh.position.y = waterOffset + 0.18;
    this.coastalOceanTex.offset.set(timeSec * 0.012, timeSec * 0.008);

    // 5. True 1:1 altitude troposphere cloud layers
    const cloudVisible = altitudeMeters < 32_000;
    this.cloudGroup.visible = cloudVisible;
    if (cloudVisible) {
      for (const item of this.cloudItems) {
        item.angle += item.driftSpeed * dt;
        item.sprite.position.set(
          Math.cos(item.angle) * item.radius,
          item.baseY - globeDropY,
          Math.sin(item.angle) * item.radius
        );
      }
    }
  }
}
