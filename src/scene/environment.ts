import * as THREE from 'three';
import type { FlightPhase } from '../core/stateMachine';
import {
  ATMOSPHERE_GLSL_INCLUDE,
  AtmosphereSystem,
  R_EARTH_TRUE_KM,
} from './atmosphere';
import {
  createEarthTextureBundle,
  createGlobalCloudsTexture,
  isLandAt,
  type EarthTextureBundle,
} from './earthMap';
import { createEarthHemisphereMaterial } from './earthShader';
import { CoastalOcean } from './oceanShader';
import { SHARED_SUN_DIRECTION } from './studio';

// True planetary scale in Pass 1 (1 planet unit = 1 km) for 1:1 lockstep with Pass 2
const R_PLANET_KM = R_EARTH_TRUE_KM; // 6371.0 km
const R_CLOUD_L2_KM = R_PLANET_KM + 4.5; // Regional stratocumulus shell (5–42 km)
const R_CLOUD_L3_KM = R_PLANET_KM + 11.0; // Global orbital satellite cloud shell (20–220 km)
const R_EARTH_ORBIT_M = R_EARTH_TRUE_KM * 1_000;

// Manila Bay Spaceport coordinates (Manila, Philippines)
const MANILA_LAT_DEG = 14.5995;
const MANILA_LON_DEG = 120.9842;

// Gentle 24 deg North-of-East launch azimuth so ascent & orbit sweep cleanly past
// Northern Luzon, Taiwan, Korea, and Japan while world +X stays aligned with flight direction.
const ORBIT_INCLINATION_RAD = THREE.MathUtils.degToRad(24);

// Orbital view altitude ceiling (km) mapped smoothly from 220 km simulated orbit
// so Philippines, Taiwan, Korea, and Japan curve majestically beneath the blue limb.
const ORBIT_VISUAL_ALT_KM = 980.0;

function seeded(i: number): number {
  const x = Math.sin(i * 91.3 + 17.7) * 43758.5453;
  return x - Math.floor(x);
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = THREE.MathUtils.clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * C1-continuous altitude mapping for Pass 1 true-scale Earth (R = 6,371 km):
 * - 0 → 25 km: exact 1:1 km (zero scale discontinuity or slip against Pass 2)
 * - 25 → 220 km: smooth ease up to 1,350 km so 65 km shows Luzon + Taiwan and
 *   220 km orbit reveals Philippines, Taiwan, Korea, and Japan on a dramatic limb.
 */
function mapAltitudeToPlanetKm(altitudeMeters: number): number {
  const altKm = Math.max(0, altitudeMeters / 1_000);
  if (altKm <= 25.0) return altKm;
  if (altKm >= 220.0) return ORBIT_VISUAL_ALT_KM + (altKm - 220.0);

  const span = 220.0 - 25.0; // 195 km
  const u = (altKm - 25.0) / span;
  const s = u * u * (3 - 2 * u);
  // slope at u=0 is 195/195 = 1.0 (exact C1 match with 0..25 km linear segment)
  return 25.0 + span * u + (ORBIT_VISUAL_ALT_KM - 25.0 - span) * s;
}

/**
 * Computes the exact base quaternion rotating a Three.js SphereGeometry(R) so that
 * geographic (latDeg, lonDeg) lands directly at the world top surface (0, +R, 0)
 * with compass axes aligned to (+X = East, +Y = Up, -Z = North, +Z = South).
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
  tex.repeat.set(6, 6);
  tex.anisotropy = 4;
  return tex;
}

/**
 * Generates a crisp multi-lobe volumetric-look cumulus cloud puff texture.
 * Alpha encodes layered organic density (used for finite-difference normal shading
 * and silver-lining edge scattering inside the Layer 1 instanced billboard shader).
 */
function createCloudPuffTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  // Clustered cumulus silhouette: fuller, flatter base + sculpted rising turrets
  const lobes = [
    { x: 128, y: 148, r: 62, a: 0.56 },
    { x: 82, y: 158, r: 48, a: 0.48 },
    { x: 174, y: 156, r: 50, a: 0.48 },
    { x: 54, y: 164, r: 34, a: 0.36 },
    { x: 202, y: 164, r: 32, a: 0.34 },
    { x: 112, y: 118, r: 52, a: 0.54 },
    { x: 152, y: 122, r: 46, a: 0.50 },
    { x: 130, y: 92, r: 38, a: 0.46 },
    { x: 96, y: 108, r: 32, a: 0.38 },
    { x: 166, y: 112, r: 30, a: 0.36 },
  ];

  // Add subtle secondary edge wisps for crisp organic cumulus break-up
  for (let i = 0; i < 18; i++) {
    const t = (i / 18) * Math.PI * 2;
    const rad = 42 + seeded(i * 5 + 1) * 44;
    const cx = 128 + Math.cos(t) * rad * 1.15;
    const cy = 140 + Math.sin(t) * rad * 0.62;
    if (cy > 186) continue;
    lobes.push({
      x: cx,
      y: cy,
      r: 22 + seeded(i * 5 + 2) * 20,
      a: 0.22 + seeded(i * 5 + 3) * 0.14,
    });
  }

  for (const l of lobes) {
    const grad = ctx.createRadialGradient(l.x, l.y - l.r * 0.1, l.r * 0.08, l.x, l.y, l.r);
    grad.addColorStop(0, `rgba(255, 255, 255, ${l.a})`);
    grad.addColorStop(0.52, `rgba(246, 249, 252, ${l.a * 0.68})`);
    grad.addColorStop(0.82, `rgba(232, 238, 244, ${l.a * 0.22})`);
    grad.addColorStop(1, 'rgba(220, 228, 236, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(l.x, l.y, l.r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Gently soften the flat cumulus underside so puffs nestle seamlessly in a deck
  ctx.globalCompositeOperation = 'destination-in';
  const baseMask = ctx.createLinearGradient(0, 148, 0, 212);
  baseMask.addColorStop(0, 'rgba(255,255,255,1)');
  baseMask.addColorStop(0.65, 'rgba(255,255,255,0.65)');
  baseMask.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = baseMask;
  ctx.fillRect(0, 0, size, size);
  ctx.globalCompositeOperation = 'source-over';

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = 4;
  return tex;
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
 * muted olive coastal scrub slopes, and weathered volcanic ridges (always opaque).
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
  const wetSandCol = new THREE.Color(0x7c715c);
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
    const nz = (z - tailCurve * nx * nx * opts.rz * 0.35) / opts.rz;

    const ang = Math.atan2(nz, nx);
    const outlineMod =
      1.0 +
      0.16 * Math.sin(ang * 2 + s0) +
      0.11 * Math.cos(ang * 3 - s0 * 1.7) +
      0.06 * Math.sin(ang * 5 + s0 * 0.6);

    const radial = Math.hypot(nx, nz) / outlineMod;

    let y: number;
    if (radial >= 1.12) {
      y = -24.0;
    } else {
      const t = Math.max(0, 1 - radial / 1.09);
      const baseDome = Math.pow(t, 1.32);

      const ridge1 = Math.max(
        0,
        1 - Math.hypot((nx - biasX) * 1.15, (nz - biasZ) * 1.45)
      );
      const ridge2 =
        0.5 +
        0.5 *
          Math.sin(nx * 3.1 + s0 * 1.3) *
          Math.cos(nz * 2.8 - s0 * 0.9);
      const micro = 0.5 + 0.5 * Math.sin(nx * 7.4 - nz * 5.2 + s0 * 2.1);

      const ridgeElev =
        opts.peakHeight *
        Math.pow(t, 1.15) *
        (0.32 + 0.48 * ridge1 + 0.24 * ridge2 + 0.1 * micro);

      y = -3.4 + baseDome * 4.8 + ridgeElev;
      if (radial > 1.02) {
        y = THREE.MathUtils.lerp(y, -24.0, smoothstep(1.02, 1.12, radial));
      }
    }

    pos.setY(i, y);

    if (y < -0.5) {
      tmpCol.copy(wetSandCol).lerp(sandCol, smoothstep(-3.0, -0.5, y));
    } else if (y < 1.4) {
      tmpCol.copy(sandCol);
    } else if (y < 12) {
      const k = smoothstep(1.4, 12, y);
      tmpCol.copy(sandCol).lerp(scrubCol, k);
    } else {
      const k = smoothstep(12, Math.max(24, opts.peakHeight * 0.65), y);
      tmpCol.copy(scrubCol).lerp(forestCol, k);
      const rockK = smoothstep(
        Math.max(30, opts.peakHeight * 0.62),
        Math.max(48, opts.peakHeight * 0.95),
        y
      );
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

interface PeninsulaSample {
  y: number;
  penR: number;
  rPad: number;
  coveAngle: number;
}

function sampleLaunchPeninsula(x: number, z: number): PeninsulaSample {
  const rPad = Math.hypot(x, z);

  // Elongated irregular peninsula axis stretching from (+42, +8) out toward (-185, -105)
  const dx = x + 52;
  const dz = z + 32;
  const ca = Math.cos(0.48);
  const sa = Math.sin(0.48);
  const u = (dx * ca - dz * sa) / 145;
  const v = (dx * sa + dz * ca) / 102;
  const ang = Math.atan2(v, u);

  // Multi-harmonic organic coastline + indented sandy cove on south/southwest flank
  let outline =
    1.0 +
    0.16 * Math.sin(ang * 2 + 0.5) +
    0.13 * Math.cos(ang * 3 - 1.2) +
    0.08 * Math.sin(ang * 5 + 0.9) +
    0.05 * Math.cos(ang * 7 - 0.3);

  const coveAngle = Math.cos(ang - 1.78);
  outline -= Math.pow(Math.max(0, coveAngle), 4.0) * 0.28;

  const causewayAngle = Math.cos(ang + 0.16);
  outline += Math.pow(Math.max(0, causewayAngle), 7.0) * 0.16;

  const penR = Math.hypot(u, v) / outline;

  // Pad reclamation terrace: ensures rPad <= 32 m is flat solid land with smooth embankment
  const padMask = 1.0 - smoothstep(32.0, 56.0, rPad);
  const effectiveR = Math.min(penR, 0.72 + (1.0 - padMask) * 0.45);

  let y: number;
  if (effectiveR > 1.08 && padMask < 0.01) {
    y = -24.0;
  } else {
    const landT = Math.max(0, 1 - effectiveR / 1.04);
    const coastBase = -5.4 + Math.pow(landT, 0.85) * 4.25;
    const dropT = smoothstep(0.96, 1.08, effectiveR) * (1.0 - padMask);

    const nwBias = smoothstep(-20, -140, x) * smoothstep(20, -85, z);
    const ridgeWave =
      0.5 +
      0.3 * Math.sin(x * 0.032 + 0.8) * Math.cos(z * 0.038 - 0.4) +
      0.2 * Math.sin(x * 0.075 - z * 0.062);
    const headlandH = Math.pow(landT, 1.35) * (1.2 + nwBias * 8.5) * ridgeWave;

    y = coastBase + headlandH;
    y = THREE.MathUtils.lerp(y, -1.68, padMask);
    y = THREE.MathUtils.lerp(y, -24.0, dropT);

    // Gentle slope along the causeway abutment east toward (52, -10)
    const distCauseway = Math.hypot((x - 52) * 0.65, z + 10);
    const causewayShoulder = (1.0 - smoothstep(10, 30, distCauseway)) * 0.7;
    y = Math.max(y, THREE.MathUtils.lerp(y, -2.55, causewayShoulder));
  }

  return { y, penR, rPad, coveAngle };
}

/**
 * Generates an organic, irregular coastal Manila Bay launchpad peninsula
 * (replacing concentric bullseye cylinders):
 * - Flat reclaimed engineering shelf around (0, 0) at y = -1.68 m supporting the concrete pad apron
 * - Curved natural sandy cove on the SW/S bay shore and rocky riprap breakwater facing SE/E
 * - Sweeping tropical coastal scrub & low headland ridge extending NW/N behind the gantry tower
 */
function createLaunchPeninsulaMesh(material: THREE.MeshStandardMaterial): THREE.Mesh {
  const geo = new THREE.PlaneGeometry(480, 420, 96, 88);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);

  const wetSandCol = new THREE.Color(0x7c705a);
  const sandCol = new THREE.Color(0xc5b18f);
  const grassCol = new THREE.Color(0x5b6a42);
  const scrubCol = new THREE.Color(0x415132);
  const rockCol = new THREE.Color(0x5c5b53);
  const tmpCol = new THREE.Color();

  // Offset geometry center slightly NW so pad at (0,0) sits proudly on the seaward headland point
  const offX = -46;
  const offZ = -26;

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i) + offX;
    const z = pos.getZ(i) + offZ;
    pos.setX(i, x);
    pos.setZ(i, z);

    const { y, penR, rPad, coveAngle } = sampleLaunchPeninsula(x, z);
    pos.setY(i, y);

    // Elevation + slope-driven coastal vertex tinting
    const coveWarmth = Math.pow(Math.max(0, coveAngle), 2.5);
    if (y < -2.75) {
      tmpCol.copy(wetSandCol);
    } else if (y < -1.95 - (1 - coveWarmth) * 0.3) {
      tmpCol.copy(wetSandCol).lerp(sandCol, smoothstep(-2.75, -1.95, y));
    } else if (y < -1.35 && penR > 0.74) {
      tmpCol.copy(sandCol).lerp(grassCol, smoothstep(-1.95, -1.35, y) * (1 - coveWarmth * 0.65));
    } else if (y < 1.8) {
      const k = smoothstep(-1.5, 1.8, y);
      const grain = 0.5 + 0.5 * Math.sin(x * 0.09 + z * 0.08);
      tmpCol.copy(grassCol).lerp(scrubCol, k * 0.7 + grain * 0.25);
    } else {
      const rockK = smoothstep(2.2, 6.8, y);
      tmpCol.copy(scrubCol).lerp(rockCol, rockK * 0.62);
    }

    // Subtle crushed-gravel apron fringe around concrete pad perimeter
    const gravelMask = (1.0 - smoothstep(26, 38, rPad)) * smoothstep(20, 27, rPad);
    tmpCol.lerp(rockCol, gravelMask * 0.48);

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
 * Generates a sunlit coastal island landing plateau (radius ~180 m, always opaque):
 * - Flat weathered coastal meadow & sandy-dirt touchdown clearing at y = -0.04 around (0, 0)
 * - Gentle muted olive hills framing the perimeter
 * - Smooth sandy beach rim sloping gracefully down beneath the coastal ocean
 */
function createLandingPlateauMesh(material: THREE.MeshStandardMaterial): THREE.Mesh {
  const geo = new THREE.PlaneGeometry(420, 420, 48, 48);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);

  const clearingCol = new THREE.Color(0x9b8c6e);
  const meadowCol = new THREE.Color(0x636e48);
  const hillCol = new THREE.Color(0x465437);
  const ridgeCol = new THREE.Color(0x6c685a);
  const sandCol = new THREE.Color(0xc5b28e);
  const wetSandCol = new THREE.Color(0x7c705a);
  const tmpCol = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const r = Math.hypot(x, z);
    const ang = Math.atan2(z, x);

    const outlineMod =
      1.0 +
      0.11 * Math.sin(ang * 2 + 0.7) +
      0.08 * Math.cos(ang * 3 - 1.1) +
      0.05 * Math.sin(ang * 5 + 0.4);
    const nr = r / (182 * outlineMod);

    let y: number;
    if (nr < 0.2) {
      y = -0.04;
    } else if (nr < 0.78) {
      const hillRing = smoothstep(0.22, 0.52, nr) * (1 - smoothstep(0.6, 0.8, nr));
      const viewGap = 0.42 + 0.58 * (0.5 - 0.5 * Math.sin(ang - 0.65));
      const ridgeWave =
        0.55 +
        0.3 * Math.sin(ang * 3 + 1.2) +
        0.15 * Math.cos(x * 0.045 - z * 0.038);
      const hillH = hillRing * viewGap * ridgeWave * 14.5;
      const meadowUndul =
        smoothstep(0.2, 0.36, nr) * (Math.sin(x * 0.03) * Math.cos(z * 0.03) * 0.45);
      y = -0.04 + hillH + meadowUndul;
    } else if (nr < 1.07) {
      const beachT = smoothstep(0.76, 1.05, nr);
      y = THREE.MathUtils.lerp(-0.04, -4.8, beachT);
    } else {
      y = -5.2;
    }

    pos.setY(i, y);

    if (nr < 0.19) {
      const dirtMix = 1 - smoothstep(0.08, 0.19, nr);
      tmpCol.copy(meadowCol).lerp(clearingCol, dirtMix * 0.78);
    } else if (y < -2.6) {
      tmpCol.copy(wetSandCol);
    } else if (y < -0.55) {
      const sandT = smoothstep(-0.55, -2.2, y);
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
 * Dual-Pass True-Scale Planetary Earth (1 unit = 1 km, R = 6,371 km) +
 * Unified Physical Atmosphere + Local 1:1m Manila Bay Spaceport & 3-Layer Hybrid Clouds.
 *
 * Pass 1 (`planetScene`):
 *   - Shared physical Rayleigh/Mie atmosphere dome (`AtmosphereSystem`)
 *   - True-scale dual-hemisphere NASA Blue Marble Earth with regional Luzon/Manila Bay
 *     overlays, procedural low-altitude micro-detail, ocean Fresnel/glint, and aerial haze
 *   - Layer 2 regional stratocumulus cloud shell (`R + 4.5 km`, 5–42 km window)
 *   - Layer 3 global orbital satellite cloud shell (`R + 11.0 km`, 20–220 km window)
 *   - Twinkling deep-space starfield
 * Pass 2 (`root` in main scene):
 *   - Physical Fresnel coastal ocean (`CoastalOcean`, fading smoothly 6 → 14 km)
 *   - Organic Manila Bay launchpad peninsula with rocky riprap breakwater, gunmetal
 *     7-level steel gantry tower, retracting umbilical arms, and opaque coastal landmarks
 *   - Sunlit coastal island landing plateau (for land touchdowns, always opaque)
 *   - Layer 1 single-draw-call instanced 3D cumulus cloud clusters (1.2–7.5 km)
 */
export class SpaceEnvironment {
  public readonly planetScene = new THREE.Scene();
  public readonly root = new THREE.Group();

  // Pass 1: Unified Atmosphere & True-Scale Earth (1 unit = 1 km)
  private atmosphere: AtmosphereSystem;
  private starPoints: THREE.Points;
  private starMat: THREE.PointsMaterial;

  private earthOrbitPivot = new THREE.Group();
  private earthBodyGroup = new THREE.Group();
  private earthTextures: EarthTextureBundle;
  private earthWestMesh: THREE.Mesh;
  private earthWestMat: THREE.ShaderMaterial;
  private earthEastMesh: THREE.Mesh;
  private earthEastMat: THREE.ShaderMaterial;

  // Layer 2: Regional stratocumulus curved shell (5–42 km)
  private regionalCloudsMesh: THREE.Mesh;
  private regionalCloudsMat: THREE.ShaderMaterial;

  // Layer 3: Global orbital satellite clouds shell (20–220 km)
  private globalCloudsTex: THREE.Texture;
  private globalCloudsMesh: THREE.Mesh;
  private globalCloudsMat: THREE.ShaderMaterial;

  // Base orientation quaternions (Manila at +Y, ENE launch azimuth along +X)
  private readonly earthBaseQuat = new THREE.Quaternion();
  private readonly earthBaseInvQuat = new THREE.Quaternion();
  private readonly tmpSubPoint = new THREE.Vector3();
  private lastPlanetNear = -1;

  // Pass 2: Physical Coastal Ocean & Local 1:1m Manila Bay Spaceport
  private coastalOcean: CoastalOcean;
  private launchSiteGroup = new THREE.Group();
  private islandGroup = new THREE.Group();
  private archipelagoGroup = new THREE.Group();
  private landingLandGroup = new THREE.Group();
  private umbilicalArmPivot = new THREE.Group();
  private lowerUmbilicalPivot = new THREE.Group();

  private concreteTex!: THREE.CanvasTexture;
  private scrubTex: THREE.CanvasTexture;

  // Layer 1: Single-draw-call instanced 3D cumulus cloud clusters (1.2–7.5 km)
  private localCloudsMesh!: THREE.InstancedMesh;
  private localCloudsMat!: THREE.ShaderMaterial;
  private cloudPuffTex!: THREE.CanvasTexture;

  private landingCoastBlend = 0;
  private landingSurface: 'water' | 'land' = 'water';

  constructor() {
    // =========================================================================
    // PASS 1: TRUE-SCALE PLANETARY SCENE (1 unit = 1 km, R = 6,371 km)
    // =========================================================================

    // 1A. Shared physical Rayleigh/Mie atmosphere & transmittance LUT
    this.atmosphere = new AtmosphereSystem();
    this.planetScene.add(this.atmosphere.skyMesh);

    // 1B. Crisp twinkling starfield inside planetCamera.far (radius 24,000 km)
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
      const r = 24_000;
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
      size: 64,
      sizeAttenuation: true,
      vertexColors: true,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      fog: false,
      blending: THREE.AdditiveBlending,
    });
    this.starPoints = new THREE.Points(starGeo, this.starMat);
    this.starPoints.renderOrder = -5;
    this.planetScene.add(this.starPoints);

    // 1C. True-scale dual-hemisphere NASA Blue Marble Earth + regional Luzon/Manila Bay overlays
    this.earthTextures = createEarthTextureBundle(8);

    this.earthWestMat = createEarthHemisphereMaterial({
      hemisphere: 'west',
      albedoMap: this.earthTextures.westAlbedo,
      normalMap: this.earthTextures.westNormal,
      specularMap: this.earthTextures.specular,
      transmittanceLut: this.atmosphere.transmittanceTexture,
      sunDir: SHARED_SUN_DIRECTION,
    });
    this.earthWestMesh = new THREE.Mesh(
      new THREE.SphereGeometry(R_PLANET_KM, 96, 96, 0, Math.PI),
      this.earthWestMat
    );
    this.earthWestMesh.renderOrder = 0;
    this.earthBodyGroup.add(this.earthWestMesh);

    this.earthEastMat = createEarthHemisphereMaterial({
      hemisphere: 'east',
      albedoMap: this.earthTextures.eastAlbedo,
      normalMap: this.earthTextures.eastNormal,
      specularMap: this.earthTextures.specular,
      luzonAlbedo: this.earthTextures.luzonAlbedo,
      luzonNormal: this.earthTextures.luzonNormal,
      manilaBayAlbedo: this.earthTextures.manilaBayAlbedo,
      transmittanceLut: this.atmosphere.transmittanceTexture,
      sunDir: SHARED_SUN_DIRECTION,
    });
    this.earthEastMesh = new THREE.Mesh(
      new THREE.SphereGeometry(R_PLANET_KM, 96, 96, Math.PI, Math.PI),
      this.earthEastMat
    );
    this.earthEastMesh.renderOrder = 0;
    this.earthBodyGroup.add(this.earthEastMesh);

    // 1D. Layer 2: Regional stratocumulus curved cloud shell (R + 4.5 km, active 4–45 km)
    // Eliminates the mid-altitude cloudless gap between local cumulus and orbital cloud deck.
    this.regionalCloudsMat = this.createRegionalCloudsMaterial();
    this.regionalCloudsMesh = new THREE.Mesh(
      new THREE.SphereGeometry(R_CLOUD_L2_KM, 96, 64),
      this.regionalCloudsMat
    );
    this.regionalCloudsMesh.renderOrder = 1;
    this.regionalCloudsMesh.visible = false;
    this.earthBodyGroup.add(this.regionalCloudsMesh);

    // 1E. Layer 3: Global orbital satellite cloud shell (R + 11.0 km, fades in 18 → 42 km)
    this.globalCloudsTex = createGlobalCloudsTexture(8);
    this.globalCloudsMat = this.createGlobalCloudsMaterial(this.globalCloudsTex);
    this.globalCloudsMesh = new THREE.Mesh(
      new THREE.SphereGeometry(R_CLOUD_L3_KM, 96, 64),
      this.globalCloudsMat
    );
    this.globalCloudsMesh.renderOrder = 2;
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

    this.earthOrbitPivot.position.set(0, -R_PLANET_KM - 0.04, 0);
    this.planetScene.add(this.earthOrbitPivot);

    // =========================================================================
    // PASS 2: LOCAL 1:1 METER MANILA BAY SPACEPORT & LANDING TERRAIN (`this.root`)
    // =========================================================================

    // 2A. Physical Fresnel Coastal Ocean (fades smoothly 6 km → 14 km into Pass 1 Earth ocean)
    this.coastalOcean = new CoastalOcean(
      SHARED_SUN_DIRECTION,
      this.atmosphere.transmittanceTexture
    );
    this.root.add(this.coastalOcean.mesh);

    // 2B. Organic Manila Bay Launchpad Peninsula + Sculpted Coastal Landmarks (zero X-ray fade)
    this.scrubTex = createCoastalScrubTexture();
    this.buildLaunchpadPeninsula(this.scrubTex);
    this.buildManilaBayArchipelago(this.scrubTex);
    this.launchSiteGroup.add(this.islandGroup);
    this.launchSiteGroup.add(this.archipelagoGroup);
    this.root.add(this.launchSiteGroup);

    // 2C. Sunlit Coastal Island Landing Plateau (for land touchdown mode, always opaque)
    this.buildLandingLandTerrain(this.scrubTex);
    this.landingLandGroup.visible = false;
    this.root.add(this.landingLandGroup);

    // 2D. Layer 1: Single-draw-call Instanced 3D Cumulus Cloud Clusters (1.2–7.5 km)
    this.buildLocalCloudsInstanced();
    this.root.add(this.localCloudsMesh);
  }

  private createRegionalCloudsMaterial(): THREE.ShaderMaterial {
    return new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      depthTest: true,
      side: THREE.DoubleSide,
      fog: false,
      uniforms: {
        uSunDir: { value: SHARED_SUN_DIRECTION.clone().normalize() },
        uTransmittanceLut: { value: this.atmosphere.transmittanceTexture },
        uAltitudeKm: { value: 0.0 },
        uTrueAltKm: { value: 0.0 },
        uOpacity: { value: 0.0 },
        uTime: { value: 0.0 },
      },
      vertexShader: /* glsl */ `
        varying vec3 vLocalDir;
        varying vec3 vWorldPos;
        varying vec3 vWorldNormal;
        varying vec3 vWorldTangent;
        varying vec3 vWorldBitangent;

        void main() {
          vec3 localDir = normalize(position);
          vLocalDir = localDir;

          float horizLen = length(vec2(localDir.x, localDir.z));
          vec3 localT = horizLen > 1e-4
            ? vec3(localDir.z / horizLen, 0.0, -localDir.x / horizLen)
            : vec3(1.0, 0.0, 0.0);
          vec3 localB = cross(localDir, localT);

          mat3 mRot = mat3(modelMatrix);
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          vWorldNormal = normalize(mRot * normal);
          vWorldTangent = normalize(mRot * localT);
          vWorldBitangent = normalize(mRot * localB);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;

        uniform vec3 uSunDir;
        uniform sampler2D uTransmittanceLut;
        uniform float uAltitudeKm;
        uniform float uTrueAltKm;
        uniform float uOpacity;
        uniform float uTime;

        varying vec3 vLocalDir;
        varying vec3 vWorldPos;
        varying vec3 vWorldNormal;
        varying vec3 vWorldTangent;
        varying vec3 vWorldBitangent;

        ${ATMOSPHERE_GLSL_INCLUDE}

        const float RAD_TO_DEG = 57.29577951308232;

        float hash21(vec2 p) {
          p = fract(p * vec2(127.1, 311.7));
          p += dot(p, p + 34.12);
          return fract(p.x * p.y);
        }

        float valueNoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
            mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
            u.y
          );
        }

        float fbm4(vec2 p) {
          float sum = 0.0;
          float amp = 0.52;
          mat2 m = mat2(0.80, -0.60, 0.60, 0.80);
          for (int i = 0; i < 4; i++) {
            sum += amp * valueNoise(p);
            p = m * p * 2.08 + vec2(7.1, 13.7);
            amp *= 0.50;
          }
          return sum;
        }

        float cloudField(vec2 p) {
          float warp = valueNoise(p * 0.65 + vec2(1.4, -2.1));
          vec2 wp = p + vec2(warp * 1.1, -warp * 0.7);
          float base = fbm4(wp);
          float wisps = fbm4(wp * 2.4 + vec2(-5.2, 3.8));
          return base * 0.72 + wisps * 0.28;
        }

        void main() {
          vec3 localDir = normalize(vLocalDir);
          float latDeg = asin(clamp(localDir.y, -1.0, 1.0)) * RAD_TO_DEG;
          float lonDeg = atan(-localDir.z, localDir.x) * RAD_TO_DEG;

          // Focus wispy tropical stratocumulus bands across Western Pacific / Luzon corridor
          float cosLat = max(0.2, cos(radians(latDeg)));
          vec2 p = vec2(
            lonDeg * cosLat * 1.18 - uTime * 0.008,
            latDeg * 1.24 + uTime * 0.003
          );

          // Regional extent envelope fades out softly far from the Western Pacific ascent corridor
          float distFromManila = length(vec2((lonDeg - 121.0) * cosLat, latDeg - 14.6));
          float regionMask = 1.0 - smoothstep(14.0, 34.0, distFromManila);
          if (regionMask < 0.004) discard;

          // Keep a natural clear-air window right over Manila Bay so coastlines stay crisp
          float bayClear = smoothstep(0.35, 1.8, distFromManila);
          float densityRaw = cloudField(p * 0.62);
          float thresh = mix(0.53, 0.45, bayClear);
          float alpha = smoothstep(thresh, thresh + 0.22, densityRaw) * regionMask;
          if (alpha < 0.008) discard;

          // Directional bump shading across stratocumulus tops along orthonormal world tangent basis
          float eps = 0.08;
          float dEast = cloudField((p + vec2(eps, 0.0)) * 0.55) - densityRaw;
          float dNorth = cloudField((p + vec2(0.0, eps)) * 0.55) - densityRaw;

          vec3 Ngeo = normalize(vWorldNormal);
          vec3 T = normalize(vWorldTangent - Ngeo * dot(Ngeo, vWorldTangent));
          vec3 B = normalize(cross(Ngeo, T));
          if (dot(B, vWorldBitangent) < 0.0) {
            B = -B;
          }

          vec3 L = normalize(uSunDir);
          vec3 Ncloud = normalize(Ngeo - T * (dEast * 3.6) - B * (dNorth * 3.6));
          float geoNdotL = dot(Ngeo, L);
          float dayLit = smoothstep(-0.14, 0.16, geoNdotL);
          float lit = smoothstep(-0.08, 0.85, dot(Ncloud, L));
          float tw = (geoNdotL + 0.02) / 0.13;
          float twilight = exp(-(tw * tw));

          vec3 sunTop = vec3(1.04, 1.01, 0.96);
          vec3 coolBase = vec3(0.42, 0.52, 0.68);
          vec3 cloudColor = mix(coolBase, sunTop, lit) * (0.28 + 1.05 * dayLit);
          cloudColor += vec3(1.0, 0.56, 0.30) * 0.28 * twilight;

          vec3 toCam = vWorldPos - cameraPosition;
          float distKm = length(toCam);
          vec3 rayDir = toCam / max(distKm, 1e-4);

          // Soft camera-crossing fade around 4.5 km so ascent through the shell is silky
          float nearFade = smoothstep(0.75, 4.2, distKm);
          // Slight limb fade so clouds hug Earth softly without creating a sharp floating ring
          float NdotV = abs(dot(Ngeo, -rayDir));
          float limbFade = smoothstep(0.03, 0.22, NdotV);

          vec3 hazed = applyAerialPerspective(
            cloudColor,
            rayDir,
            distKm,
            uAltitudeKm,
            L,
            uTransmittanceLut
          );

          float finalAlpha = clamp(alpha * uOpacity * nearFade * limbFade, 0.0, 0.82);
          gl_FragColor = vec4(hazed, finalAlpha);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    });
  }

  private createGlobalCloudsMaterial(cloudsTex: THREE.Texture): THREE.ShaderMaterial {
    return new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      depthTest: true,
      fog: false,
      uniforms: {
        uCloudsMap: { value: cloudsTex },
        uSunDir: { value: SHARED_SUN_DIRECTION.clone().normalize() },
        uTransmittanceLut: { value: this.atmosphere.transmittanceTexture },
        uAltitudeKm: { value: 0.0 },
        uOpacity: { value: 0.0 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        varying vec3 vWorldPos;
        varying vec3 vWorldNormal;

        void main() {
          vUv = uv;
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          vWorldNormal = normalize(mat3(modelMatrix) * normal);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;

        uniform sampler2D uCloudsMap;
        uniform vec3 uSunDir;
        uniform sampler2D uTransmittanceLut;
        uniform float uAltitudeKm;
        uniform float uOpacity;

        varying vec2 vUv;
        varying vec3 vWorldPos;
        varying vec3 vWorldNormal;

        ${ATMOSPHERE_GLSL_INCLUDE}

        void main() {
          vec4 tex = texture2D(uCloudsMap, vUv);
          float lum = dot(tex.rgb, vec3(0.299, 0.587, 0.114));
          // Handles both RGBA transparent cloud PNGs and opaque black-background cloud maps
          float cloudMask = tex.a * smoothstep(0.08, 0.85, lum);
          float alpha = cloudMask * uOpacity;
          if (alpha < 0.005) discard;

          vec3 N = normalize(vWorldNormal);
          vec3 L = normalize(uSunDir);
          float geoNdotL = dot(N, L);
          float dayLit = smoothstep(-0.16, 0.22, geoNdotL);
          float tw = (geoNdotL + 0.03) / 0.13;
          float twilight = exp(-(tw * tw));

          vec3 cloudCol = mix(vec3(0.06, 0.11, 0.20), vec3(1.06, 1.04, 1.00), dayLit);
          cloudCol += vec3(1.0, 0.52, 0.26) * 0.34 * twilight;

          vec3 toCam = vWorldPos - cameraPosition;
          float distKm = length(toCam);
          vec3 rayDir = toCam / max(distKm, 1e-4);

          vec3 hazed = applyAerialPerspective(
            cloudCol,
            rayDir,
            distKm,
            uAltitudeKm,
            L,
            uTransmittanceLut
          );

          gl_FragColor = vec4(hazed, alpha);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    });
  }

  /**
   * Upgrades texture anisotropic filtering to the GPU's full supported maximum
   * so grazing-angle coastlines, regional Luzon imagery, and pad concrete stay razor-sharp.
   */
  public setMaxAnisotropy(anisotropy: number): void {
    const aniso = Math.max(1, anisotropy);
    const textures: THREE.Texture[] = [
      this.earthTextures.westAlbedo,
      this.earthTextures.eastAlbedo,
      this.earthTextures.westNormal,
      this.earthTextures.eastNormal,
      this.earthTextures.specular,
      this.earthTextures.luzonAlbedo,
      this.earthTextures.luzonNormal,
      this.earthTextures.manilaBayAlbedo,
      this.globalCloudsTex,
      this.concreteTex,
      this.scrubTex,
      this.cloudPuffTex,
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
   * using the identical true-scale orbital rotation applied to the Earth globe.
   */
  public isLandBeneath(downrangeMeters: number): boolean {
    const orbitAngle = downrangeMeters / R_EARTH_ORBIT_M;
    this.tmpSubPoint.set(Math.sin(orbitAngle), Math.cos(orbitAngle), 0);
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
   * using dynamic near-clipping to prevent ground clipping holes at low altitude while
   * keeping crisp 24-bit depth resolution out to the orbital horizon.
   */
  public syncPlanetCamera(
    planetCamera: THREE.PerspectiveCamera,
    mainCamera: THREE.PerspectiveCamera,
    altitudeMeters: number
  ): void {
    const planetAltKm = mapAltitudeToPlanetKm(altitudeMeters);
    const nextNear = Math.max(0.012, planetAltKm * 0.015);
    const nextFar = 36_000;

    const nearChanged =
      this.lastPlanetNear <= 0 ||
      Math.abs(nextNear - this.lastPlanetNear) / this.lastPlanetNear > 0.02;
    const projDirty =
      nearChanged ||
      planetCamera.far !== nextFar ||
      planetCamera.fov !== mainCamera.fov ||
      planetCamera.aspect !== mainCamera.aspect;

    planetCamera.quaternion.copy(mainCamera.quaternion);
    planetCamera.position.set(
      mainCamera.position.x / 1_000,
      mainCamera.position.y / 1_000,
      mainCamera.position.z / 1_000
    );

    if (projDirty) {
      this.lastPlanetNear = nextNear;
      planetCamera.fov = mainCamera.fov;
      planetCamera.aspect = mainCamera.aspect;
      planetCamera.near = nextNear;
      planetCamera.far = nextFar;
      planetCamera.updateProjectionMatrix();
    }
  }

  private trueEarthDropMeters(x: number, z: number): number {
    return (x * x + z * z) / (2 * R_EARTH_ORBIT_M);
  }

  private buildLandingLandTerrain(scrubTex: THREE.CanvasTexture): void {
    const plateauMat = new THREE.MeshStandardMaterial({
      map: scrubTex,
      vertexColors: true,
      roughness: 0.95,
      metalness: 0.0,
    });
    const clearingMat = new THREE.MeshStandardMaterial({
      color: 0xb09f80,
      roughness: 0.96,
      metalness: 0.0,
    });
    const bushMat = new THREE.MeshStandardMaterial({
      color: 0x425033,
      roughness: 0.96,
      metalness: 0.0,
    });
    const boulderMat = new THREE.MeshStandardMaterial({
      color: 0x6b675e,
      roughness: 0.94,
      metalness: 0.02,
    });

    // Sculpted ~182 m coastal island plateau (opaque, zero X-ray fade)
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

  private buildLaunchpadPeninsula(scrubTex: THREE.CanvasTexture): void {
    this.concreteTex = createWeatheredConcreteTexture();

    const peninsulaMat = new THREE.MeshStandardMaterial({
      map: scrubTex,
      vertexColors: true,
      roughness: 0.95,
      metalness: 0.0,
    });
    const concreteMat = new THREE.MeshStandardMaterial({
      map: this.concreteTex,
      roughness: 0.88,
      metalness: 0.05,
    });
    const darkConcreteMat = new THREE.MeshStandardMaterial({
      color: 0x343330,
      roughness: 0.92,
      metalness: 0.08,
    });
    const gunmetalSteelMat = new THREE.MeshStandardMaterial({
      color: 0x3f444c,
      roughness: 0.48,
      metalness: 0.72,
    });
    const weatheredSteelMat = new THREE.MeshStandardMaterial({
      color: 0x5c626a,
      roughness: 0.52,
      metalness: 0.64,
    });
    const pipeSteelMat = new THREE.MeshStandardMaterial({
      color: 0x8d9298,
      roughness: 0.42,
      metalness: 0.76,
    });
    const industrialOchreMat = new THREE.MeshStandardMaterial({
      color: 0xa6822b,
      roughness: 0.58,
      metalness: 0.24,
    });
    const rockMat = new THREE.MeshStandardMaterial({
      color: 0x5b5a52,
      roughness: 0.94,
      metalness: 0.03,
    });
    const bushMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.96,
      metalness: 0.0,
    });

    // Organic irregular Manila Bay coastal peninsula (opaque, zero concentric bullseye rings)
    const peninsula = createLaunchPeninsulaMesh(peninsulaMat);
    this.islandGroup.add(peninsula);

    // Granite riprap seawall / breakwater boulders along the seaward eastern & southern arc
    const rockCount = 56;
    const rockGeo = new THREE.DodecahedronGeometry(1.0, 0);
    const riprap = new THREE.InstancedMesh(rockGeo, rockMat, rockCount);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < rockCount; i++) {
      let rx: number;
      let rz: number;
      if (i < 42) {
        // Curved breakwater shielding the seaward arc around the launchpad apron (gap at causeway)
        const t = i / 41;
        const a = 0.06 + t * 1.98; // ESE -> SE -> South -> SW
        const rad = 32 + seeded(i * 7 + 1) * 6 + Math.sin(a * 3) * 2.4;
        rx = Math.cos(a) * rad;
        rz = Math.sin(a) * rad;
      } else {
        // Tightly clustered embankment boulders right at the causeway landfall shoulder (grounded on peninsula)
        const idx = i - 42;
        const side = idx % 2 === 0 ? 1 : -1;
        const dist = 30 + (idx / 14) * 22;
        rx = dist;
        rz = -dist * 0.16 + side * (4.1 + seeded(i * 9) * 1.5);
      }
      const sBase = 1.5 + seeded(i * 11 + 3) * 1.6;
      const groundY = Math.max(-2.75, Math.min(-1.85, sampleLaunchPeninsula(rx, rz).y));
      dummy.position.set(rx, groundY - 0.12 + seeded(i * 5) * 0.24, rz);
      dummy.rotation.set(
        seeded(i * 3) * Math.PI,
        seeded(i * 3 + 1) * Math.PI,
        seeded(i * 3 + 2) * Math.PI
      );
      dummy.scale.set(
        sBase * (0.95 + seeded(i * 13) * 0.65),
        sBase * (0.55 + seeded(i * 17) * 0.32),
        sBase * (0.9 + seeded(i * 19) * 0.55)
      );
      dummy.updateMatrix();
      riprap.setMatrixAt(i, dummy.matrix);
    }
    riprap.instanceMatrix.needsUpdate = true;
    riprap.receiveShadow = true;
    this.islandGroup.add(riprap);

    // Wide weathered octagonal/chamfered concrete launch apron + seawall skirt
    const apronWall = new THREE.Mesh(
      new THREE.CylinderGeometry(28.5, 32.5, 1.5, 12),
      darkConcreteMat
    );
    apronWall.position.set(0, -1.65, 0);
    apronWall.rotation.y = Math.PI / 12;
    apronWall.receiveShadow = true;
    this.islandGroup.add(apronWall);

    const apron = new THREE.Mesh(new THREE.CylinderGeometry(27, 28.5, 1.3, 12), concreteMat);
    apron.position.set(0, -1.25, 0);
    apron.rotation.y = Math.PI / 12;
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
    const causeway = new THREE.Mesh(new THREE.BoxGeometry(240, 0.9, 6.8), concreteMat);
    causeway.position.set(130, -2.42, -24.5);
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
        braceB.castShadow = true;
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

    // Retracting umbilical arms (exact preserved pivots & dimensions)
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

    // Organic 3D tropical coastal tree/scrub canopies scattered naturally behind the pad across dry land
    const bushGeo = new THREE.IcosahedronGeometry(1.0, 1);
    const bushMatrices: THREE.Matrix4[] = [];
    const bushColors: THREE.Color[] = [];
    const foliagePalette = [
      new THREE.Color(0x3a4d2c),
      new THREE.Color(0x465a34),
      new THREE.Color(0x2f4124),
      new THREE.Color(0x506139),
    ];
    for (let i = 0; i < 80 && bushMatrices.length < 44; i++) {
      // Spread westward/northwestward along the irregular headland, leaving launch apron clear
      const a = 1.85 + seeded(i * 11 + 2) * 3.2;
      const dist = 42 + seeded(i * 11 + 4) * 114;
      const bx = -12 + Math.cos(a) * dist;
      const bz = -10 + Math.sin(a) * dist * 0.78;
      const groundY = sampleLaunchPeninsula(bx, bz).y;
      if (groundY < -1.75) continue;
      const s = 1.7 + seeded(i * 11 + 6) * 2.1;
      const hScale = s * (0.78 + seeded(i * 13 + 3) * 0.34);
      dummy.position.set(bx, groundY + hScale * 0.48, bz);
      dummy.rotation.set(
        (seeded(i * 7 + 1) - 0.5) * 0.25,
        seeded(i * 7) * Math.PI,
        (seeded(i * 7 + 2) - 0.5) * 0.25
      );
      dummy.scale.set(s * (0.95 + seeded(i * 13) * 0.35), hScale, s * (0.9 + seeded(i * 17) * 0.35));
      dummy.updateMatrix();
      bushMatrices.push(dummy.matrix.clone());
      bushColors.push(foliagePalette[i % foliagePalette.length]);
    }
    const bushes = new THREE.InstancedMesh(bushGeo, bushMat, bushMatrices.length);
    for (let i = 0; i < bushMatrices.length; i++) {
      bushes.setMatrixAt(i, bushMatrices[i]);
      bushes.setColorAt(i, bushColors[i]);
    }
    bushes.instanceMatrix.needsUpdate = true;
    if (bushes.instanceColor) bushes.instanceColor.needsUpdate = true;
    bushes.receiveShadow = true;
    bushes.castShadow = true;
    this.islandGroup.add(bushes);
  }

  /**
   * Builds sculpted Manila Bay & Philippine coastal landmarks around the launch peninsula
   * (all opaque, solid depthWrite = true, zero X-ray transparency).
   */
  private buildManilaBayArchipelago(scrubTex: THREE.CanvasTexture): void {
    const islandTerrainMat = new THREE.MeshStandardMaterial({
      map: scrubTex,
      vertexColors: true,
      roughness: 0.95,
      metalness: 0.0,
    });
    const rockMat = new THREE.MeshStandardMaterial({
      color: 0x5c5a54,
      roughness: 0.92,
      metalness: 0.04,
    });
    const domeMat = new THREE.MeshStandardMaterial({
      color: 0xd8d5ce,
      roughness: 0.52,
      metalness: 0.12,
    });
    const hangarMat = new THREE.MeshStandardMaterial({
      color: 0x6c7178,
      roughness: 0.64,
      metalness: 0.28,
    });

    interface CoastalLandmark extends SculptedIslandOptions {
      x: number;
      z: number;
      rot: number;
      hasTrackingStation?: boolean;
    }

    const landmarks: CoastalLandmark[] = [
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
      {
        x: -440,
        z: -1460,
        rx: 430,
        rz: 170,
        rot: -0.18,
        peakHeight: 42,
        seedOffset: 25.1,
      },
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

  /**
   * Builds Layer 1 local volumetric-lit cumulus cloud clusters in a single InstancedMesh draw call:
   * - ~180 camera-facing billboard puffs grouped into ~28 multi-puff 3D cloud clusters
   * - Altitude band: 1,200 m → 7,200 m across [-9 km, +9 km] wrapping smoothly along downrange
   * - Directional sun-lit tops + cool ambient undersides + Henyey-Greenstein silver lining
   * - Smooth camera-proximity fade (25 m → 140 m) so flying/parachuting through clouds feels silky
   */
  private buildLocalCloudsInstanced(): void {
    this.cloudPuffTex = createCloudPuffTexture();

    const clusterCount = 42;
    const maxPuffs = 264;
    const centers = new Float32Array(maxPuffs * 3);
    const sizes = new Float32Array(maxPuffs * 2);
    const metas = new Float32Array(maxPuffs * 4);

    let idx = 0;
    for (let c = 0; c < clusterCount && idx < maxPuffs; c++) {
      // Inner 18 clusters frame the ascent & parachute descent corridor closely (350–2,400 m)
      // while outer 24 clusters form a wide coastal cumulus horizon deck out to 8.5 km.
      const ringT = (c / clusterCount) * Math.PI * 2 + seeded(c * 17 + 1) * 0.48;
      const dist =
        c < 18
          ? 360 + seeded(c * 17 + 2) * 2_050
          : 2_100 + seeded(c * 17 + 3) * 6_400;
      const clusterX = Math.cos(ringT) * dist;
      const clusterZ = Math.sin(ringT) * dist;
      const clusterAlt =
        c < 18
          ? 900 + (c / 17) * 5_400 + (seeded(c * 17 + 4) - 0.5) * 240
          : 1_150 + ((c - 18) / 23) * 5_650 + (seeded(c * 17 + 4) - 0.5) * 320;
      const driftSpeed = 7.0 + seeded(c * 17 + 5) * 9.0;
      const puffsInCluster = Math.min(maxPuffs - idx, c % 3 === 0 ? 7 : 6);
      const baseSpan = 340 + seeded(c * 17 + 6) * 460;

      for (let p = 0; p < puffsInCluster; p++) {
        const isTop = p >= puffsInCluster - 2;
        const pAngle = (p / puffsInCluster) * Math.PI * 2 + seeded(idx * 7 + 1) * 0.6;
        const spread = isTop ? baseSpan * 0.24 : baseSpan * (0.28 + seeded(idx * 7 + 2) * 0.42);
        const px = clusterX + Math.cos(pAngle) * spread;
        const pz = clusterZ + Math.sin(pAngle) * spread;
        const vertFrac = isTop
          ? 0.72 + seeded(idx * 7 + 3) * 0.28
          : 0.12 + seeded(idx * 7 + 4) * 0.46;
        const py = clusterAlt + (vertFrac - 0.35) * (baseSpan * 0.26);

        const w = baseSpan * (isTop ? 0.68 + seeded(idx * 7 + 5) * 0.32 : 0.76 + seeded(idx * 7 + 6) * 0.44);
        const h = w * (0.50 + seeded(idx * 7 + 7) * 0.22);

        centers[idx * 3] = px;
        centers[idx * 3 + 1] = py;
        centers[idx * 3 + 2] = pz;

        sizes[idx * 2] = w;
        sizes[idx * 2 + 1] = h;

        metas[idx * 4] = (seeded(idx * 7 + 8) - 0.5) * 0.24; // gentle natural roll
        metas[idx * 4 + 1] = seeded(idx * 7 + 9); // shade seed
        metas[idx * 4 + 2] = driftSpeed;
        metas[idx * 4 + 3] = vertFrac;

        idx++;
      }
    }

    const activeCount = idx;
    const baseGeo = new THREE.PlaneGeometry(1, 1);
    baseGeo.setAttribute(
      'aCloudCenter',
      new THREE.InstancedBufferAttribute(centers.subarray(0, activeCount * 3), 3)
    );
    baseGeo.setAttribute(
      'aCloudSize',
      new THREE.InstancedBufferAttribute(sizes.subarray(0, activeCount * 2), 2)
    );
    baseGeo.setAttribute(
      'aCloudMeta',
      new THREE.InstancedBufferAttribute(metas.subarray(0, activeCount * 4), 4)
    );

    this.localCloudsMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      depthTest: true,
      fog: false,
      uniforms: {
        uCloudMap: { value: this.cloudPuffTex },
        uSunDir: { value: SHARED_SUN_DIRECTION.clone().normalize() },
        uDownrangeMeters: { value: 0.0 },
        uAltitudeMeters: { value: 0.0 },
        uTime: { value: 0.0 },
        uLayerOpacity: { value: 0.88 },
      },
      vertexShader: /* glsl */ `
        attribute vec3 aCloudCenter;
        attribute vec2 aCloudSize;
        attribute vec4 aCloudMeta;

        uniform vec3 uSunDir;
        uniform float uDownrangeMeters;
        uniform float uAltitudeMeters;
        uniform float uTime;

        varying vec2 vUv;
        varying float vCamDist;
        varying float vVertFrac;
        varying float vSeed;
        varying vec3 vViewDir;
        varying vec3 vSunBasis;

        void main() {
          vUv = uv;
          vVertFrac = aCloudMeta.w;
          vSeed = aCloudMeta.y;

          // Seamless horizontal wrapping over [-9 km, +9 km] corridor
          float wrapSpan = 18000.0;
          float halfSpan = 9000.0;
          float rawX = aCloudCenter.x - uDownrangeMeters - uTime * aCloudMeta.z;
          float wrappedX = mod(mod(rawX + halfSpan, wrapSpan) + wrapSpan, wrapSpan) - halfSpan;
          vec3 center = vec3(wrappedX, aCloudCenter.y - uAltitudeMeters, aCloudCenter.z);

          // Spherical billboard aligned to camera right/up vectors from viewMatrix
          vec3 camRight = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
          vec3 camUp    = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
          vec3 camFwd   = -vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2]);

          float roll = aCloudMeta.x;
          float c = cos(roll);
          float s = sin(roll);
          vec2 quad = vec2(
            position.x * c - position.y * s,
            position.x * s + position.y * c
          ) * aCloudSize;

          vec3 worldPos = center + camRight * quad.x + camUp * quad.y;
          vec3 toVert = worldPos - cameraPosition;
          vCamDist = length(toVert);
          vViewDir = toVert / max(vCamDist, 1e-4);

          vec3 sunN = normalize(uSunDir);
          vSunBasis = vec3(dot(sunN, camRight), dot(sunN, camUp), dot(sunN, -camFwd));

          gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;

        uniform sampler2D uCloudMap;
        uniform vec3 uSunDir;
        uniform float uLayerOpacity;

        varying vec2 vUv;
        varying float vCamDist;
        varying float vVertFrac;
        varying float vSeed;
        varying vec3 vViewDir;
        varying vec3 vSunBasis;

        void main() {
          vec4 samp = texture2D(uCloudMap, vUv);
          float alpha = samp.a;
          if (alpha < 0.015) discard;

          // Smooth proximity dissolve when flying or parachuting right through a cloud
          float camFade = smoothstep(25.0, 140.0, vCamDist);
          // Soft distant fade into coastal horizon haze
          float farFade = 1.0 - smoothstep(6200.0, 11500.0, vCamDist);
          float finalAlpha = alpha * camFade * farFade * uLayerOpacity;
          if (finalAlpha < 0.008) discard;

          // Finite-difference gradient across cloud density for volumetric billowing self-shading
          float eps = 0.045;
          float aR = texture2D(uCloudMap, clamp(vUv + vec2(eps, 0.0), 0.0, 1.0)).a;
          float aL = texture2D(uCloudMap, clamp(vUv - vec2(eps, 0.0), 0.0, 1.0)).a;
          float aU = texture2D(uCloudMap, clamp(vUv + vec2(0.0, eps), 0.0, 1.0)).a;
          float aD = texture2D(uCloudMap, clamp(vUv - vec2(0.0, eps), 0.0, 1.0)).a;

          vec2 grad = vec2(aR - aL, aU - aD);
          float domeY = (vUv.y - 0.36) * 1.15 + (vVertFrac - 0.45) * 0.85;
          vec3 N = normalize(vec3(-grad.x * 2.6, -grad.y * 2.6 + domeY, 0.82));

          vec3 sunV = normalize(vSunBasis);
          float wrapLit = smoothstep(-0.45, 0.88, dot(N, sunV));
          // Vertical occlusion makes upper turrets bright cream and bases cool slate-blue
          float heightAO = smoothstep(0.05, 0.88, vVertFrac * 0.65 + vUv.y * 0.55);
          float lit = clamp(wrapLit * 0.68 + heightAO * 0.42, 0.0, 1.0);

          // Henyey-Greenstein forward scattering silver rim on thin sunward cloud edges
          float cosTheta = dot(normalize(vViewDir), normalize(uSunDir));
          float g = 0.62;
          float g2 = g * g;
          float hg = (1.0 - g2) / (12.56637 * pow(max(0.05, 1.0 + g2 - 2.0 * g * cosTheta), 1.5));
          float edgeMask = smoothstep(0.02, 0.48, alpha) * (1.0 - smoothstep(0.45, 0.94, alpha));
          float silverRim = min(hg * 1.45, 1.6) * edgeMask * 0.55;

          vec3 sunTopCol = vec3(1.06, 1.02, 0.95) * (0.95 + 0.06 * vSeed);
          vec3 coolBaseCol = vec3(0.40, 0.50, 0.66);
          vec3 col = mix(coolBaseCol, sunTopCol, lit);
          col += vec3(1.05, 0.99, 0.88) * silverRim;

          // Gentle distant horizon haze integration
          float hazeMix = smoothstep(2600.0, 9800.0, vCamDist) * 0.45;
          col = mix(col, vec3(0.54, 0.66, 0.80), hazeMix);

          gl_FragColor = vec4(col, finalAlpha);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    });

    this.localCloudsMesh = new THREE.InstancedMesh(baseGeo, this.localCloudsMat, activeCount);
    const identity = new THREE.Matrix4();
    for (let i = 0; i < activeCount; i++) {
      this.localCloudsMesh.setMatrixAt(i, identity);
    }
    this.localCloudsMesh.instanceMatrix.needsUpdate = true;
    this.localCloudsMesh.frustumCulled = false;
    this.localCloudsMesh.renderOrder = 3;
  }

  public update(
    dt: number,
    altitudeMeters: number,
    downrangeMeters: number,
    phase: FlightPhase,
    umbilicalOpenProgress: number,
    timeSec: number
  ): void {
    const altKm = altitudeMeters / 1_000;
    const planetAltKm = mapAltitudeToPlanetKm(altitudeMeters);
    const earthCenterYKm = -R_PLANET_KM - planetAltKm - 0.04;

    // 1. Retracting umbilical arms on launch tower
    const smoothOpen =
      umbilicalOpenProgress * umbilicalOpenProgress * (3 - 2 * umbilicalOpenProgress);
    this.umbilicalArmPivot.rotation.y = smoothOpen * 1.32;
    this.lowerUmbilicalPivot.rotation.y = smoothOpen * 1.25;

    // 2. Unified physical atmosphere (sky dome + transmittance LUT)
    this.atmosphere.update(planetAltKm, SHARED_SUN_DIRECTION, earthCenterYKm, R_PLANET_KM);

    // 3. Crisp twinkling starfield fades smoothly in from 12 km → 34 km
    const starVis = smoothstep(12_000, 34_000, altitudeMeters);
    this.starMat.opacity = starVis * (0.92 + 0.08 * Math.sin(timeSec * 2.1));
    this.starPoints.visible = starVis > 0.01;
    this.starPoints.rotation.y = timeSec * 0.0012;

    // 4. Pass 1: True-scale curved Earth (R = 6,371 km) in exact 1:1 ground-track lockstep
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

    this.earthOrbitPivot.position.set(0, earthCenterYKm, 0);
    // Exact true-scale great-circle rotation (identical to isLandBeneath — zero 5.54x slip!)
    this.earthOrbitPivot.rotation.z = downrangeMeters / R_EARTH_ORBIT_M;

    for (const mat of [this.earthWestMat, this.earthEastMat]) {
      mat.uniforms.uSunDir.value.copy(SHARED_SUN_DIRECTION);
      mat.uniforms.uAltitudeKm.value = planetAltKm;
      mat.uniforms.uPlanetCenterKm.value.set(0, earthCenterYKm, 0);
      mat.uniforms.uPlanetRadiusKm.value = R_PLANET_KM;
      mat.uniforms.uTime.value = timeSec;
    }

    // 5. Layer 2: Regional stratocumulus curved cloud shell (fades in 4 → 8 km, hands off 28 → 45 km)
    const l2In = smoothstep(4.0, 8.5, altKm);
    const l2Out = 1.0 - smoothstep(28.0, 45.0, altKm);
    const l2Opacity = l2In * l2Out * 0.66;
    this.regionalCloudsMesh.visible = l2Opacity > 0.005;
    if (this.regionalCloudsMesh.visible) {
      this.regionalCloudsMat.uniforms.uSunDir.value.copy(SHARED_SUN_DIRECTION);
      this.regionalCloudsMat.uniforms.uAltitudeKm.value = planetAltKm;
      this.regionalCloudsMat.uniforms.uTrueAltKm.value = altKm;
      this.regionalCloudsMat.uniforms.uOpacity.value = l2Opacity;
      this.regionalCloudsMat.uniforms.uTime.value = timeSec;
    }

    // 6. Layer 3: Global orbital satellite clouds (smoothly fades in 18 → 42 km)
    this.globalCloudsMesh.rotation.y = timeSec * 0.00014;
    const l3Alpha = smoothstep(18.0, 42.0, altKm) * 0.36;
    this.globalCloudsMesh.visible = l3Alpha > 0.005;
    if (this.globalCloudsMesh.visible) {
      this.globalCloudsMat.uniforms.uSunDir.value.copy(SHARED_SUN_DIRECTION);
      this.globalCloudsMat.uniforms.uAltitudeKm.value = planetAltKm;
      this.globalCloudsMat.uniforms.uOpacity.value = l3Alpha;
    }

    // 7. Pass 2: Physical Fresnel coastal ocean (fades smoothly 2.8 km → 6.8 km into Sentinel-2 Manila Bay)
    const oceanFade = 1.0 - smoothstep(2_800, 6_800, altitudeMeters);
    this.coastalOcean.update(
      timeSec,
      altitudeMeters,
      downrangeMeters,
      waterOffsetMeters,
      oceanFade,
      SHARED_SUN_DIRECTION
    );

    // 8. Pass 2: Solid opaque Manila Bay peninsula & landing plateau (hands off cleanly < 4.8 km)
    const localTerrainVisible = altitudeMeters < 4_800;
    if (!isReturning) {
      this.islandGroup.visible = true;
      this.landingLandGroup.visible = false;
      this.launchSiteGroup.position.set(-downrangeMeters, -altitudeMeters, 0);
      this.launchSiteGroup.visible = localTerrainVisible && Math.abs(downrangeMeters) < 28_000;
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

    // 9. Layer 1: Single-draw-call instanced 3D cumulus cloud clusters (1.2–7.5 km, fades out by 12 km)
    const l1Fade = 1.0 - smoothstep(7_800, 12_200, altitudeMeters);
    this.localCloudsMesh.visible = l1Fade > 0.008;
    if (this.localCloudsMesh.visible) {
      this.localCloudsMat.uniforms.uSunDir.value.copy(SHARED_SUN_DIRECTION);
      this.localCloudsMat.uniforms.uDownrangeMeters.value = downrangeMeters;
      this.localCloudsMat.uniforms.uAltitudeMeters.value = altitudeMeters;
      this.localCloudsMat.uniforms.uTime.value = timeSec;
      this.localCloudsMat.uniforms.uLayerOpacity.value = 0.88 * l1Fade;
    }
  }
}
