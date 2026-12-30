import * as THREE from 'three';
import type { FlightPhase } from '../core/stateMachine';
import { createGlobalCloudsTexture, createSatelliteEarthTexture } from './earthMap';

// True planetary scale in Pass 1 (1 planet unit = 1 km)
const R_EARTH_KM = 6371.0;
const R_EARTH_M = 6_371_000;
const R_CLOUDS_KM = 6383.0;
const R_SURFACE_HAZE_KM = 6394.0;
const R_ATMO_HALO_KM = 6485.0;

// Manila Bay Spaceport coordinates (Manila, Philippines)
const MANILA_LAT_DEG = 14.5995;
const MANILA_LON_DEG = 120.9842;

const SUN_DIRECTION = new THREE.Vector3(110, 42, 48).normalize();

function seeded(i: number): number {
  const x = Math.sin(i * 91.3 + 17.7) * 43758.5453;
  return x - Math.floor(x);
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = THREE.MathUtils.clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * Computes the exact base quaternion rotating a Three.js SphereGeometry(R) so that
 * geographic (latDeg, lonDeg) lands directly at the world top surface (0, +R, 0)
 * with compass axes aligned to (+X = East, +Y = Up, -Z = North, +Z = South).
 *
 * Verification against Three.js SphereGeometry.js (phiStart=0, phiLength=2π, thetaStart=0, thetaLength=π):
 *   Equirectangular texture mapping:
 *     u = (lon + 180°) / 360°  => phi   = u * 2π = lonRad + π
 *     v = (90° - lat) / 180°   => theta = v * π  = π/2 - latRad
 *   SphereGeometry vertex:
 *     x = -R * cos(phi) * sin(theta) =  R * cos(lat) * cos(lon)
 *     y =  R * cos(theta)            =  R * sin(lat)
 *     z =  R * sin(phi) * sin(theta) = -R * cos(lat) * sin(lon)
 *
 *   Orthonormal local tangent frame at (lat, lon) on the unrotated sphere:
 *     up    = (  cos(lat)*cos(lon),  sin(lat), -cos(lat)*sin(lon) )
 *     east  = ( -sin(lon),           0,        -cos(lon)          )
 *     north = ( -sin(lat)*cos(lon),  cos(lat),  sin(lat)*sin(lon) )
 *     south = -north = ( sin(lat)*cos(lon), -cos(lat), -sin(lat)*sin(lon) )
 *   Right-handed check: east × up = south (since east × north = up).
 *
 *   With M = [east, up, south] as column vectors, R = M^T maps:
 *     R * east  = (+1, 0,  0)  [World +X = East toward Luzon / Pacific]
 *     R * up    = ( 0, +1, 0)  [World +Y = Up; Manila sits at (0, +6371, 0)]
 *     R * north = ( 0, 0, -1)  [World -Z = North toward Bataan / Taiwan / Japan]
 *     R * south = ( 0, 0, +1)  [World +Z = South toward Cavite / Visayas / Mindanao]
 *   (Equivalent Euler decomposition: R_x(latRad - π/2) * R_y(-lonRad - π/2).)
 */
function computeManilaAlignmentQuaternion(latDeg: number, lonDeg: number): THREE.Quaternion {
  const lat = THREE.MathUtils.degToRad(latDeg);
  const lon = THREE.MathUtils.degToRad(lonDeg);
  const cosLat = Math.cos(lat);
  const sinLat = Math.sin(lat);
  const cosLon = Math.cos(lon);
  const sinLon = Math.sin(lon);

  const up = new THREE.Vector3(cosLat * cosLon, sinLat, -cosLat * sinLon);
  const east = new THREE.Vector3(-sinLon, 0, -cosLon);
  const south = new THREE.Vector3(sinLat * cosLon, -cosLat, -sinLat * sinLon);

  const basis = new THREE.Matrix4().makeBasis(east, up, south).transpose();
  return new THREE.Quaternion().setFromRotationMatrix(basis);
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

function createCoastalScrubTexture(): THREE.CanvasTexture {
  const w = 512;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#4e563c';
  ctx.fillRect(0, 0, w, h);

  for (let i = 0; i < 1600; i++) {
    const x = seeded(i * 4) * w;
    const y = seeded(i * 4 + 1) * h;
    const rx = 3 + seeded(i * 4 + 2) * 14;
    const ry = 2 + seeded(i * 4 + 3) * 9;
    ctx.fillStyle =
      i % 5 === 0
        ? 'rgba(170, 152, 122, 0.22)'
        : i % 3 === 0
          ? 'rgba(48, 60, 38, 0.34)'
          : 'rgba(84, 90, 58, 0.26)';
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

  // Tuned to blend seamlessly with Manila Bay / South China Sea planet bathymetry
  ctx.fillStyle = '#1b4768';
  ctx.fillRect(0, 0, w, h);

  for (let i = 0; i < 1100; i++) {
    const x = seeded(i * 5) * w;
    const y = seeded(i * 5 + 1) * h;
    const len = 16 + seeded(i * 5 + 2) * 58;
    const thick = 1.4 + seeded(i * 5 + 3) * 2.6;
    ctx.fillStyle =
      i % 6 === 0
        ? 'rgba(232, 206, 170, 0.14)'
        : i % 2 === 0
          ? 'rgba(56, 108, 138, 0.22)'
          : 'rgba(12, 30, 50, 0.26)';
    ctx.fillRect(x, y, len, thick);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(54, 54);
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
  const grad = ctx.createRadialGradient(128, 128, 32, 128, 128, 126);
  grad.addColorStop(0, '#ffffff');
  grad.addColorStop(0.58, '#e8e8e8');
  grad.addColorStop(0.82, '#6c6c6c');
  grad.addColorStop(1, '#000000');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  return new THREE.CanvasTexture(canvas);
}

interface SculptedIslandOptions {
  rx: number;
  rz: number;
  peakHeight: number;
  seedOffset: number;
  ridgeBiasX?: number;
  ridgeBiasZ?: number;
  curvedTail?: number;
  segX?: number;
  segZ?: number;
}

/**
 * Generates an organic sculpted coastal island/headland mesh with sandy shoreline,
 * muted olive coastal scrub slopes, and weathered volcanic ridges (zero chunky cones or spheres).
 */
function createSculptedIslandMesh(
  opts: SculptedIslandOptions,
  material: THREE.MeshStandardMaterial
): THREE.Mesh {
  const segX = opts.segX ?? 18;
  const segZ = opts.segZ ?? 14;
  const geo = new THREE.PlaneGeometry(opts.rx * 2.2, opts.rz * 2.2, segX, segZ);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);

  const sandCol = new THREE.Color(0xc2b090);
  const scrubCol = new THREE.Color(0x525d3e);
  const forestCol = new THREE.Color(0x36462d);
  const ridgeCol = new THREE.Color(0x5a584f);
  const tmpCol = new THREE.Color();

  const biasX = opts.ridgeBiasX ?? 0;
  const biasZ = opts.ridgeBiasZ ?? 0;
  const tailCurve = opts.curvedTail ?? 0;
  const s0 = opts.seedOffset;

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);

    const nx = x / opts.rx;
    // Optional gentle crescent/tadpole curve (e.g., Corregidor Island)
    const nz = (z - tailCurve * nx * nx * opts.rz * 0.35) / opts.rz;

    const ang = Math.atan2(nz, nx);
    const outlineMod =
      1.0 +
      0.16 * Math.sin(ang * 2 + s0) +
      0.11 * Math.cos(ang * 3 - s0 * 1.7) +
      0.06 * Math.sin(ang * 5 + s0 * 0.6);

    const radial = Math.hypot(nx, nz) / outlineMod;

    // Smooth island height profile: sinks gracefully beneath water outside radial >= 1.0
    let y: number;
    if (radial >= 1.08) {
      y = -3.8;
    } else {
      const t = Math.max(0, 1 - radial / 1.06);
      const baseDome = Math.pow(t, 1.35);

      // Multi-harmonic organic ridge sculpting
      const ridge1 = Math.max(
        0,
        1 - Math.hypot((nx - biasX) * 1.15, (nz - biasZ) * 1.45)
      );
      const ridge2 =
        0.5 +
        0.5 *
          Math.sin(nx * 3.1 + s0 * 1.3) *
          Math.cos(nz * 2.8 - s0 * 0.9);
      const micro =
        0.5 +
        0.5 *
          Math.sin(nx * 7.4 - nz * 5.2 + s0 * 2.1);

      const ridgeElev =
        opts.peakHeight *
        Math.pow(t, 1.15) *
        (0.32 + 0.48 * ridge1 + 0.24 * ridge2 + 0.1 * micro);

      y = -2.4 + baseDome * 4.2 + ridgeElev;
    }

    pos.setY(i, y);

    // Elevation-driven realistic coastal vertex tinting
    if (y < 1.2) {
      tmpCol.copy(sandCol);
    } else if (y < 12) {
      const k = smoothstep(1.2, 12, y);
      tmpCol.copy(sandCol).lerp(scrubCol, k);
    } else {
      const k = smoothstep(12, Math.max(24, opts.peakHeight * 0.65), y);
      tmpCol.copy(scrubCol).lerp(forestCol, k);
      const rockK = smoothstep(Math.max(30, opts.peakHeight * 0.62), Math.max(48, opts.peakHeight * 0.95), y);
      tmpCol.lerp(ridgeCol, rockK * 0.65);
    }

    colors[i * 3] = tmpCol.r;
    colors[i * 3 + 1] = tmpCol.g;
    colors[i * 3 + 2] = tmpCol.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();

  const mesh = new THREE.Mesh(geo, material);
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * Dual-Pass True-Scale Planetary Earth (1 unit = 1 km, R = 6371 km) +
 * Local 1:1m Golden-Hour Manila Bay, Philippines Coastal Launch Environment.
 *
 * Pass 1 (`planetScene`): Rendered with `planetCamera` (1 unit = 1 km) showing the
 *   true-scale 6,371 km satellite Earth globe aligned directly under Manila Bay
 *   (14.5995°N, 120.9842°E), global cloud deck, Rayleigh/Mie atmospheric scattering limb,
 *   sky-to-space atmosphere dome, and twinkling starfield.
 * Pass 2 (`root` in main scene): Local 1:1m offshore Manila Bay launchpad island,
 *   gunmetal steel gantry tower, Corregidor/Bataan/Cavite coastal landmarks,
 *   radially feathered animated coastal ocean, and golden-hour troposphere clouds.
 */
export class SpaceEnvironment {
  public readonly planetScene = new THREE.Scene();
  public readonly root = new THREE.Group();

  // Pass 1: Planetary scene objects (1 unit = 1 km)
  private planetSunLight: THREE.DirectionalLight;
  private planetHemiLight: THREE.HemisphereLight;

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

  private earthOrbitPivot = new THREE.Group();
  private earthBodyGroup = new THREE.Group();
  private earthSphere: THREE.Mesh;
  private globalCloudsMesh: THREE.Mesh;
  private globalCloudsMat: THREE.MeshStandardMaterial;
  private surfaceHazeMat: THREE.ShaderMaterial;
  private atmoHaloMat: THREE.ShaderMaterial;

  // Pass 2: Local 1:1m Manila Bay Spaceport objects
  private launchSiteGroup = new THREE.Group();
  private islandGroup = new THREE.Group();
  private archipelagoGroup = new THREE.Group();
  private umbilicalArmPivot = new THREE.Group();
  private lowerUmbilicalPivot = new THREE.Group();

  private coastalOceanMesh: THREE.Mesh;
  private coastalOceanMat: THREE.MeshStandardMaterial;
  private coastalOceanTex: THREE.CanvasTexture;

  private cloudGroup = new THREE.Group();
  private localCloudMat!: THREE.SpriteMaterial;
  private cloudItems: Array<{
    sprite: THREE.Sprite;
    baseX: number;
    baseY: number;
    baseZ: number;
    driftSpeed: number;
  }> = [];

  // Sky palette (Golden-Hour Manila Bay -> Deep Cobalt Stratosphere -> Starry Space)
  private readonly dayTop = new THREE.Color(0x364d68);
  private readonly dayMid = new THREE.Color(0x7c8e9e);
  private readonly dayHorizon = new THREE.Color(0xdfc09a);
  private readonly dayBottom = new THREE.Color(0x1f3d59);

  private readonly stratTop = new THREE.Color(0x070f21);
  private readonly stratMid = new THREE.Color(0x162b4d);
  private readonly stratHorizon = new THREE.Color(0x4c6684);
  private readonly stratBottom = new THREE.Color(0x0a1c36);

  private readonly spaceTop = new THREE.Color(0x02040a);
  private readonly spaceMid = new THREE.Color(0x03060f);
  private readonly spaceHorizon = new THREE.Color(0x040812);
  private readonly spaceBottom = new THREE.Color(0x02050c);

  private readonly sunDayColor = new THREE.Color(0xffe8c6);
  private readonly sunSpaceColor = new THREE.Color(0xfffaf2);

  private landingCoastBlend = 0;

  constructor() {
    // =========================================================================
    // PASS 1: PLANETARY SCENE (1 unit = 1 km, True-Scale 6,371 km Earth)
    // =========================================================================

    // 1A. Dedicated planetary lighting matching golden-hour direction (110, 42, 48)
    this.planetSunLight = new THREE.DirectionalLight(0xffe8c6, 3.0);
    this.planetSunLight.position.set(110, 42, 48);
    this.planetScene.add(this.planetSunLight);

    this.planetHemiLight = new THREE.HemisphereLight(0x7ea6d6, 0x0b1629, 0.34);
    this.planetScene.add(this.planetHemiLight);

    const planetAmbient = new THREE.AmbientLight(0x1a2840, 0.16);
    this.planetScene.add(planetAmbient);

    // 1B. Sky-to-space atmosphere dome (radius 85,000 km in planetScene)
    this.skyUniforms = {
      uTopColor: { value: this.dayTop.clone() },
      uMidColor: { value: this.dayMid.clone() },
      uHorizonColor: { value: this.dayHorizon.clone() },
      uBottomColor: { value: this.dayBottom.clone() },
      uSunDir: { value: SUN_DIRECTION.clone() },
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
          float mieHaze = pow(sunDot, 4.0) * 0.26 * (1.0 - uSpaceFactor * 0.82) + pow(sunDot, 2.0) * horizonBand * 0.22;
          float sunHalo = pow(sunDot, 28.0) * 0.34 * (1.0 - uSpaceFactor * 0.52);
          float sunCore = pow(sunDot, 520.0) * 1.15;
          col += vec3(1.0, 0.84, 0.62) * (mieHaze + sunHalo + sunCore);

          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });

    this.skyMesh = new THREE.Mesh(new THREE.SphereGeometry(85_000, 32, 20), skyMat);
    this.planetScene.add(this.skyMesh);

    // 1C. Crisp twinkling starfield (radius 70,000 km in planetScene, fades in above 14 km)
    const starCount = 2000;
    const starPositions = new Float32Array(starCount * 3);
    const starColors = new Float32Array(starCount * 3);
    const colorChoices = [
      new THREE.Color(0xffffff),
      new THREE.Color(0xcce2ff),
      new THREE.Color(0xfcead2),
      new THREE.Color(0xb8d4f8),
    ];

    for (let i = 0; i < starCount; i++) {
      const u = seeded(i * 11 + 1);
      const v = seeded(i * 11 + 2);
      const theta = 2 * Math.PI * u;
      const phi = Math.acos(2 * v - 1);
      const r = 70_000;
      starPositions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      starPositions[i * 3 + 1] = r * Math.cos(phi);
      starPositions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);

      const c = colorChoices[i % colorChoices.length];
      const brightness = 0.55 + seeded(i * 11 + 3) * 0.45;
      starColors[i * 3] = c.r * brightness;
      starColors[i * 3 + 1] = c.g * brightness;
      starColors[i * 3 + 2] = c.b * brightness;
    }

    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
    starGeo.setAttribute('color', new THREE.BufferAttribute(starColors, 3));

    this.starMat = new THREE.PointsMaterial({
      size: 185,
      sizeAttenuation: true,
      vertexColors: true,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      fog: false,
      blending: THREE.AdditiveBlending,
    });
    this.starPoints = new THREE.Points(starGeo, this.starMat);
    this.planetScene.add(this.starPoints);

    // 1D. True-Scale 6,371 km Satellite Earth aligned directly to Manila, Philippines
    const earthGeo = new THREE.SphereGeometry(R_EARTH_KM, 128, 80);
    const earthMat = new THREE.MeshStandardMaterial({
      map: createSatelliteEarthTexture(),
      roughness: 0.72,
      metalness: 0.08,
      fog: false,
    });
    this.earthSphere = new THREE.Mesh(earthGeo, earthMat);
    this.earthBodyGroup.add(this.earthSphere);

    // 1E. Global Cloud Deck Sphere (radius 6,383 km = 12 km altitude)
    const cloudGeo = new THREE.SphereGeometry(R_CLOUDS_KM, 72, 48);
    this.globalCloudsMat = new THREE.MeshStandardMaterial({
      map: createGlobalCloudsTexture(),
      transparent: true,
      opacity: 0,
      depthWrite: false,
      roughness: 0.92,
      metalness: 0.0,
      fog: false,
    });
    this.globalCloudsMesh = new THREE.Mesh(cloudGeo, this.globalCloudsMat);
    this.earthBodyGroup.add(this.globalCloudsMesh);

    // Orient Earth so Manila (14.5995°N, 120.9842°E) is directly at (0, +6371, 0)
    // with +X = East, -X = West, -Z = North, +Z = South
    this.earthBodyGroup.quaternion.copy(
      computeManilaAlignmentQuaternion(MANILA_LAT_DEG, MANILA_LON_DEG)
    );
    this.earthOrbitPivot.add(this.earthBodyGroup);

    // 1F. Subtle FrontSide Rayleigh aerial-perspective haze hugging Earth's horizon
    this.surfaceHazeMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      fog: false,
      side: THREE.FrontSide,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uSunDir: { value: SUN_DIRECTION.clone() },
        uIntensity: { value: 0.12 },
      },
      vertexShader: /* glsl */ `
        varying vec3 vWorldNormal;
        varying vec3 vWorldPos;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          vWorldNormal = normalize(mat3(modelMatrix) * normal);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uSunDir;
        uniform float uIntensity;
        varying vec3 vWorldNormal;
        varying vec3 vWorldPos;
        void main() {
          vec3 N = normalize(vWorldNormal);
          vec3 V = normalize(cameraPosition - vWorldPos);
          float ndotv = max(dot(N, V), 0.0);
          float fresnel = pow(1.0 - ndotv, 3.6);
          float sunElev = dot(N, normalize(uSunDir));
          float dayLit = smoothstep(-0.22, 0.38, sunElev);
          float twilight = smoothstep(-0.24, 0.04, sunElev) * (1.0 - smoothstep(0.08, 0.42, sunElev));
          vec3 rayleighBlue = vec3(0.28, 0.62, 1.0);
          vec3 warmGold = vec3(1.0, 0.64, 0.36);
          vec3 col = mix(rayleighBlue, warmGold, twilight * 0.45);
          float alpha = fresnel * (0.12 + 0.88 * dayLit) * uIntensity;
          gl_FragColor = vec4(col * alpha * 1.15, alpha);
        }
      `,
    });
    const surfaceHazeMesh = new THREE.Mesh(
      new THREE.SphereGeometry(R_SURFACE_HAZE_KM, 56, 36),
      this.surfaceHazeMat
    );
    this.earthOrbitPivot.add(surfaceHazeMesh);

    // 1G. Rayleigh/Mie Atmospheric Scattering Halo Shell (radius 6,485 km, BackSide Additive)
    // Peaks cleanly along Earth's 6,371 km geometric horizon and feathers to 0 at vacuum edge.
    this.atmoHaloMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      fog: false,
      side: THREE.BackSide,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uSunDir: { value: SUN_DIRECTION.clone() },
        uOpacity: { value: 0.25 },
        uSpaceFactor: { value: 0.0 },
      },
      vertexShader: /* glsl */ `
        varying vec3 vWorldNormal;
        varying vec3 vWorldPos;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          vWorldNormal = normalize(mat3(modelMatrix) * normal);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uSunDir;
        uniform float uOpacity;
        uniform float uSpaceFactor;
        varying vec3 vWorldNormal;
        varying vec3 vWorldPos;

        void main() {
          vec3 N = normalize(vWorldNormal);
          vec3 V = normalize(cameraPosition - vWorldPos);
          vec3 L = normalize(uSunDir);

          // On BackSide of 6485 km shell:
          // mu = 0 at vacuum outer limb, ~0.187 tangent to 6371 km Earth horizon, 1.0 straight overhead.
          float mu = max(0.0, -dot(N, V));
          float outerFeather = smoothstep(0.0, 0.165, mu);
          float zenithFade = exp(-max(0.0, mu - 0.185) * 6.5);
          float limb = pow(outerFeather, 2.3) * zenithFade;

          float sunElev = dot(N, L);
          float daySide = smoothstep(-0.32, 0.35, sunElev);
          float terminatorWarmth = smoothstep(-0.26, 0.06, sunElev) * (1.0 - smoothstep(0.10, 0.48, sunElev));
          float mieForward = pow(max(0.0, dot(-V, L)), 6.0) * smoothstep(-0.28, 0.28, sunElev);

          vec3 rayleighDay = mix(vec3(0.45, 0.72, 0.96), vec3(0.24, 0.62, 1.0), uSpaceFactor);
          vec3 mieGold = vec3(1.0, 0.66, 0.36);
          vec3 nightAirglow = vec3(0.06, 0.16, 0.34);

          vec3 litCol = mix(rayleighDay, mieGold, clamp(terminatorWarmth * 0.55 + mieForward * 0.65, 0.0, 0.85));
          vec3 finalCol = mix(nightAirglow, litCol, daySide);

          float alpha = limb * uOpacity * (0.14 + 0.86 * daySide + mieForward * 0.45);
          gl_FragColor = vec4(finalCol * alpha * 1.45, alpha);
        }
      `,
    });
    const atmoHaloMesh = new THREE.Mesh(
      new THREE.SphereGeometry(R_ATMO_HALO_KM, 64, 40),
      this.atmoHaloMat
    );
    this.earthOrbitPivot.add(atmoHaloMesh);

    this.earthOrbitPivot.position.set(0, -R_EARTH_KM - 0.004, 0);
    this.planetScene.add(this.earthOrbitPivot);

    // =========================================================================
    // PASS 2: LOCAL 1:1 METER MANILA BAY SPACEPORT SCENE (`this.root`)
    // =========================================================================

    // 2A. Curved 16 km Near-Coast Animated Ocean (hugs exact 6,371 km Earth curvature)
    this.coastalOceanTex = createOceanWaveTexture();
    const oceanGeo = new THREE.PlaneGeometry(16_000, 16_000, 36, 36);
    oceanGeo.rotateX(-Math.PI / 2);
    const oPos = oceanGeo.attributes.position;
    for (let i = 0; i < oPos.count; i++) {
      const vx = oPos.getX(i);
      const vz = oPos.getZ(i);
      const drop = this.trueEarthDropMeters(vx, vz);
      oPos.setY(i, -drop);
    }
    oceanGeo.computeVertexNormals();

    this.coastalOceanMat = new THREE.MeshStandardMaterial({
      map: this.coastalOceanTex,
      alphaMap: createRadialFeatherAlphaTexture(),
      color: 0x7ba0b8,
      roughness: 0.28,
      metalness: 0.3,
      transparent: true,
      opacity: 0.96,
      depthWrite: true,
    });
    this.coastalOceanMesh = new THREE.Mesh(oceanGeo, this.coastalOceanMat);
    this.coastalOceanMesh.position.y = -3.0;
    this.coastalOceanMesh.receiveShadow = true;
    this.root.add(this.coastalOceanMesh);

    // 2B. Offshore Manila Bay Launchpad Island + Corregidor / Bataan / Cavite Landmarks
    const scrubTex = createCoastalScrubTexture();
    this.buildLaunchpadIsland(scrubTex);
    this.buildManilaBayArchipelago(scrubTex);
    this.launchSiteGroup.add(this.islandGroup);
    this.launchSiteGroup.add(this.archipelagoGroup);
    this.root.add(this.launchSiteGroup);

    // 2C. Local Golden-Hour Troposphere Cloud Sprites (1.4 km -> 11 km)
    this.buildLocalClouds();
    this.root.add(this.cloudGroup);
  }

  /**
   * Synchronizes the Pass 1 planetary camera (1 unit = 1 km) with the main 1:1m camera
   * so 360° orbit and zoom track seamlessly across both rendering passes.
   */
  public syncPlanetCamera(
    planetCamera: THREE.PerspectiveCamera,
    mainCamera: THREE.PerspectiveCamera,
    altitudeMeters: number
  ): void {
    void altitudeMeters;
    planetCamera.quaternion.copy(mainCamera.quaternion);
    planetCamera.fov = mainCamera.fov;
    planetCamera.aspect = mainCamera.aspect;
    planetCamera.near = 0.05;
    planetCamera.far = 120_000;
    planetCamera.position.set(
      mainCamera.position.x / 1000,
      mainCamera.position.y / 1000,
      mainCamera.position.z / 1000
    );
    planetCamera.updateProjectionMatrix();
  }

  private trueEarthDropMeters(x: number, z: number): number {
    return (x * x + z * z) / (2 * R_EARTH_M);
  }

  private buildLaunchpadIsland(scrubTex: THREE.CanvasTexture): void {
    const concreteTex = createWeatheredConcreteTexture();

    const sandMat = new THREE.MeshStandardMaterial({ color: 0xbba889, roughness: 0.94, metalness: 0.0 });
    const scrubMat = new THREE.MeshStandardMaterial({ map: scrubTex, roughness: 0.94, metalness: 0.0 });
    const concreteMat = new THREE.MeshStandardMaterial({ map: concreteTex, roughness: 0.88, metalness: 0.05 });
    const darkConcreteMat = new THREE.MeshStandardMaterial({ color: 0x343330, roughness: 0.92, metalness: 0.08 });
    const shoalMat = new THREE.MeshStandardMaterial({
      color: 0x3c7682,
      roughness: 0.38,
      metalness: 0.14,
      transparent: true,
      opacity: 0.52,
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

    // Shallow Manila Bay shoal shelf around offshore launch island
    const shoal = new THREE.Mesh(new THREE.CylinderGeometry(124, 174, 0.5, 36), shoalMat);
    shoal.position.set(6, -3.25, -4);
    this.islandGroup.add(shoal);

    // Coastal sandy beach rim
    const beach = new THREE.Mesh(new THREE.CylinderGeometry(84, 138, 2.8, 36), sandMat);
    beach.position.set(6, -3.5, -4);
    beach.receiveShadow = true;
    this.islandGroup.add(beach);

    // Muted olive coastal scrub plateau
    const terrain = new THREE.Mesh(new THREE.CylinderGeometry(70, 86, 1.9, 36), scrubMat);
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

    // Coastal access causeway heading east (+X) toward Tracking Station Islet
    const causeway = new THREE.Mesh(new THREE.BoxGeometry(225, 0.85, 6.8), concreteMat);
    causeway.position.set(126, -2.55, -24);
    causeway.rotation.y = 0.16;
    causeway.receiveShadow = true;
    this.islandGroup.add(causeway);

    // Propellant ground conduits & equipment shelters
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

    // Dark gunmetal-steel 7-level lattice launch tower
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

    // Low organic coastal scrub mounds along the beach perimeter
    const bushMat = new THREE.MeshStandardMaterial({ color: 0x3b462e, roughness: 0.96, metalness: 0.0 });
    for (let i = 0; i < 20; i++) {
      const a = (i / 20) * Math.PI * 2 + seeded(i) * 0.22;
      const dist = 40 + seeded(i * 3 + 1) * 23;
      const bush = new THREE.Mesh(new THREE.DodecahedronGeometry(1.4 + seeded(i * 5) * 0.9, 1), bushMat);
      bush.position.set(Math.cos(a) * dist + 5, -1.25, Math.sin(a) * dist - 3);
      bush.scale.set(2.0, 0.38, 1.5);
      bush.rotation.y = seeded(i * 7) * Math.PI;
      bush.receiveShadow = true;
      this.islandGroup.add(bush);
    }
  }

  /**
   * Builds sculpted Manila Bay & Philippine coastal landmarks around the offshore launchpad:
   * - Tracking Station Islet (+X East, end of causeway)
   * - Corregidor Island (-X West, iconic curved tadpole headland)
   * - Caballo & El Fraile coastal islets (SW / W)
   * - Bataan Peninsula & Mt. Mariveles headland silhouette (NW)
   * - Cavite / Sangley Point shoreline (S / SE)
   * - Distant Luzon / Sierra Madre coastal hills (E / NE)
   */
  private buildManilaBayArchipelago(scrubTex: THREE.CanvasTexture): void {
    const islandTerrainMat = new THREE.MeshStandardMaterial({
      map: scrubTex,
      vertexColors: true,
      roughness: 0.94,
      metalness: 0.0,
    });
    const shoalMat = new THREE.MeshStandardMaterial({
      color: 0x3b727e,
      roughness: 0.42,
      metalness: 0.14,
      transparent: true,
      opacity: 0.44,
    });
    const rockMat = new THREE.MeshStandardMaterial({ color: 0x5c5a54, roughness: 0.92, metalness: 0.04 });
    const domeMat = new THREE.MeshStandardMaterial({ color: 0xd8d5ce, roughness: 0.45, metalness: 0.15 });
    const hangarMat = new THREE.MeshStandardMaterial({ color: 0x6c7178, roughness: 0.6, metalness: 0.35 });

    interface CoastalLandmark extends SculptedIslandOptions {
      x: number;
      z: number;
      rot: number;
      hasTrackingStation?: boolean;
    }

    const landmarks: CoastalLandmark[] = [
      // 1. East Tracking Station Islet (connected by concrete causeway)
      {
        x: 325,
        z: -62,
        rx: 132,
        rz: 84,
        rot: 0.28,
        peakHeight: 16,
        seedOffset: 1.4,
        ridgeBiasX: 0.25,
        ridgeBiasZ: -0.15,
        hasTrackingStation: true,
      },
      // 2. Corregidor Island to the West (-X): iconic elongated curved headland
      {
        x: -1080,
        z: -140,
        rx: 460,
        rz: 175,
        rot: -0.22,
        peakHeight: 78,
        seedOffset: 4.2,
        ridgeBiasX: -0.32,
        ridgeBiasZ: 0.1,
        curvedTail: 0.68,
        segX: 24,
        segZ: 14,
      },
      // 3. Caballo Islet just south of Corregidor
      {
        x: -940,
        z: 370,
        rx: 195,
        rz: 98,
        rot: 0.32,
        peakHeight: 34,
        seedOffset: 8.7,
        ridgeBiasX: -0.15,
        ridgeBiasZ: 0.12,
      },
      // 4. Bataan Peninsula / Mt. Mariveles dramatic mountain headland to the Northwest (-X, -Z)
      {
        x: -2620,
        z: -2150,
        rx: 1380,
        rz: 680,
        rot: -0.46,
        peakHeight: 260,
        seedOffset: 12.3,
        ridgeBiasX: -0.1,
        ridgeBiasZ: -0.15,
        segX: 24,
        segZ: 16,
      },
      // 5. Cavite / Sangley Point coastal spit to the South-Southeast (+X, +Z)
      {
        x: 680,
        z: 1780,
        rx: 690,
        rz: 260,
        rot: -0.38,
        peakHeight: 38,
        seedOffset: 16.9,
        ridgeBiasX: 0.2,
        ridgeBiasZ: 0.18,
        curvedTail: -0.52,
      },
      // 6. Southern Cavite / Batangas coastal hills (+Z)
      {
        x: -560,
        z: 2520,
        rx: 920,
        rz: 380,
        rot: 0.16,
        peakHeight: 118,
        seedOffset: 21.5,
        ridgeBiasX: -0.2,
        ridgeBiasZ: 0.12,
      },
      // 7. Distant Northern Manila Bay / Pampanga barrier islet (-Z)
      {
        x: -440,
        z: -1460,
        rx: 430,
        rz: 170,
        rot: -0.18,
        peakHeight: 42,
        seedOffset: 25.1,
      },
      // 8. Distant Eastern Manila / Parañaque coastal headland (+X)
      {
        x: 2350,
        z: -680,
        rx: 840,
        rz: 390,
        rot: 0.42,
        peakHeight: 110,
        seedOffset: 29.8,
        ridgeBiasX: 0.25,
        ridgeBiasZ: -0.1,
      },
      // 9. Distant Southeast Luzon foothills (+X, +Z)
      {
        x: 2620,
        z: 1180,
        rx: 780,
        rz: 360,
        rot: -0.28,
        peakHeight: 135,
        seedOffset: 34.4,
      },
    ];

    for (const def of landmarks) {
      const grp = new THREE.Group();
      const surfY = -3.05 - this.trueEarthDropMeters(def.x, def.z);
      grp.position.set(def.x, surfY, def.z);
      grp.rotation.y = def.rot;

      // Subtle shallow turquoise-slate shoal collar
      const shoalGeo = new THREE.CylinderGeometry(1.06, 1.24, 0.35, 24);
      const shoal = new THREE.Mesh(shoalGeo, shoalMat);
      shoal.scale.set(def.rx, 1, def.rz);
      shoal.position.y = -0.18;
      grp.add(shoal);

      // Sculpted organic coastal terrain mesh
      const terrainMesh = createSculptedIslandMesh(def, islandTerrainMat);
      grp.add(terrainMesh);

      if (def.hasTrackingStation) {
        const hangar = new THREE.Mesh(new THREE.BoxGeometry(24, 15, 18), hangarMat);
        hangar.position.set(-22, 9.2, 6);
        hangar.castShadow = true;
        hangar.receiveShadow = true;
        grp.add(hangar);

        const domeBase = new THREE.Mesh(new THREE.CylinderGeometry(6.2, 7.2, 5.2, 16), rockMat);
        domeBase.position.set(16, 4.8, -8);
        grp.add(domeBase);

        const radarDome = new THREE.Mesh(new THREE.SphereGeometry(7.0, 18, 12), domeMat);
        radarDome.position.set(16, 10.6, -8);
        grp.add(radarDome);
      }

      this.archipelagoGroup.add(grp);
    }
  }

  private buildLocalClouds(): void {
    const cloudTex = createSoftCloudTexture();
    this.localCloudMat = new THREE.SpriteMaterial({
      map: cloudTex,
      color: 0xf7e9d4,
      transparent: true,
      opacity: 0.68,
      depthWrite: false,
    });

    // Sunlit golden-hour troposphere cloud sprites from 1.4 km to 11 km altitude
    const count = 46;
    for (let i = 0; i < count; i++) {
      const sprite = new THREE.Sprite(this.localCloudMat);
      const angle = (i / count) * Math.PI * 2 + seeded(i * 7) * 0.48;
      const radius = 320 + (i % 7) * 460;
      const baseX = Math.cos(angle) * radius;
      const baseZ = Math.sin(angle) * radius;
      const baseY = 1_400 + (i / (count - 1)) * 9_600;
      const scaleW = 260 + (i % 5) * 150;
      const scaleH = scaleW * 0.35;
      sprite.scale.set(scaleW, scaleH, 1);
      sprite.position.set(baseX, baseY, baseZ);

      this.cloudGroup.add(sprite);
      this.cloudItems.push({
        sprite,
        baseX,
        baseY,
        baseZ,
        driftSpeed: 6 + (i % 4) * 3.5,
      });
    }
  }

  public update(
    dt: number,
    altitudeMeters: number,
    downrangeMeters: number,
    phase: FlightPhase,
    umbilicalOpenProgress: number,
    timeSec: number
  ): void {
    const altitudeKm = altitudeMeters / 1000;

    // 1. Retracting umbilical arms on launch tower
    const smoothOpen = umbilicalOpenProgress * umbilicalOpenProgress * (3 - 2 * umbilicalOpenProgress);
    this.umbilicalArmPivot.rotation.y = smoothOpen * 1.32;
    this.lowerUmbilicalPivot.rotation.y = smoothOpen * 1.25;

    // 2. Smooth Golden-Hour Manila Bay -> Deep Cobalt Stratosphere -> Black Starry Space sky dome
    const tStrat = THREE.MathUtils.clamp(altitudeMeters / 36_000, 0, 1);
    const tSpace = THREE.MathUtils.clamp((altitudeMeters - 26_000) / 58_000, 0, 1);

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

    // Subtle shift of planetary sunlight from warm golden-hour -> crisp orbital sunlight
    this.planetSunLight.color.copy(this.sunDayColor).lerp(this.sunSpaceColor, tSpace);
    this.planetSunLight.intensity = THREE.MathUtils.lerp(2.9, 3.35, tSpace);
    this.planetHemiLight.intensity = THREE.MathUtils.lerp(0.42, 0.22, tSpace);

    // 3. Crisp twinkling starfield fades smoothly in above 14 km
    const starVis = THREE.MathUtils.clamp((altitudeMeters - 14_000) / 32_000, 0, 1);
    this.starMat.opacity = starVis * (0.9 + 0.1 * Math.sin(timeSec * 2.1));
    this.starPoints.visible = starVis > 0.01;
    this.starPoints.rotation.y = timeSec * 0.0012;

    // 4. Pass 1: True-Scale 6,371 km Earth globe, global clouds & Rayleigh/Mie atmosphere
    const isReturning =
      phase === 'REENTRY_DESCENT' || phase === 'CHUTE_DESCENT' || phase === 'LANDED';
    const targetCoastBlend = isReturning ? 1 : 0;
    if (phase === 'PAD_IDLE') {
      this.landingCoastBlend = 0;
    } else {
      this.landingCoastBlend +=
        (targetCoastBlend - this.landingCoastBlend) * Math.min(1, dt * 2.2);
    }

    const waterOffsetMeters = THREE.MathUtils.lerp(-3.0, -0.35, this.landingCoastBlend);

    // Earth center sits directly at (0, -R_EARTH_KM - altitudeKm, 0) in Pass 1 (1 unit = 1 km)
    this.earthOrbitPivot.position.set(
      0,
      -R_EARTH_KM - altitudeKm + waterOffsetMeters / 1000 - 0.002,
      0
    );

    // Rotate Earth around +Z by +downrangeMeters / R_EARTH_M so as the rocket flies
    // eastward (+X), Manila & the Philippines visibly glide westward underneath!
    this.earthOrbitPivot.rotation.z = downrangeMeters / R_EARTH_M;

    // Subtle global cloud rotation around Earth's polar axis; fades smoothly in above 8 km -> 22 km
    this.globalCloudsMesh.rotation.y = timeSec * 0.00018;
    const globalCloudAlpha = smoothstep(8_000, 22_000, altitudeMeters);
    this.globalCloudsMat.opacity = globalCloudAlpha * 0.84;
    this.globalCloudsMesh.visible = globalCloudAlpha > 0.01;

    // Atmospheric Rayleigh/Mie limb scattering intensifies smoothly from ground -> LEO
    const haloBlend = smoothstep(8_000, 72_000, altitudeMeters);
    this.atmoHaloMat.uniforms.uOpacity.value = THREE.MathUtils.lerp(0.18, 1.05, haloBlend);
    this.atmoHaloMat.uniforms.uSpaceFactor.value = tSpace;
    this.surfaceHazeMat.uniforms.uIntensity.value = THREE.MathUtils.lerp(0.08, 0.72, haloBlend);

    // 5. Pass 2: Local 16 km curved coastal ocean fades smoothly out between 8 km and 22 km
    const oceanVisFactor = 1 - smoothstep(8_000, 22_000, altitudeMeters);
    this.coastalOceanMesh.visible = oceanVisFactor > 0.005;
    if (this.coastalOceanMesh.visible) {
      this.coastalOceanMat.opacity = 0.96 * oceanVisFactor;
      this.coastalOceanMesh.position.y = waterOffsetMeters - altitudeMeters;
      // Scroll wave UVs smoothly with both breeze and eastward downrange motion
      const downrangeUvOffset = (downrangeMeters / 16_000) * 54;
      this.coastalOceanTex.offset.set(
        downrangeUvOffset + timeSec * 0.012,
        timeSec * 0.008
      );
    }

    // 6. Pass 2: Local Manila Bay launchpad island & surrounding Philippine landmarks
    const localSiteVisible = altitudeMeters < 35_000;
    if (!isReturning) {
      // Ascent / Pad / Orbit: move pad & Manila Bay islands by (-downrangeMeters, -altitudeMeters, 0)
      // so the rocket genuinely flies eastward away from the launchpad!
      this.islandGroup.visible = true;
      this.launchSiteGroup.position.set(-downrangeMeters, -altitudeMeters, 0);
      this.launchSiteGroup.visible = localSiteVisible && Math.abs(downrangeMeters) < 65_000;
    } else {
      // Re-entry / Parachute / Splashdown: hide launch tower and smoothly present open
      // coastal ocean framed by distant Philippine archipelago islands for gentle splashdown!
      this.islandGroup.visible = false;
      this.launchSiteGroup.position.set(260, -altitudeMeters, 140);
      this.launchSiteGroup.visible = localSiteVisible;
    }

    // 7. Pass 2: Local sunlit golden-hour troposphere clouds (1.4 km -> 11 km)
    const localCloudFade = 1 - smoothstep(11_500, 17_500, altitudeMeters);
    this.cloudGroup.visible = localCloudFade > 0.01;
    if (this.cloudGroup.visible) {
      this.localCloudMat.opacity = 0.68 * localCloudFade;
      const wrapSpan = 6_400;
      const halfSpan = wrapSpan * 0.5;
      for (const item of this.cloudItems) {
        // Wrap cloud X cleanly around rocket so ascent AND re-entry pass through rich clouds
        const rawX = item.baseX - downrangeMeters - timeSec * item.driftSpeed;
        const wrappedX = ((((rawX + halfSpan) % wrapSpan) + wrapSpan) % wrapSpan) - halfSpan;
        item.sprite.position.set(wrappedX, item.baseY - altitudeMeters, item.baseZ);
      }
    }
  }
}
