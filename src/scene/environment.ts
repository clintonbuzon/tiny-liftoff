import * as THREE from 'three';
import type { FlightPhase } from '../core/stateMachine';

function seeded(i: number): number {
  const x = Math.sin(i * 91.3 + 17.7) * 43758.5453;
  return x - Math.floor(x);
}

function createEarthTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  // Realistic deep orbital ocean
  const ocean = ctx.createLinearGradient(0, 0, 0, canvas.height);
  ocean.addColorStop(0, '#c8d6e3');
  ocean.addColorStop(0.11, '#1a3f70');
  ocean.addColorStop(0.5, '#0e3263');
  ocean.addColorStop(0.89, '#173b69');
  ocean.addColorStop(1, '#d2dfe9');
  ctx.fillStyle = ocean;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Muted natural continents
  const continents = [
    { x: 210, y: 185, rx: 95, ry: 58, color: '#3b5c42' },
    { x: 265, y: 265, rx: 52, ry: 72, color: '#476444' },
    { x: 520, y: 175, rx: 118, ry: 64, color: '#465e46' },
    { x: 540, y: 275, rx: 64, ry: 70, color: '#9c8662' },
    { x: 760, y: 190, rx: 130, ry: 68, color: '#3c5840' },
    { x: 830, y: 335, rx: 56, ry: 38, color: '#8a7655' },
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

  // Soft swirling global cloud systems
  ctx.fillStyle = 'rgba(242, 240, 236, 0.36)';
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

/**
 * Weathered, joint-lined, blast-scorched Cape Canaveral concrete apron texture.
 */
function createWeatheredConcreteTexture(): THREE.CanvasTexture {
  const w = 512;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#8b857c';
  ctx.fillRect(0, 0, w, h);

  // Subtle weathered tonal blotches & sand dust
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

  // Expansion joint concrete slab grid
  ctx.strokeStyle = 'rgba(42, 40, 38, 0.38)';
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

  // Exhaust blast soot & tire tracks near center pad mount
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
 * Muted Cape Canaveral coastal dune grass & sandy scrubland texture.
 */
function createCoastalScrubTexture(): THREE.CanvasTexture {
  const w = 512;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Base muted olive-ochre coastal dune earth
  ctx.fillStyle = '#4f553b';
  ctx.fillRect(0, 0, w, h);

  // Sandy coastal patches & dirt paths
  for (let i = 0; i < 240; i++) {
    const x = seeded(i * 4) * w;
    const y = seeded(i * 4 + 1) * h;
    const rx = 12 + seeded(i * 4 + 2) * 44;
    const ry = 8 + seeded(i * 4 + 3) * 28;
    ctx.fillStyle =
      i % 4 === 0
        ? 'rgba(176, 155, 122, 0.34)' // sandy dune soil
        : i % 4 === 1
          ? 'rgba(56, 64, 41, 0.45)' // dark coastal scrub
          : i % 4 === 2
            ? 'rgba(92, 95, 62, 0.36)' // dry sage grass
            : 'rgba(42, 48, 32, 0.35)';
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, seeded(i * 9) * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  tex.anisotropy = 4;
  return tex;
}

/**
 * Realistic dark indigo-slate Atlantic ocean wave texture with golden-hour shimmer ripples.
 */
function createOceanTexture(): THREE.CanvasTexture {
  const w = 512;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#2d4654';
  ctx.fillRect(0, 0, w, h);

  // Layered horizontal ocean swells and subtle sunlit wave crests
  for (let i = 0; i < 900; i++) {
    const x = seeded(i * 5) * w;
    const y = seeded(i * 5 + 1) * h;
    const len = 18 + seeded(i * 5 + 2) * 65;
    const thick = 1.5 + seeded(i * 5 + 3) * 3;
    ctx.fillStyle =
      i % 5 === 0
        ? 'rgba(218, 198, 168, 0.14)' // warm golden-hour wave highlight
        : i % 2 === 0
          ? 'rgba(84, 114, 128, 0.18)'
          : 'rgba(22, 36, 46, 0.24)';
    ctx.fillRect(x, y, len, thick);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(42, 42);
  tex.anisotropy = 4;
  return tex;
}

/**
 * Soft painterly cloud sprite texture (replaces hard low-poly spheres!).
 */
function createSoftCloudTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  const puffs = [
    { x: 128, y: 126, r: 78, a: 0.55 },
    { x: 86, y: 138, r: 58, a: 0.45 },
    { x: 172, y: 136, r: 56, a: 0.45 },
    { x: 112, y: 102, r: 54, a: 0.42 },
    { x: 152, y: 108, r: 52, a: 0.4 },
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

export class SpaceEnvironment {
  public readonly root = new THREE.Group();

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

  private islandGroup = new THREE.Group();
  private umbilicalArmPivot = new THREE.Group();
  private lowerUmbilicalPivot = new THREE.Group();
  private oceanMesh: THREE.Mesh;
  private oceanTex: THREE.CanvasTexture;

  private cloudGroup = new THREE.Group();
  private cloudItems: Array<{ sprite: THREE.Sprite; baseY: number; radius: number; angle: number; driftSpeed: number }> = [];

  private earthGroup = new THREE.Group();
  private earthSphere: THREE.Mesh;
  private earthHaloMat: THREE.ShaderMaterial;

  // Option 2 Golden-Hour Cape Canaveral sky palette -> deep twilight stratosphere -> crisp black space
  private readonly dayTop = new THREE.Color(0x3a4f69); // muted dusty slate-blue zenith
  private readonly dayMid = new THREE.Color(0x7c8e9e); // pale coastal blue-grey
  private readonly dayHorizon = new THREE.Color(0xdfc09a); // warm hazy golden-peach horizon
  private readonly dayBottom = new THREE.Color(0x2d4352); // dark slate ocean reflection

  private readonly stratTop = new THREE.Color(0x070e1f);
  private readonly stratMid = new THREE.Color(0x162b4d);
  private readonly stratHorizon = new THREE.Color(0x52657d);
  private readonly stratBottom = new THREE.Color(0x0c1c36);

  private readonly spaceTop = new THREE.Color(0x02040a);
  private readonly spaceMid = new THREE.Color(0x03060f);
  private readonly spaceHorizon = new THREE.Color(0x050914);
  private readonly spaceBottom = new THREE.Color(0x03060f);

  private landingCoastBlend = 0;

  constructor() {
    // =========================================================================
    // 1. GOLDEN-HOUR TO SPACE ATMOSPHERE SKY DOME
    // =========================================================================
    this.skyUniforms = {
      uTopColor: { value: this.dayTop.clone() },
      uMidColor: { value: this.dayMid.clone() },
      uHorizonColor: { value: this.dayHorizon.clone() },
      uBottomColor: { value: this.dayBottom.clone() },
      uSunDir: { value: new THREE.Vector3(96, 36, 42).normalize() },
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
            float t2 = pow(clamp((h - 0.12) / 0.88, 0.0, 1.0), 0.7);
            col = mix(uHorizonColor, uMidColor, t1);
            col = mix(col, uTopColor, t2);
          } else {
            float t = pow(clamp(-h, 0.0, 1.0), 0.55);
            col = mix(uHorizonColor * 0.82, uBottomColor, t);
          }

          // Subtle low golden-hour Mie scattering sun haze along the horizon
          float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);
          float horizonBand = exp(-abs(h) * 6.5) * (1.0 - uSpaceFactor);
          float mieHaze = pow(sunDot, 4.0) * 0.28 * (1.0 - uSpaceFactor * 0.8) + pow(sunDot, 2.0) * horizonBand * 0.22;
          float sunHalo = pow(sunDot, 28.0) * 0.35 * (1.0 - uSpaceFactor * 0.5);
          float sunCore = pow(sunDot, 520.0) * 1.15;
          col += vec3(1.0, 0.84, 0.62) * (mieHaze + sunHalo + sunCore);

          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });

    this.skyMesh = new THREE.Mesh(new THREE.SphereGeometry(28_000, 32, 20), skyMat);
    this.root.add(this.skyMesh);

    // =========================================================================
    // 2. CRISP TWINKLING STARFIELD (fades in cleanly above 14 km)
    // =========================================================================
    const starCount = 1500;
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
      const r = 18_500;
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
      size: 54,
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
    // 3. DARK SLATE-TEAL REFLECTIVE ATLANTIC OCEAN
    // =========================================================================
    this.oceanTex = createOceanTexture();
    const oceanGeo = new THREE.CircleGeometry(9_500, 64);
    oceanGeo.rotateX(-Math.PI / 2);
    const oceanMat = new THREE.MeshStandardMaterial({
      map: this.oceanTex,
      color: 0x6f8794,
      roughness: 0.28,
      metalness: 0.34,
    });
    this.oceanMesh = new THREE.Mesh(oceanGeo, oceanMat);
    this.oceanMesh.position.y = -3.2;
    this.oceanMesh.receiveShadow = true;
    this.root.add(this.oceanMesh);

    // =========================================================================
    // 4. CAPE CANAVERAL COASTAL LAUNCHPAD + INDUSTRIAL GUNMETAL GANTRY TOWER
    // =========================================================================
    this.buildCoastalLaunchpad();
    this.root.add(this.islandGroup);

    // =========================================================================
    // 5. SOFT PAINTERLY BILLBOARD CLOUDS
    // =========================================================================
    this.buildClouds();
    this.root.add(this.cloudGroup);

    // =========================================================================
    // 6. CURVED SUNLIT EARTH SPHERE + ATMOSPHERIC BLUE LIMB
    // =========================================================================
    const earthRadius = 4_200;
    const earthGeo = new THREE.SphereGeometry(earthRadius, 56, 36);
    const earthMat = new THREE.MeshStandardMaterial({
      map: createEarthTexture(),
      roughness: 0.78,
      metalness: 0.04,
      fog: false,
    });
    this.earthSphere = new THREE.Mesh(earthGeo, earthMat);
    this.earthGroup.add(this.earthSphere);

    this.earthHaloMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      fog: false,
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
          vec3 glow = vec3(0.32, 0.66, 0.98) * rim * 1.45;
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
    const concreteTex = createWeatheredConcreteTexture();
    const scrubTex = createCoastalScrubTexture();

    const sandMat = new THREE.MeshStandardMaterial({ color: 0xbba889, roughness: 0.94, metalness: 0.0 });
    const scrubMat = new THREE.MeshStandardMaterial({ map: scrubTex, roughness: 0.94, metalness: 0.0 });
    const concreteMat = new THREE.MeshStandardMaterial({ map: concreteTex, roughness: 0.88, metalness: 0.05 });
    const darkConcreteMat = new THREE.MeshStandardMaterial({ color: 0x343330, roughness: 0.92, metalness: 0.08 });

    // Option 2 Industrial Gunmetal Steel Tower Materials (zero bright toy red!)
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

    // Coastal dune beach rim
    const beach = new THREE.Mesh(new THREE.CylinderGeometry(76, 128, 2.8, 36), sandMat);
    beach.position.set(6, -3.5, -4);
    beach.receiveShadow = true;
    this.islandGroup.add(beach);

    // Muted olive coastal dune scrubland
    const terrain = new THREE.Mesh(new THREE.CylinderGeometry(66, 78, 1.9, 36), scrubMat);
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

    // Dark recessed flame trench floor & deflector walls
    const trench = new THREE.Mesh(new THREE.BoxGeometry(6.8, 0.3, 20), darkConcreteMat);
    trench.position.set(0, -1.12, 0);
    trench.receiveShadow = true;
    this.islandGroup.add(trench);

    // Heavy steel launch mount ring + water deluge manifold ring
    const mountRing = new THREE.Mesh(new THREE.TorusGeometry(2.55, 0.3, 12, 32), weatheredSteelMat);
    mountRing.rotation.x = Math.PI / 2;
    mountRing.position.y = 0.06;
    mountRing.castShadow = true;
    this.islandGroup.add(mountRing);

    // 4 Muted industrial ochre-yellow hold-down clamps
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2;
      const clamp = new THREE.Mesh(new THREE.BoxGeometry(0.68, 1.18, 0.72), industrialOchreMat);
      clamp.position.set(Math.cos(a) * 2.55, 0.45, Math.sin(a) * 2.55);
      clamp.rotation.y = -a;
      clamp.castShadow = true;
      this.islandGroup.add(clamp);
    }

    // Ground propellant conduit pipes running from tower to launch ring & apron edge
    const groundPipe1 = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 14, 10), pipeSteelMat);
    groundPipe1.rotation.z = Math.PI / 2;
    groundPipe1.position.set(-14.5, -0.35, 3.2);
    this.islandGroup.add(groundPipe1);

    const groundPipe2 = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 12, 10), pipeSteelMat);
    groundPipe2.rotation.x = Math.PI / 2;
    groundPipe2.position.set(3.2, -0.42, 10.5);
    this.islandGroup.add(groundPipe2);

    // Industrial equipment junction boxes near tower base (authentic SLC detail!)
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

    // 4 Slender weathered steel lightning-protection masts around perimeter
    const mastPositions = [
      [-22, -16],
      [22, -16],
      [-22, 16],
      [22, 16],
    ];
    for (const [mx, mz] of mastPositions) {
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.28, 36, 8), weatheredSteelMat);
      mast.position.set(mx, 17, mz);
      mast.castShadow = true;
      this.islandGroup.add(mast);
    }

    // =========================================================================
    // INDUSTRIAL GUNMETAL STEEL LATTICE LAUNCH TOWER (x = -8.6)
    // =========================================================================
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

    // Heavy concrete tower foundation plinth
    const towerBase = new THREE.Mesh(new THREE.BoxGeometry(5.2, 1.2, 5.2), darkConcreteMat);
    towerBase.position.set(towerX, -0.5, towerZ);
    towerBase.receiveShadow = true;
    this.islandGroup.add(towerBase);

    for (let lvl = 0; lvl < levels; lvl++) {
      const yCenter = lvl * segH + segH / 2;

      // 4 heavy gunmetal corner columns
      for (const [cx, cz] of corners) {
        const col = new THREE.Mesh(new THREE.BoxGeometry(0.3, segH, 0.3), gunmetalSteelMat);
        col.position.set(towerX + cx, yCenter, towerZ + cz);
        col.castShadow = true;
        this.islandGroup.add(col);
      }

      // Steel grated deck level + perimeter safety railing bar
      const deckY = (lvl + 1) * segH;
      const deck = new THREE.Mesh(
        new THREE.BoxGeometry(towerHalf * 2 + 0.45, 0.2, towerHalf * 2 + 0.45),
        gunmetalSteelMat
      );
      deck.position.set(towerX, deckY, towerZ);
      deck.castShadow = true;
      this.islandGroup.add(deck);

      // Thin handrail around each deck
      const railFront = new THREE.Mesh(
        new THREE.BoxGeometry(towerHalf * 2 + 0.3, 0.06, 0.06),
        weatheredSteelMat
      );
      railFront.position.set(towerX, deckY + 0.72, towerZ + towerHalf + 0.14);
      this.islandGroup.add(railFront);

      // Full crisp diagonal X-bracing on front, back, left & right faces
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

    // Vertical stainless propellant riser pipes running up the inner face of the tower
    const towerPipe1 = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 29, 10), pipeSteelMat);
    towerPipe1.position.set(towerX + towerHalf + 0.32, 14.5, towerZ + 0.55);
    towerPipe1.castShadow = true;
    this.islandGroup.add(towerPipe1);

    const towerPipe2 = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 25, 8), weatheredSteelMat);
    towerPipe2.position.set(towerX + towerHalf + 0.32, 12.5, towerZ - 0.45);
    this.islandGroup.add(towerPipe2);

    // Top lightning arrestor mast
    const topMast = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.18, 6.8, 8), weatheredSteelMat);
    topMast.position.set(towerX, towerHeight + 3.4, towerZ);
    this.islandGroup.add(topMast);

    // =========================================================================
    // RETRACTING INDUSTRIAL TRUSS UMBILICAL ARMS
    // =========================================================================
    // Upper Crew Access Arm (level with Stage 3 capsule at y = 26.8)
    this.umbilicalArmPivot.position.set(towerX + towerHalf, 26.8, towerZ);
    const crewWalkway = new THREE.Mesh(new THREE.BoxGeometry(6.2, 0.78, 0.86), weatheredSteelMat);
    crewWalkway.position.set(3.1, 0, 0.6);
    crewWalkway.castShadow = true;
    this.umbilicalArmPivot.add(crewWalkway);

    const crewDockCollar = new THREE.Mesh(new THREE.BoxGeometry(0.95, 1.05, 1.05), gunmetalSteelMat);
    crewDockCollar.position.set(6.0, 0, 0.95);
    this.umbilicalArmPivot.add(crewDockCollar);
    this.islandGroup.add(this.umbilicalArmPivot);

    // Mid Cryogenic Umbilical Truss Arm (level with Stage 2 interstage at y = 16.5)
    this.lowerUmbilicalPivot.position.set(towerX + towerHalf, 16.5, towerZ);
    const midTopBeam = new THREE.Mesh(new THREE.BoxGeometry(5.8, 0.16, 0.42), gunmetalSteelMat);
    midTopBeam.position.set(2.9, 0.2, 0.75);
    midTopBeam.castShadow = true;
    this.lowerUmbilicalPivot.add(midTopBeam);

    const midBotBeam = new THREE.Mesh(new THREE.BoxGeometry(5.8, 0.16, 0.42), gunmetalSteelMat);
    midBotBeam.position.set(2.9, -0.2, 0.75);
    this.lowerUmbilicalPivot.add(midBotBeam);
    this.islandGroup.add(this.lowerUmbilicalPivot);

    // Low organic coastal scrub tufts around dunes (muted olive, soft low profile)
    const bushMat = new THREE.MeshStandardMaterial({ color: 0x3b442d, roughness: 0.96, metalness: 0.0 });
    for (let i = 0; i < 28; i++) {
      const a = (i / 28) * Math.PI * 2 + seeded(i) * 0.2;
      const dist = 36 + seeded(i * 3 + 1) * 22;
      const bush = new THREE.Mesh(new THREE.SphereGeometry(1.4 + seeded(i * 5) * 1.3, 8, 6), bushMat);
      bush.position.set(Math.cos(a) * dist + 5, -1.1, Math.sin(a) * dist - 3);
      bush.scale.set(1.8, 0.48, 1.5);
      bush.receiveShadow = true;
      this.islandGroup.add(bush);
    }
  }

  private buildClouds(): void {
    const cloudTex = createSoftCloudTexture();
    const cloudMat = new THREE.SpriteMaterial({
      map: cloudTex,
      color: 0xf4e8d8,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    });

    for (let i = 0; i < 34; i++) {
      const sprite = new THREE.Sprite(cloudMat);
      const angle = (i / 34) * Math.PI * 2 + seeded(i * 7) * 0.4;
      const radius = 65 + (i % 6) * 48;
      const baseY = 115 + i * 32;
      const scaleW = 55 + (i % 5) * 26;
      const scaleH = scaleW * 0.46;
      sprite.scale.set(scaleW, scaleH, 1);
      sprite.position.set(Math.cos(angle) * radius, baseY, Math.sin(angle) * radius);

      this.cloudGroup.add(sprite);
      this.cloudItems.push({
        sprite,
        baseY,
        radius,
        angle,
        driftSpeed: 0.006 + (i % 4) * 0.003,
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
    // 1. Animate retracting steel umbilical arms
    const smoothOpen = umbilicalOpenProgress * umbilicalOpenProgress * (3 - 2 * umbilicalOpenProgress);
    this.umbilicalArmPivot.rotation.y = smoothOpen * 1.32;
    this.lowerUmbilicalPivot.rotation.y = smoothOpen * 1.25;

    // 2. Smooth Golden-Hour -> Stratosphere -> Black Space atmosphere blend
    const tStrat = THREE.MathUtils.clamp(altitudeMeters / 34_000, 0, 1);
    const tSpace = THREE.MathUtils.clamp((altitudeMeters - 26_000) / 54_000, 0, 1);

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

    // 3. Stars twinkle smoothly into view in upper stratosphere & space
    const starVis = THREE.MathUtils.clamp((altitudeMeters - 14_000) / 34_000, 0, 1);
    this.starMat.opacity = starVis * (0.88 + 0.12 * Math.sin(timeSec * 2.1));
    this.starPoints.visible = starVis > 0.01;
    this.starPoints.rotation.y = timeSec * 0.002;

    // 4. Coastal launchpad & reflective ocean placement
    const isReturning = phase === 'REENTRY_DESCENT' || phase === 'CHUTE_DESCENT' || phase === 'LANDED';
    const targetCoastBlend = isReturning ? 1 : 0;
    if (phase === 'PAD_IDLE') {
      this.landingCoastBlend = 0;
    } else {
      this.landingCoastBlend += (targetCoastBlend - this.landingCoastBlend) * Math.min(1, dt * 2.5);
    }

    const islandShiftX = THREE.MathUtils.lerp(0, 290, this.landingCoastBlend);
    this.islandGroup.position.set(islandShiftX, -altitudeMeters, 0);
    this.islandGroup.visible = altitudeMeters < 18_000;

    const waterOffset = THREE.MathUtils.lerp(-3.2, -0.35, this.landingCoastBlend);
    this.oceanMesh.position.y = waterOffset - altitudeMeters;
    this.oceanMesh.visible = altitudeMeters < 32_000;
    this.oceanTex.offset.set(timeSec * 0.012, timeSec * 0.008);

    // 5. Soft painterly clouds rushing smoothly past during troposphere flight
    const cloudVisible = altitudeMeters < 26_000;
    this.cloudGroup.visible = cloudVisible;
    if (cloudVisible) {
      const cloudShiftY =
        altitudeMeters < 120 ? altitudeMeters : 120 + (altitudeMeters - 120) * 0.052;
      for (const item of this.cloudItems) {
        item.angle += item.driftSpeed * dt;
        item.sprite.position.set(
          Math.cos(item.angle) * item.radius,
          item.baseY - cloudShiftY,
          Math.sin(item.angle) * item.radius
        );
      }
    }

    // 6. Curved sunlit Earth sphere below in orbit
    const earthShow = THREE.MathUtils.clamp((altitudeMeters - 16_000) / 34_000, 0, 1);
    this.earthGroup.visible = earthShow > 0.01;
    if (this.earthGroup.visible) {
      const earthRadius = 4_200;
      const orbitAltVisual = THREE.MathUtils.lerp(180, 1_150, earthShow);
      this.earthGroup.position.set(0, -earthRadius - orbitAltVisual, -240);
      this.earthSphere.rotation.y += dt * 0.012;
      this.earthSphere.rotation.x = 0.22;
      this.earthHaloMat.uniforms.uOpacity.value = earthShow * 0.95;
    }
  }
}
