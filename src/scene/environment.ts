import * as THREE from 'three';
import type { FlightPhase } from '../core/stateMachine';
import {
  createEarthHemisphereTextures,
  createGlobalCloudsTexture,
  isLandAt,
  type EarthHemisphereTextures,
} from './earthMap';

// Visual planetary scale in Pass 1 (1 planet unit = 1 km) for smooth round curvature
// and crisp visibility of Philippines, Taiwan, Japan, and Korea from ascent through orbit.
const R_PLANET_KM = 1_150.0;
const R_CLOUDS_KM = R_PLANET_KM * 1.005;
const R_ATMO_RIM_KM = R_PLANET_KM * 1.022;
const ATMO_RIM_THICKNESS_KM = R_ATMO_RIM_KM - R_PLANET_KM;
const ATMO_RIM_HORIZON_MU = Math.sqrt(1 - Math.pow(R_PLANET_KM / R_ATMO_RIM_KM, 2));

// True Earth radius (meters) for authentic great-circle orbital ground-track progression
const R_EARTH_ORBIT_M = 6_371_000;

// Manila Bay Spaceport coordinates (Manila, Philippines)
const MANILA_LAT_DEG = 14.5995;
const MANILA_LON_DEG = 120.9842;

// Gentle 24 deg North-of-East launch azimuth so ascent & orbit sweep cleanly past
// Northern Luzon, Taiwan, Korea, and Japan while world +X stays aligned with flight direction.
const ORBIT_INCLINATION_RAD = THREE.MathUtils.degToRad(24);

// High, balanced, glare-free Western Pacific daylight sun direction
const SUN_DIRECTION = new THREE.Vector3(70, 145, 50).normalize();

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
 *     R * up    = ( 0, +1, 0)  [World +Y = Up; Manila sits at (0, +R, 0)]
 *     R * north = ( 0, 0, -1)  [World -Z = North toward Bataan / Taiwan / Japan]
 *     R * south = ( 0, 0, +1)  [World +Z = South toward Cavite / Visayas / Mindanao]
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

  ctx.fillStyle = '#5a6345';
  ctx.fillRect(0, 0, w, h);

  for (let i = 0; i < 1600; i++) {
    const x = seeded(i * 4) * w;
    const y = seeded(i * 4 + 1) * h;
    const rx = 3 + seeded(i * 4 + 2) * 14;
    const ry = 2 + seeded(i * 4 + 3) * 9;
    ctx.fillStyle =
      i % 5 === 0
        ? 'rgba(176, 158, 126, 0.20)'
        : i % 3 === 0
          ? 'rgba(52, 64, 40, 0.30)'
          : 'rgba(92, 98, 64, 0.24)';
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

  // Neutral subtle marine wave modulation multiplied by #173f5e material tint (zero sun glare streaks)
  ctx.fillStyle = '#d4e0e8';
  ctx.fillRect(0, 0, w, h);

  for (let i = 0; i < 950; i++) {
    const x = seeded(i * 5) * w;
    const y = seeded(i * 5 + 1) * h;
    const len = 18 + seeded(i * 5 + 2) * 56;
    const thick = 1.6 + seeded(i * 5 + 3) * 2.6;
    ctx.fillStyle =
      i % 3 === 0
        ? 'rgba(244, 250, 255, 0.14)'
        : i % 2 === 0
          ? 'rgba(170, 194, 210, 0.20)'
          : 'rgba(120, 146, 166, 0.18)';
    ctx.fillRect(x, y, len, thick);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(64, 64);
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
    { x: 128, y: 126, r: 78, a: 0.44 },
    { x: 86, y: 138, r: 58, a: 0.36 },
    { x: 172, y: 136, r: 56, a: 0.36 },
    { x: 112, y: 102, r: 54, a: 0.32 },
    { x: 152, y: 108, r: 52, a: 0.30 },
  ];
  for (const p of puffs) {
    const grad = ctx.createRadialGradient(p.x, p.y, p.r * 0.1, p.x, p.y, p.r);
    grad.addColorStop(0, `rgba(248, 248, 248, ${p.a})`);
    grad.addColorStop(0.55, `rgba(224, 230, 236, ${p.a * 0.52})`);
    grad.addColorStop(1, 'rgba(200, 210, 220, 0)');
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

interface FadeMaterialEntry {
  mat: THREE.MeshStandardMaterial;
  baseOpacity: number;
  baseTransparent: boolean;
  baseDepthWrite: boolean;
}

/**
 * Generates a sunlit coastal island landing plateau (radius ~180 m):
 * - Flat weathered coastal meadow & sandy-dirt touchdown clearing at y = -0.04 around (0, 0)
 * - Gentle muted olive hills framing the perimeter
 * - Smooth sandy beach rim sloping gracefully down beneath the coastal ocean
 */
function createLandingPlateauMesh(material: THREE.MeshStandardMaterial): THREE.Mesh {
  const geo = new THREE.PlaneGeometry(400, 400, 44, 44);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);

  const clearingCol = new THREE.Color(0x9b8c6e);
  const meadowCol = new THREE.Color(0x636e48);
  const hillCol = new THREE.Color(0x465437);
  const ridgeCol = new THREE.Color(0x6c685a);
  const sandCol = new THREE.Color(0xc5b28e);
  const tmpCol = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const r = Math.hypot(x, z);
    const ang = Math.atan2(z, x);

    // Organic coastal outline (~180 m nominal radius)
    const outlineMod =
      1.0 +
      0.09 * Math.sin(ang * 2 + 0.7) +
      0.06 * Math.cos(ang * 3 - 1.1) +
      0.04 * Math.sin(ang * 5 + 0.4);
    const nr = r / (180 * outlineMod);

    let y: number;
    if (nr < 0.20) {
      // Completely level central touchdown clearing (r <= ~36 m)
      y = -0.04;
    } else if (nr < 0.78) {
      // Gentle coastal meadow transitioning into rolling muted olive hills on the outer rim
      const hillRing = smoothstep(0.22, 0.52, nr) * (1 - smoothstep(0.60, 0.80, nr));
      // Leave an inviting lower coastal view to the SE while framing W/N/E with soft hills
      const viewGap = 0.42 + 0.58 * (0.5 - 0.5 * Math.sin(ang - 0.65));
      const ridgeWave =
        0.55 +
        0.30 * Math.sin(ang * 3 + 1.2) +
        0.15 * Math.cos(x * 0.045 - z * 0.038);
      const hillH = hillRing * viewGap * ridgeWave * 14.5;
      const meadowUndul = smoothstep(0.20, 0.36, nr) * (Math.sin(x * 0.03) * Math.cos(z * 0.03) * 0.45);
      y = -0.04 + hillH + meadowUndul;
    } else if (nr < 1.05) {
      // Smooth sandy beach rim sloping gently down from meadow level into the ocean (-3.2 m)
      const beachT = smoothstep(0.76, 1.04, nr);
      y = THREE.MathUtils.lerp(-0.04, -4.4, beachT);
    } else {
      y = -4.6;
    }

    pos.setY(i, y);

    if (nr < 0.19) {
      // Weathered sandy-dirt & coastal grass touchdown clearing
      const dirtMix = 1 - smoothstep(0.08, 0.19, nr);
      tmpCol.copy(meadowCol).lerp(clearingCol, dirtMix * 0.78);
    } else if (y < -0.55) {
      const sandT = smoothstep(-0.55, -2.4, y);
      tmpCol.copy(meadowCol).lerp(sandCol, sandT);
    } else if (y < 5.5) {
      const hillT = smoothstep(0.4, 5.5, y);
      tmpCol.copy(meadowCol).lerp(hillCol, hillT);
    } else {
      const ridgeT = smoothstep(5.5, 13.5, y);
      tmpCol.copy(hillCol).lerp(ridgeCol, ridgeT * 0.45);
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
 * Dual-Pass Planetary Earth (1 unit = 1 km, smooth R = 1,150 km visual globe) +
 * Local 1:1m Manila Bay Spaceport & Dual Water/Land Touchdown Environment.
 *
 * Pass 1 (`planetScene`): Rendered with `planetCamera` (1 unit = 1 km) showing the
 *   high-tessellation matte satellite Earth globe aligned directly under Manila Bay
 *   (14.5995°N, 120.9842°E) with Philippines, Taiwan, Korea, and Japan clearly visible,
 *   subtle orbital cloud wisps, a single whisper-thin blue atmospheric limb, calm
 *   glare-free sky-to-space dome, and crisp twinkling starfield.
 * Pass 2 (`root` in main scene): Local 1:1m offshore Manila Bay launchpad island,
 *   gunmetal steel gantry tower, Corregidor/Bataan/Cavite coastal landmarks,
 *   calm marine coastal ocean, sunlit coastal island landing plateau (for land
 *   touchdowns), and troposphere clouds — all smoothly fading before orbital view.
 */
export class SpaceEnvironment {
  public readonly planetScene = new THREE.Scene();
  public readonly root = new THREE.Group();

  // Pass 1: Planetary scene objects (1 unit = 1 km)
  private planetSunLight: THREE.DirectionalLight;

  private skyUniforms: {
    uTopColor: { value: THREE.Color };
    uMidColor: { value: THREE.Color };
    uHorizonColor: { value: THREE.Color };
    uBottomColor: { value: THREE.Color };
  };
  private skyMesh: THREE.Mesh;
  private starPoints: THREE.Points;
  private starMat: THREE.PointsMaterial;

  private earthOrbitPivot = new THREE.Group();
  private earthBodyGroup = new THREE.Group();
  private earthTextures: EarthHemisphereTextures;
  private earthWestMesh: THREE.Mesh;
  private earthEastMesh: THREE.Mesh;
  private globalCloudsTex: THREE.Texture;
  private globalCloudsMesh: THREE.Mesh;
  private globalCloudsMat: THREE.MeshStandardMaterial;
  private atmoRimMesh: THREE.Mesh;
  private atmoRimMat: THREE.ShaderMaterial;

  // Base orientation quaternions (Manila at +Y, ENE launch azimuth along +X) for exact isLandBeneath sync
  private readonly earthBaseQuat = new THREE.Quaternion();
  private readonly earthBaseInvQuat = new THREE.Quaternion();
  private readonly tmpSubPoint = new THREE.Vector3();

  // Pass 2: Local 1:1m Manila Bay Spaceport & Landing Terrain objects
  private launchSiteGroup = new THREE.Group();
  private islandGroup = new THREE.Group();
  private archipelagoGroup = new THREE.Group();
  private landingLandGroup = new THREE.Group();
  private umbilicalArmPivot = new THREE.Group();
  private lowerUmbilicalPivot = new THREE.Group();

  private localFadeMaterials: FadeMaterialEntry[] = [];
  private lastTerrainFadeMode: 'solid' | 'fading' = 'solid';

  private coastalOceanMesh: THREE.Mesh;
  private coastalOceanMat: THREE.MeshStandardMaterial;
  private coastalOceanTex: THREE.CanvasTexture;
  private concreteTex!: THREE.CanvasTexture;
  private scrubTex: THREE.CanvasTexture;

  private cloudGroup = new THREE.Group();
  private localCloudMat!: THREE.SpriteMaterial;
  private cloudItems: Array<{
    sprite: THREE.Sprite;
    baseX: number;
    baseY: number;
    baseZ: number;
    driftSpeed: number;
  }> = [];

  // Calm, glare-free sky palette transitioning cleanly to pure deep black space (#02040a) by 35 km
  private readonly dayTop = new THREE.Color(0x2a4b73);
  private readonly dayMid = new THREE.Color(0x557ba4);
  private readonly dayHorizon = new THREE.Color(0x94afc7);
  private readonly dayBottom = new THREE.Color(0x16334f);

  private readonly stratTop = new THREE.Color(0x050b18);
  private readonly stratMid = new THREE.Color(0x0c1b34);
  private readonly stratHorizon = new THREE.Color(0x1f3654);
  private readonly stratBottom = new THREE.Color(0x050e1c);

  private readonly spaceBlack = new THREE.Color(0x02040a);

  private landingCoastBlend = 0;
  private landingSurface: 'water' | 'land' = 'water';

  constructor() {
    // =========================================================================
    // PASS 1: PLANETARY SCENE (1 unit = 1 km, R = 1,150 km Smooth Curved Earth)
    // =========================================================================

    // 1A. Crisp, balanced, glare-free orbital daylight over Western Pacific / East Asia
    this.planetSunLight = new THREE.DirectionalLight(0xfffaf2, 2.75);
    this.planetSunLight.position.set(70, 145, 50);
    this.planetScene.add(this.planetSunLight);

    const planetHemi = new THREE.HemisphereLight(0xb8d4f2, 0x1a2840, 0.72);
    this.planetScene.add(planetHemi);

    const planetAmbient = new THREE.AmbientLight(0x9ab4d2, 0.36);
    this.planetScene.add(planetAmbient);

    // 1B. Clean, glare-free sky-to-space atmosphere dome (radius 85,000 km in planetScene)
    // Transitions cleanly to pure deep black space (#02040a) by 35 km with zero sun glare bands.
    this.skyUniforms = {
      uTopColor: { value: this.dayTop.clone() },
      uMidColor: { value: this.dayMid.clone() },
      uHorizonColor: { value: this.dayHorizon.clone() },
      uBottomColor: { value: this.dayBottom.clone() },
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
        varying vec3 vWorldDir;

        void main() {
          vec3 dir = normalize(vWorldDir);
          float h = dir.y;
          vec3 col;
          if (h >= 0.0) {
            float t1 = smoothstep(0.0, 0.26, h);
            float t2 = pow(clamp((h - 0.08) / 0.92, 0.0, 1.0), 0.72);
            col = mix(uHorizonColor, uMidColor, t1);
            col = mix(col, uTopColor, t2);
          } else {
            float t = pow(clamp(-h, 0.0, 1.0), 0.50);
            col = mix(uHorizonColor * 0.86, uBottomColor, t);
          }
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });

    this.skyMesh = new THREE.Mesh(new THREE.SphereGeometry(85_000, 32, 20), skyMat);
    this.planetScene.add(this.skyMesh);

    // 1C. Crisp twinkling starfield (radius 70,000 km in planetScene, fades in 12 km -> 34 km)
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

    // 1D. True 8K (8192x4096 combined) dual-hemisphere NASA Blue Marble Satellite Earth
    // + matching hemisphere topography normal maps (glare-free matte, <= 4096 per GPU texture).
    // West: phiStart = 0, phiLength = PI -> u = 0..1 maps lon = -180..0
    // East: phiStart = PI, phiLength = PI -> u = 0..1 maps lon = 0..+180
    this.earthTextures = createEarthHemisphereTextures();

    const earthWestGeo = new THREE.SphereGeometry(R_PLANET_KM, 128, 160, 0, Math.PI);
    const earthWestMat = new THREE.MeshStandardMaterial({
      map: this.earthTextures.westMap,
      normalMap: this.earthTextures.westNormal,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughness: 0.90,
      metalness: 0.0,
      fog: false,
    });
    this.earthWestMesh = new THREE.Mesh(earthWestGeo, earthWestMat);
    this.earthBodyGroup.add(this.earthWestMesh);

    const earthEastGeo = new THREE.SphereGeometry(R_PLANET_KM, 128, 160, Math.PI, Math.PI);
    const earthEastMat = new THREE.MeshStandardMaterial({
      map: this.earthTextures.eastMap,
      normalMap: this.earthTextures.eastNormal,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughness: 0.90,
      metalness: 0.0,
      fog: false,
    });
    this.earthEastMesh = new THREE.Mesh(earthEastGeo, earthEastMat);
    this.earthBodyGroup.add(this.earthEastMesh);

    // 1E. Subtle Global Cloud Wisps (very low max opacity 0.18 above 35 km so islands stay crisp)
    const cloudGeo = new THREE.SphereGeometry(R_CLOUDS_KM, 72, 48);
    this.globalCloudsTex = createGlobalCloudsTexture();
    this.globalCloudsMat = new THREE.MeshStandardMaterial({
      map: this.globalCloudsTex,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      roughness: 0.96,
      metalness: 0.0,
      fog: false,
    });
    this.globalCloudsMesh = new THREE.Mesh(cloudGeo, this.globalCloudsMat);
    this.globalCloudsMesh.visible = false;
    this.earthBodyGroup.add(this.globalCloudsMesh);

    // Align Manila (14.5995°N, 120.9842°E) to (0, +R_PLANET_KM, 0) and yaw by -24° around +Y
    // so world +X tracks ENE from Manila past Northern Luzon, Taiwan, Korea, and Japan.
    const manilaAlignQuat = computeManilaAlignmentQuaternion(MANILA_LAT_DEG, MANILA_LON_DEG);
    const azimuthYawQuat = new THREE.Quaternion().setFromAxisAngle(
      new THREE.Vector3(0, 1, 0),
      -ORBIT_INCLINATION_RAD
    );
    this.earthBaseQuat.copy(azimuthYawQuat).multiply(manilaAlignQuat);
    this.earthBaseInvQuat.copy(this.earthBaseQuat).invert();
    this.earthBodyGroup.quaternion.copy(this.earthBaseQuat);
    this.earthOrbitPivot.add(this.earthBodyGroup);

    // 1F. Single ultra-clean thin blue atmospheric limb (R = 1.022 * R_PLANET_KM, ~25 km thick)
    // Shown ONLY once the camera is strictly outside the rim shell so you never sit inside it.
    this.atmoRimMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      fog: false,
      side: THREE.BackSide,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uSunDir: { value: SUN_DIRECTION.clone() },
        uOpacity: { value: 0.0 },
        uHorizonMu: { value: ATMO_RIM_HORIZON_MU },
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
        uniform float uHorizonMu;
        varying vec3 vWorldNormal;
        varying vec3 vWorldPos;

        void main() {
          vec3 N = normalize(vWorldNormal);
          vec3 V = normalize(cameraPosition - vWorldPos);
          vec3 L = normalize(uSunDir);

          // On BackSide of thin 1.022*R rim (viewed strictly from outside):
          // mu = 0 at outer vacuum edge -> uHorizonMu (~0.2064) tangent to Earth's curved limb.
          float mu = max(0.0, -dot(N, V));
          float rim = clamp(mu / uHorizonMu, 0.0, 1.0);
          float glow = pow(rim, 3.0) * smoothstep(0.0, 0.12, rim);

          float sunElev = dot(N, L);
          float dayLit = 0.24 + 0.76 * smoothstep(-0.28, 0.32, sunElev);

          vec3 atmoBlue = vec3(0.32, 0.64, 0.98);
          float alpha = glow * uOpacity * dayLit;
          gl_FragColor = vec4(atmoBlue * alpha, alpha);
        }
      `,
    });
    this.atmoRimMesh = new THREE.Mesh(
      new THREE.SphereGeometry(R_ATMO_RIM_KM, 192, 128),
      this.atmoRimMat
    );
    this.atmoRimMesh.visible = false;
    this.earthOrbitPivot.add(this.atmoRimMesh);

    this.earthOrbitPivot.position.set(0, -R_PLANET_KM - 0.003, 0);
    this.planetScene.add(this.earthOrbitPivot);

    // =========================================================================
    // PASS 2: LOCAL 1:1 METER MANILA BAY SPACEPORT & LANDING TERRAIN (`this.root`)
    // =========================================================================

    // 2A. Calm, glare-free marine navy-slate coastal ocean (24 km radially feathered)
    this.coastalOceanTex = createOceanWaveTexture();
    const oceanGeo = new THREE.PlaneGeometry(24_000, 24_000, 36, 36);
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
      color: 0x173f5e,
      roughness: 0.62,
      metalness: 0.08,
      transparent: true,
      opacity: 0.96,
      depthWrite: true,
    });
    this.coastalOceanMesh = new THREE.Mesh(oceanGeo, this.coastalOceanMat);
    this.coastalOceanMesh.position.y = -3.0;
    this.coastalOceanMesh.receiveShadow = true;
    this.root.add(this.coastalOceanMesh);

    // 2B. Offshore Manila Bay Launchpad Island + Corregidor / Bataan / Cavite Landmarks
    this.scrubTex = createCoastalScrubTexture();
    this.buildLaunchpadIsland(this.scrubTex);
    this.buildManilaBayArchipelago(this.scrubTex);
    this.launchSiteGroup.add(this.islandGroup);
    this.launchSiteGroup.add(this.archipelagoGroup);
    this.root.add(this.launchSiteGroup);

    // 2C. Sunlit Coastal Island Landing Plateau (for land touchdown mode)
    this.buildLandingLandTerrain(this.scrubTex);
    this.landingLandGroup.visible = false;
    this.root.add(this.landingLandGroup);

    // 2D. Local Troposphere Cloud Sprites (1.2 km -> 9.5 km)
    this.buildLocalClouds();
    this.root.add(this.cloudGroup);
  }

  /**
   * Upgrades texture anisotropic filtering to the GPU's full supported maximum
   * (typically 16x) so grazing-angle coastlines and pad concrete stay razor-sharp.
   */
  public setMaxAnisotropy(anisotropy: number): void {
    const aniso = Math.max(1, anisotropy);
    const textures: THREE.Texture[] = [
      this.earthTextures.westMap,
      this.earthTextures.eastMap,
      this.earthTextures.westNormal,
      this.earthTextures.eastNormal,
      this.globalCloudsTex,
      this.concreteTex,
      this.coastalOceanTex,
      this.scrubTex,
    ];
    for (const tex of textures) {
      tex.anisotropy = aniso;
      tex.needsUpdate = true;
    }
  }

  /**
   * Selects whether the descent & touchdown environment presents open ocean ('water')
   * or a sunlit coastal island landing plateau ('land').
   */
  public setLandingSurface(surface: 'water' | 'land'): void {
    this.landingSurface = surface;
  }

  /**
   * Computes the exact geographic (lat, lon) directly beneath the spacecraft at `downrangeMeters`
   * using the identical orbital rotation applied to the Earth globe, and queries `isLandAt(lat, lon)`.
   */
  public isLandBeneath(downrangeMeters: number): boolean {
    const orbitAngle = downrangeMeters / R_EARTH_ORBIT_M;
    // Inverse of earthOrbitPivot.rotation.z (+orbitAngle) applied to world up (0, 1, 0):
    // R_z(-orbitAngle) * (0, 1, 0) = (+sin(orbitAngle), +cos(orbitAngle), 0)
    this.tmpSubPoint.set(Math.sin(orbitAngle), Math.cos(orbitAngle), 0);
    // Transform into unrotated SphereGeometry local coordinates via inverse base alignment
    this.tmpSubPoint.applyQuaternion(this.earthBaseInvQuat).normalize();

    const latDeg = THREE.MathUtils.radToDeg(
      Math.asin(THREE.MathUtils.clamp(this.tmpSubPoint.y, -1, 1))
    );
    const lonDeg = THREE.MathUtils.radToDeg(
      Math.atan2(-this.tmpSubPoint.z, this.tmpSubPoint.x)
    );
    return isLandAt(latDeg, lonDeg);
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
    planetCamera.near = 0.5;
    planetCamera.far = 120_000;
    planetCamera.position.set(
      mainCamera.position.x / 1000,
      mainCamera.position.y / 1000,
      mainCamera.position.z / 1000
    );
    planetCamera.updateProjectionMatrix();
  }

  private trueEarthDropMeters(x: number, z: number): number {
    return (x * x + z * z) / (2 * R_EARTH_ORBIT_M);
  }

  private registerFadeMaterial(mat: THREE.MeshStandardMaterial): THREE.MeshStandardMaterial {
    this.localFadeMaterials.push({
      mat,
      baseOpacity: mat.opacity,
      baseTransparent: mat.transparent,
      baseDepthWrite: mat.depthWrite,
    });
    return mat;
  }

  private applyLocalTerrainFade(visFactor: number): void {
    const mode: 'solid' | 'fading' = visFactor >= 0.995 ? 'solid' : 'fading';
    const modeChanged = mode !== this.lastTerrainFadeMode;
    this.lastTerrainFadeMode = mode;

    for (const entry of this.localFadeMaterials) {
      if (mode === 'solid') {
        if (modeChanged && entry.mat.transparent !== entry.baseTransparent) {
          entry.mat.transparent = entry.baseTransparent;
          entry.mat.needsUpdate = true;
        }
        entry.mat.depthWrite = entry.baseDepthWrite;
        entry.mat.opacity = entry.baseOpacity;
      } else {
        if (modeChanged && !entry.mat.transparent) {
          entry.mat.transparent = true;
          entry.mat.needsUpdate = true;
        }
        entry.mat.depthWrite = false;
        entry.mat.opacity = entry.baseOpacity * visFactor;
      }
    }
  }

  private buildLandingLandTerrain(scrubTex: THREE.CanvasTexture): void {
    const shoalMat = this.registerFadeMaterial(
      new THREE.MeshStandardMaterial({
        color: 0x2c5c70,
        roughness: 0.58,
        metalness: 0.06,
        transparent: true,
        opacity: 0.42,
      })
    );
    const plateauMat = this.registerFadeMaterial(
      new THREE.MeshStandardMaterial({
        map: scrubTex,
        vertexColors: true,
        roughness: 0.95,
        metalness: 0.0,
      })
    );
    const clearingMat = this.registerFadeMaterial(
      new THREE.MeshStandardMaterial({
        color: 0xb09f80,
        roughness: 0.96,
        metalness: 0.0,
      })
    );
    const bushMat = this.registerFadeMaterial(
      new THREE.MeshStandardMaterial({
        color: 0x425033,
        roughness: 0.96,
        metalness: 0.0,
      })
    );
    const boulderMat = this.registerFadeMaterial(
      new THREE.MeshStandardMaterial({
        color: 0x6b675e,
        roughness: 0.94,
        metalness: 0.02,
      })
    );

    // Subtle shallow coastal shoal apron beneath the sandy shoreline
    const shoal = new THREE.Mesh(new THREE.CylinderGeometry(188, 236, 0.45, 64), shoalMat);
    shoal.position.set(0, -3.45, 0);
    this.landingLandGroup.add(shoal);

    // Sculpted ~180 m coastal island plateau with flat central clearing and muted olive hills
    const plateau = createLandingPlateauMesh(plateauMat);
    this.landingLandGroup.add(plateau);

    // Flat compacted sandy-dirt touchdown clearing disk directly under (0, 0, 0)
    const clearingGeo = new THREE.CircleGeometry(21, 64);
    clearingGeo.rotateX(-Math.PI / 2);
    const clearing = new THREE.Mesh(clearingGeo, clearingMat);
    clearing.position.set(0, -0.025, 0);
    clearing.receiveShadow = true;
    this.landingLandGroup.add(clearing);

    // Grounded coastal scrub bushes around the outer meadow (strictly outside r > 36 m)
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * Math.PI * 2 + seeded(i * 13 + 3) * 0.25;
      const dist = 38 + seeded(i * 13 + 5) * 44;
      const bush = new THREE.Mesh(
        new THREE.DodecahedronGeometry(1.5 + seeded(i * 13 + 7) * 1.1, 1),
        bushMat
      );
      bush.position.set(Math.cos(a) * dist, 0.45 + seeded(i * 13 + 9) * 0.8, Math.sin(a) * dist);
      bush.scale.set(2.1, 0.55, 1.6);
      bush.rotation.y = seeded(i * 13 + 11) * Math.PI;
      bush.receiveShadow = true;
      this.landingLandGroup.add(bush);
    }

    // Scattered weathered coastal boulders near the perimeter hills
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 + 0.35 + seeded(i * 19) * 0.3;
      const dist = 52 + seeded(i * 19 + 2) * 42;
      const rock = new THREE.Mesh(
        new THREE.DodecahedronGeometry(1.3 + seeded(i * 19 + 4) * 1.2, 0),
        boulderMat
      );
      rock.position.set(Math.cos(a) * dist, 0.65, Math.sin(a) * dist);
      rock.scale.set(1.5, 0.75, 1.2);
      rock.rotation.set(seeded(i * 3) * 0.4, seeded(i * 7) * Math.PI, seeded(i * 5) * 0.3);
      rock.receiveShadow = true;
      this.landingLandGroup.add(rock);
    }
  }

  private buildLaunchpadIsland(scrubTex: THREE.CanvasTexture): void {
    this.concreteTex = createWeatheredConcreteTexture();

    const sandMat = this.registerFadeMaterial(
      new THREE.MeshStandardMaterial({ color: 0xbba889, roughness: 0.94, metalness: 0.0 })
    );
    const scrubMat = this.registerFadeMaterial(
      new THREE.MeshStandardMaterial({ map: scrubTex, roughness: 0.94, metalness: 0.0 })
    );
    const concreteMat = this.registerFadeMaterial(
      new THREE.MeshStandardMaterial({ map: this.concreteTex, roughness: 0.88, metalness: 0.05 })
    );
    const darkConcreteMat = this.registerFadeMaterial(
      new THREE.MeshStandardMaterial({ color: 0x343330, roughness: 0.92, metalness: 0.08 })
    );
    const shoalMat = this.registerFadeMaterial(
      new THREE.MeshStandardMaterial({
        color: 0x326576,
        roughness: 0.56,
        metalness: 0.08,
        transparent: true,
        opacity: 0.46,
      })
    );

    const gunmetalSteelMat = this.registerFadeMaterial(
      new THREE.MeshStandardMaterial({
        color: 0x3f444c,
        roughness: 0.48,
        metalness: 0.72,
      })
    );
    const weatheredSteelMat = this.registerFadeMaterial(
      new THREE.MeshStandardMaterial({
        color: 0x5c626a,
        roughness: 0.52,
        metalness: 0.64,
      })
    );
    const pipeSteelMat = this.registerFadeMaterial(
      new THREE.MeshStandardMaterial({
        color: 0x8d9298,
        roughness: 0.42,
        metalness: 0.76,
      })
    );
    const industrialOchreMat = this.registerFadeMaterial(
      new THREE.MeshStandardMaterial({
        color: 0xa6822b,
        roughness: 0.58,
        metalness: 0.24,
      })
    );

    // Shallow Manila Bay shoal shelf around offshore launch island
    const shoal = new THREE.Mesh(new THREE.CylinderGeometry(124, 174, 0.5, 64), shoalMat);
    shoal.position.set(6, -3.22, -4);
    this.islandGroup.add(shoal);

    // Coastal sandy beach rim
    const beach = new THREE.Mesh(new THREE.CylinderGeometry(84, 138, 2.8, 64), sandMat);
    beach.position.set(6, -3.5, -4);
    beach.receiveShadow = true;
    this.islandGroup.add(beach);

    // Muted olive coastal scrub plateau
    const terrain = new THREE.Mesh(new THREE.CylinderGeometry(70, 86, 1.9, 64), scrubMat);
    terrain.position.set(5, -2.1, -3);
    terrain.receiveShadow = true;
    this.islandGroup.add(terrain);

    // Wide weathered concrete launch apron
    const apron = new THREE.Mesh(new THREE.CylinderGeometry(28, 32, 1.3, 64), concreteMat);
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

    const mountRing = new THREE.Mesh(new THREE.TorusGeometry(2.55, 0.3, 16, 64), weatheredSteelMat);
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
    const bushMat = this.registerFadeMaterial(
      new THREE.MeshStandardMaterial({ color: 0x3b462e, roughness: 0.96, metalness: 0.0 })
    );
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
    const islandTerrainMat = this.registerFadeMaterial(
      new THREE.MeshStandardMaterial({
        map: scrubTex,
        vertexColors: true,
        roughness: 0.95,
        metalness: 0.0,
      })
    );
    const shoalMat = this.registerFadeMaterial(
      new THREE.MeshStandardMaterial({
        color: 0x306375,
        roughness: 0.56,
        metalness: 0.08,
        transparent: true,
        opacity: 0.42,
      })
    );
    const rockMat = this.registerFadeMaterial(
      new THREE.MeshStandardMaterial({ color: 0x5c5a54, roughness: 0.92, metalness: 0.04 })
    );
    const domeMat = this.registerFadeMaterial(
      new THREE.MeshStandardMaterial({ color: 0xd8d5ce, roughness: 0.52, metalness: 0.12 })
    );
    const hangarMat = this.registerFadeMaterial(
      new THREE.MeshStandardMaterial({ color: 0x6c7178, roughness: 0.64, metalness: 0.28 })
    );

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
      const shoalGeo = new THREE.CylinderGeometry(1.06, 1.24, 0.35, 32);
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

        const domeBase = new THREE.Mesh(new THREE.CylinderGeometry(6.2, 7.2, 5.2, 32), rockMat);
        domeBase.position.set(16, 4.8, -8);
        grp.add(domeBase);

        const radarDome = new THREE.Mesh(new THREE.SphereGeometry(7.0, 32, 24), domeMat);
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
      color: 0xf4f6f8,
      transparent: true,
      opacity: 0.56,
      depthWrite: false,
    });

    // Soft daylight troposphere cloud sprites from 1.2 km to 9.2 km altitude
    const count = 42;
    for (let i = 0; i < count; i++) {
      const sprite = new THREE.Sprite(this.localCloudMat);
      const angle = (i / count) * Math.PI * 2 + seeded(i * 7) * 0.48;
      const radius = 340 + (i % 7) * 460;
      const baseX = Math.cos(angle) * radius;
      const baseZ = Math.sin(angle) * radius;
      const baseY = 1_200 + (i / (count - 1)) * 8_000;
      const scaleW = 240 + (i % 5) * 140;
      const scaleH = scaleW * 0.34;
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
    const altKm = altitudeMeters / 1000;

    // 1. Retracting umbilical arms on launch tower
    const smoothOpen = umbilicalOpenProgress * umbilicalOpenProgress * (3 - 2 * umbilicalOpenProgress);
    this.umbilicalArmPivot.rotation.y = smoothOpen * 1.32;
    this.lowerUmbilicalPivot.rotation.y = smoothOpen * 1.25;

    // 2. Calm coastal sky -> deep stratosphere -> pure black space (#02040a) by 35 km
    const tStrat = smoothstep(0, 18_000, altitudeMeters);
    const tSpace = smoothstep(14_000, 35_000, altitudeMeters);

    this.skyUniforms.uTopColor.value
      .copy(this.dayTop)
      .lerp(this.stratTop, tStrat)
      .lerp(this.spaceBlack, tSpace);
    this.skyUniforms.uMidColor.value
      .copy(this.dayMid)
      .lerp(this.stratMid, tStrat)
      .lerp(this.spaceBlack, tSpace);
    this.skyUniforms.uHorizonColor.value
      .copy(this.dayHorizon)
      .lerp(this.stratHorizon, tStrat)
      .lerp(this.spaceBlack, tSpace);
    this.skyUniforms.uBottomColor.value
      .copy(this.dayBottom)
      .lerp(this.stratBottom, tStrat)
      .lerp(this.spaceBlack, tSpace);

    // 3. Crisp twinkling starfield fades smoothly in from 12 km -> 34 km
    const starVis = smoothstep(12_000, 34_000, altitudeMeters);
    this.starMat.opacity = starVis * (0.92 + 0.08 * Math.sin(timeSec * 2.1));
    this.starPoints.visible = starVis > 0.01;
    this.starPoints.rotation.y = timeSec * 0.0012;

    // 4. Pass 1: Smooth curved Earth globe (R = 1,150 km), subtle orbital clouds & thin blue rim
    const isReturning =
      phase === 'REENTRY_DESCENT' || phase === 'CHUTE_DESCENT' || phase === 'LANDED';
    const targetWaterLandingBlend = isReturning && this.landingSurface === 'water' ? 1 : 0;
    if (phase === 'PAD_IDLE') {
      this.landingCoastBlend = 0;
    } else {
      this.landingCoastBlend +=
        (targetWaterLandingBlend - this.landingCoastBlend) * Math.min(1, dt * 2.4);
    }

    const waterOffsetMeters = THREE.MathUtils.lerp(-3.0, -0.35, this.landingCoastBlend);

    // Smooth visual altitude mapping so Philippines, Taiwan, Korea, and Japan sweep cleanly
    // into view across a smooth curved globe from 30 km through 220 km orbit.
    const planetAltKm = altKm < 8 ? altKm : 8 + (altKm - 8) * 1.45;
    this.earthOrbitPivot.position.set(0, -R_PLANET_KM - planetAltKm - 0.003, 0);

    // True great-circle orbital progression around Earth's globe (synced with isLandBeneath)
    this.earthOrbitPivot.rotation.z = downrangeMeters / R_EARTH_ORBIT_M;

    // Very subtle orbital cloud wisps (max 0.18 above 35 km so islands stay razor-clear)
    this.globalCloudsMesh.rotation.y = timeSec * 0.00016;
    const globalCloudAlpha = smoothstep(35_000, 85_000, altitudeMeters);
    this.globalCloudsMat.opacity = globalCloudAlpha * 0.18;
    this.globalCloudsMesh.visible = globalCloudAlpha > 0.01;

    // Single whisper-thin blue atmospheric limb strictly outside the rim shell (zero sky bands!)
    const strictlyOutsideRim =
      altitudeMeters > 10_000 && planetAltKm > ATMO_RIM_THICKNESS_KM + 2.0;
    const rimAlpha = strictlyOutsideRim ? smoothstep(22_000, 65_000, altitudeMeters) : 0;
    this.atmoRimMesh.visible = rimAlpha > 0.005;
    if (this.atmoRimMesh.visible) {
      this.atmoRimMat.uniforms.uOpacity.value = rimAlpha * 0.38;
    }

    // 5. Pass 2: Calm coastal ocean fades smoothly out between 3.5 km and 11 km (zero cutoff snap)
    const oceanVisFactor = 1 - smoothstep(3_500, 11_000, altitudeMeters);
    this.coastalOceanMesh.visible = oceanVisFactor > 0.005;
    if (this.coastalOceanMesh.visible) {
      this.coastalOceanMat.opacity = 0.96 * oceanVisFactor;
      this.coastalOceanMat.depthWrite = oceanVisFactor > 0.85;
      this.coastalOceanMesh.position.y = waterOffsetMeters - altitudeMeters;
      const downrangeUvOffset = (downrangeMeters / 24_000) * 64;
      this.coastalOceanTex.offset.set(
        downrangeUvOffset + timeSec * 0.010,
        timeSec * 0.006
      );
    }

    // 6. Pass 2: Local Manila Bay spaceport & water/land touchdown terrain (fades smoothly 3.5 km -> 10.5 km)
    const localTerrainVis = 1 - smoothstep(3_500, 10_500, altitudeMeters);
    const localTerrainVisible = localTerrainVis > 0.005;
    if (localTerrainVisible) {
      this.applyLocalTerrainFade(localTerrainVis);
    }

    if (!isReturning) {
      this.islandGroup.visible = true;
      this.landingLandGroup.visible = false;
      this.launchSiteGroup.position.set(-downrangeMeters, -altitudeMeters, 0);
      this.launchSiteGroup.visible = localTerrainVisible && Math.abs(downrangeMeters) < 45_000;
    } else {
      this.islandGroup.visible = false;
      this.launchSiteGroup.position.set(220, -altitudeMeters, 80);
      this.launchSiteGroup.visible = localTerrainVisible;

      if (this.landingSurface === 'land') {
        this.landingLandGroup.position.set(0, -altitudeMeters, 0);
        this.landingLandGroup.visible = localTerrainVisible;
      } else {
        this.landingLandGroup.visible = false;
      }
    }

    // 7. Pass 2: Local troposphere clouds (1.2 km -> 9.2 km), fading smoothly out by 13 km
    const localCloudFade = 1 - smoothstep(8_000, 13_000, altitudeMeters);
    this.cloudGroup.visible = localCloudFade > 0.01;
    if (this.cloudGroup.visible) {
      this.localCloudMat.opacity = 0.56 * localCloudFade;
      const wrapSpan = 6_400;
      const halfSpan = wrapSpan * 0.5;
      for (const item of this.cloudItems) {
        const rawX = item.baseX - downrangeMeters - timeSec * item.driftSpeed;
        const wrappedX = ((((rawX + halfSpan) % wrapSpan) + wrapSpan) % wrapSpan) - halfSpan;
        item.sprite.position.set(wrappedX, item.baseY - altitudeMeters, item.baseZ);
      }
    }
  }
}
