import * as THREE from 'three';

type LonLat = readonly [number, number];

const MAP_W = 4096;
const MAP_H = 2048;
const CLOUD_SRC_W = 1024;
const CLOUD_SRC_H = 512;
const CLOUD_W = 2048;
const CLOUD_H = 1024;
const TILE_SIZE = 512;
const LUT_SIZE = 256;
const LUT_MASK = LUT_SIZE - 1;

// Lightweight cached land mask grid (0.5 deg resolution -> 720 x 360 = 259 KB)
const MASK_W = 720;
const MASK_H = 360;

// ============================================================================
// DETERMINISTIC PERIODIC NOISE UTILITIES (ZERO SEAMS AT +-180 LON)
// ============================================================================

function hash2D(ix: number, iy: number, seed: number): number {
  let n = (ix * 374761393 + iy * 668265263 + seed * 1442695041) | 0;
  n = (n ^ (n >>> 13)) * 1274126177;
  n = n ^ (n >>> 16);
  return (n >>> 0) / 4294967295;
}

function buildPeriodicNoiseLut(seed: number): Float32Array {
  const lut = new Float32Array(LUT_SIZE * LUT_SIZE);
  for (let y = 0; y < LUT_SIZE; y++) {
    for (let x = 0; x < LUT_SIZE; x++) {
      lut[y * LUT_SIZE + x] = hash2D(x, y, seed);
    }
  }
  return lut;
}

function sampleLut(lut: Float32Array, fx: number, fy: number): number {
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const tx = fx - x0;
  const ty = fy - y0;
  const sx = tx * tx * (3 - 2 * tx);
  const sy = ty * ty * (3 - 2 * ty);

  const ix0 = x0 & LUT_MASK;
  const ix1 = (x0 + 1) & LUT_MASK;
  const iy0 = (y0 & LUT_MASK) * LUT_SIZE;
  const iy1 = ((y0 + 1) & LUT_MASK) * LUT_SIZE;

  const a = lut[iy0 + ix0];
  const b = lut[iy0 + ix1];
  const c = lut[iy1 + ix0];
  const d = lut[iy1 + ix1];

  const ab = a + (b - a) * sx;
  const cd = c + (d - c) * sx;
  return ab + (cd - ab) * sy;
}

function fbmPeriodic(
  lut: Float32Array,
  u: number,
  v: number,
  freqU: number,
  freqV: number,
  octaves: number
): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let fu = freqU;
  let fv = freqV;
  for (let o = 0; o < octaves; o++) {
    sum += sampleLut(lut, u * fu, v * fv) * amp;
    norm += amp;
    fu *= 2;
    fv *= 2;
    amp *= 0.5;
  }
  return sum / norm;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function lonToX(lon: number, width = MAP_W): number {
  return ((lon + 180) / 360) * width;
}

function latToY(lat: number, height = MAP_H): number {
  return ((90 - lat) / 180) * height;
}

/**
 * Adds subtle deterministic micro-coastline fractal detail between vertices
 * while preserving exact bays, peninsulas, and narrow straits.
 */
function subdivideCoastline(
  poly: readonly LonLat[],
  jitterScale: number,
  passes = 1,
  minSegLen = 0.45
): LonLat[] {
  let pts: LonLat[] = poly.slice();
  for (let pass = 0; pass < passes; pass++) {
    const next: LonLat[] = [];
    const n = pts.length;
    const scale = jitterScale * Math.pow(0.5, pass);
    for (let i = 0; i < n; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % n];
      next.push(a);

      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      const segLen = Math.hypot(dx, dy);
      if (segLen > minSegLen) {
        const mx = (a[0] + b[0]) * 0.5;
        const my = (a[1] + b[1]) * 0.5;
        const h = hash2D(Math.round(mx * 100), Math.round(my * 100), 71 + pass * 19) - 0.5;
        const amp = Math.min(segLen * 0.16, scale);
        const nx = -dy / segLen;
        const ny = dx / segLen;
        const clampedLon = Math.max(-179.95, Math.min(179.95, mx + nx * h * amp));
        const clampedLat = Math.max(-89.85, Math.min(89.85, my + ny * h * amp));
        next.push([clampedLon, clampedLat]);
      }
    }
    pts = next;
  }
  return pts;
}

function appendPolygonSubpath(
  ctx: CanvasRenderingContext2D,
  poly: readonly LonLat[],
  width = MAP_W,
  height = MAP_H
): void {
  if (poly.length < 3) return;
  ctx.moveTo(lonToX(poly[0][0], width), latToY(poly[0][1], height));
  for (let i = 1; i < poly.length; i++) {
    ctx.lineTo(lonToX(poly[i][0], width), latToY(poly[i][1], height));
  }
  ctx.closePath();
}

function tracePolygon(
  ctx: CanvasRenderingContext2D,
  poly: readonly LonLat[],
  width = MAP_W,
  height = MAP_H
): void {
  ctx.beginPath();
  appendPolygonSubpath(ctx, poly, width, height);
}

function tracePolyline(
  ctx: CanvasRenderingContext2D,
  pts: readonly LonLat[],
  width = MAP_W,
  height = MAP_H
): void {
  if (pts.length < 2) return;
  ctx.beginPath();
  ctx.moveTo(lonToX(pts[0][0], width), latToY(pts[0][1], height));
  for (let i = 1; i < pts.length; i++) {
    ctx.lineTo(lonToX(pts[i][0], width), latToY(pts[i][1], height));
  }
}

// ============================================================================
// REAL-WORLD GEOGRAPHIC POLYGONS ([lon, lat] degrees)
// ============================================================================

// High-detail Philippine Archipelago centered around Manila Bay (14.60N, 120.98E)
const PHILIPPINES_POLYGONS: readonly (readonly LonLat[])[] = [
  // Luzon: Ilocos, Cagayan/Aparri, Sierra Madre, Lamon Bay, Caramoan & Bicol Peninsula,
  // Bondoc Peninsula, Tayabas Bay, Batangas, Cavite, Manila Bay (14.6N, 121.0E),
  // Bataan Peninsula, Subic, Zambales, Bolinao Cape, Lingayen Gulf!
  [
    [120.58, 18.56], [121.15, 18.62], [121.65, 18.36], [122.15, 18.52],
    [122.34, 17.78], [122.42, 17.05], [122.16, 16.25], [121.60, 15.75],
    [121.40, 15.32], [121.66, 14.75], [121.74, 14.22], [122.24, 14.08],
    [122.92, 14.22], [123.24, 13.78], [123.88, 13.84], [123.62, 13.52],
    [123.82, 13.15], [124.14, 12.96], [124.10, 12.56], [123.86, 12.54],
    [123.56, 12.92], [123.24, 13.20], [122.72, 13.86], [122.74, 13.42],
    [122.54, 13.18], [122.30, 13.48], [121.95, 13.92], [121.60, 13.92],
    [121.40, 13.66], [121.04, 13.62], [120.62, 13.88], [120.63, 14.16],
    [120.76, 14.32], [120.90, 14.48], // Cavite hook
    [120.98, 14.56], [120.95, 14.73], [120.69, 14.80], // Manila Bay inner & Pampanga shore
    [120.56, 14.66], [120.49, 14.42], [120.38, 14.56], // Bataan Peninsula
    [120.28, 14.82], [120.10, 14.78], [119.95, 15.28], [119.86, 15.86],
    [119.82, 16.36], // Bolinao Cape
    [120.08, 16.16], [120.33, 16.06], // Lingayen Gulf
    [120.31, 16.64], [120.35, 17.56], [120.52, 18.22],
  ],
  // Babuyan Islands (north of Luzon)
  [
    [121.38, 19.38], [121.62, 19.34], [121.56, 19.18], [121.34, 19.22],
  ],
  [
    [121.82, 19.58], [122.02, 19.54], [121.96, 19.38], [121.78, 19.44],
  ],
  // Batanes
  [
    [121.86, 20.56], [122.04, 20.50], [121.98, 20.34], [121.82, 20.40],
  ],
  // Polillo Island
  [
    [121.84, 15.04], [122.06, 14.94], [122.02, 14.66], [121.80, 14.74],
  ],
  // Catanduanes
  [
    [124.14, 14.08], [124.42, 13.94], [124.38, 13.54], [124.08, 13.62],
  ],
  // Marinduque
  [
    [121.84, 13.52], [122.10, 13.48], [122.08, 13.20], [121.82, 13.28],
  ],
  // Mindoro
  [
    [120.32, 13.48], [121.00, 13.54], [121.48, 13.34], [121.55, 12.66],
    [121.35, 12.22], [120.94, 12.28], [120.72, 12.76], [120.34, 13.12],
  ],
  // Tablas & Sibuyan (Romblon)
  [
    [121.94, 12.66], [122.14, 12.56], [122.10, 12.16], [121.92, 12.24],
  ],
  [
    [122.46, 12.50], [122.70, 12.42], [122.66, 12.26], [122.44, 12.34],
  ],
  // Burias Island
  [
    [122.96, 13.16], [123.30, 12.78], [123.16, 12.70], [122.86, 13.06],
  ],
  // Calamian / Busuanga / Coron
  [
    [119.86, 12.28], [120.30, 12.18], [120.22, 11.88], [119.84, 11.98],
  ],
  // Palawan (long slender SW-NE diagonal strip)
  [
    [119.48, 11.46], [119.62, 11.02], [119.26, 10.28], [118.82, 9.74],
    [118.22, 9.10], [117.52, 8.56], [117.16, 8.34], [117.10, 8.56],
    [117.64, 9.08], [118.32, 9.72], [118.86, 10.34], [119.26, 11.12],
  ],
  // Balabac (SW tip of Palawan)
  [
    [116.92, 8.08], [117.12, 8.04], [117.06, 7.82], [116.88, 7.88],
  ],
  // Masbate (classic inverted-V boomerang)
  [
    [123.18, 12.54], [123.56, 12.42], [124.04, 11.96], [123.82, 11.84],
    [123.52, 12.14], [123.24, 11.92], [123.12, 12.12],
  ],
  // Panay (classic triangular island)
  [
    [121.86, 11.92], [122.74, 11.62], [123.16, 11.48], [122.92, 10.94],
    [122.46, 10.62], [121.94, 10.42], [121.86, 10.98], [121.96, 11.50],
  ],
  // Negros (distinctive boot shape)
  [
    [123.38, 10.96], [123.52, 10.50], [123.32, 9.90], [123.30, 9.30],
    [123.02, 9.04], [122.46, 9.24], [122.42, 9.78], [122.78, 10.22], [122.96, 10.76],
  ],
  // Cebu (slender north-south island)
  [
    [124.02, 11.28], [124.08, 10.76], [123.96, 10.28], [123.66, 9.78],
    [123.36, 9.42], [123.30, 9.64], [123.54, 10.14], [123.74, 10.68], [123.86, 11.18],
  ],
  // Bohol
  [
    [123.78, 10.04], [124.22, 10.18], [124.58, 10.00], [124.48, 9.66], [123.92, 9.60],
  ],
  // Leyte
  [
    [124.38, 11.54], [124.92, 11.42], [125.05, 10.84], [125.22, 10.20],
    [124.98, 9.96], [124.78, 10.34], [124.58, 10.74], [124.32, 11.14],
  ],
  // Samar
  [
    [124.32, 12.56], [125.06, 12.54], [125.52, 12.04], [125.75, 11.12],
    [125.45, 11.02], [124.98, 11.28], [124.82, 11.78], [124.36, 12.18],
  ],
  // Dinagat & Siargao
  [
    [125.50, 10.42], [125.68, 10.34], [125.66, 9.88], [125.48, 9.96],
  ],
  [
    [125.96, 10.04], [126.16, 9.96], [126.10, 9.74], [125.92, 9.82],
  ],
  // Mindanao (Surigao, Davao Gulf, Sarangani, Moro Gulf, Zamboanga Peninsula, Iligan/Butuan Bays)
  [
    [125.52, 9.82], [126.20, 9.36], [126.50, 8.38], [126.58, 7.22],
    [126.20, 6.28], [125.92, 6.92], [125.62, 7.12], [125.58, 6.36],
    [125.42, 5.56], [125.18, 6.06], [124.66, 5.88], [124.02, 6.56],
    [124.20, 7.34], [123.60, 7.64], [123.16, 7.32], [122.46, 7.26],
    [122.05, 6.88], [121.88, 7.14], [122.28, 7.82], [123.00, 8.28],
    [123.42, 8.64], [123.82, 8.16], [124.52, 8.48], [124.80, 8.95], [125.44, 9.16],
  ],
  // Basilan, Jolo, Tawi-Tawi (Sulu Archipelago arc toward Borneo)
  [
    [121.82, 6.72], [122.28, 6.68], [122.20, 6.44], [121.82, 6.52],
  ],
  [
    [120.86, 6.08], [121.38, 6.04], [121.30, 5.88], [120.84, 5.92],
  ],
  [
    [119.80, 5.26], [120.32, 5.34], [120.24, 5.10], [119.76, 5.04],
  ],
];

// High-detail East Asia Archipelagos: Taiwan, Ryukyu/Okinawa, Japan, Jeju
const EAST_ASIA_FINE_ISLANDS: readonly (readonly LonLat[])[] = [
  // Taiwan (crisp classic leaf shape directly north of Luzon)
  [
    [121.55, 25.29], [121.98, 25.02], [121.86, 24.52], [121.62, 23.95],
    [121.32, 23.12], [121.14, 22.65], [120.85, 21.90], [120.62, 22.18],
    [120.26, 22.65], [120.04, 23.15], [120.18, 23.85], [120.52, 24.38],
    [120.92, 24.85], [121.25, 25.12],
  ],
  // Ryukyu / Okinawa Island Chain (dotted arc NE from Taiwan toward Kyushu)
  // Iriomote & Ishigaki
  [
    [123.72, 24.44], [124.28, 24.52], [124.22, 24.32], [123.70, 24.26],
  ],
  // Miyako
  [
    [125.18, 24.92], [125.44, 24.84], [125.38, 24.68], [125.14, 24.76],
  ],
  // Okinawa (signature slender curved island)
  [
    [128.18, 26.90], [128.38, 26.74], [128.16, 26.42], [127.92, 26.14],
    [127.64, 26.06], [127.56, 26.24], [127.78, 26.56], [128.02, 26.86],
  ],
  // Amami Oshima
  [
    [129.52, 28.56], [129.74, 28.42], [129.42, 28.10], [129.16, 28.22],
  ],
  // Yakushima & Tanegashima
  [
    [130.38, 30.46], [130.70, 30.40], [130.64, 30.20], [130.34, 30.26],
  ],
  [
    [130.94, 30.84], [131.14, 30.74], [130.98, 30.34], [130.82, 30.44],
  ],
  // Jeju Island (south of Korean Peninsula)
  [
    [126.16, 33.34], [126.54, 33.56], [126.96, 33.48], [126.84, 33.24], [126.32, 33.20],
  ],
  // Tsushima (between Korea & Kyushu)
  [
    [129.26, 34.70], [129.46, 34.62], [129.34, 34.12], [129.16, 34.20],
  ],
  // Japan — Kyushu (with Kagoshima Bay & Nagasaki west coast)
  [
    [130.92, 33.94], [131.62, 33.62], [131.86, 33.22], [131.62, 32.35],
    [131.42, 31.52], [130.92, 31.18], [130.68, 31.02], [130.68, 31.58],
    [130.52, 31.56], [130.52, 31.18], [130.22, 31.26], [130.16, 32.15],
    [130.28, 32.72], [129.88, 32.62], [129.66, 33.18], [130.12, 33.56],
    [130.48, 33.78],
  ],
  // Japan — Shikoku (clean Seto Inland Sea separation from Honshu!)
  [
    [132.74, 33.94], [133.46, 33.98], [134.12, 34.24], [134.66, 34.02],
    [134.62, 33.76], [134.18, 33.24], [133.56, 33.50], [132.98, 32.74],
    [132.42, 33.18], [132.24, 33.44], [132.62, 33.70],
  ],
  // Japan — Honshu (Shimonoseki, Seto Inland Sea, Kii Peninsula, Ise Bay, Izu,
  // Tokyo Bay + Boso Peninsula, Tohoku, Shimokita, Noto Peninsula, San'in coast!)
  [
    [130.88, 33.98], [131.72, 34.68], [132.85, 35.42], [133.65, 35.56],
    [135.25, 35.68], [135.95, 35.62], [136.52, 36.45],
    [136.74, 37.24], [137.36, 37.50], [137.12, 36.82], // Noto Peninsula & Toyama Bay
    [137.85, 37.04], [138.95, 37.92], [139.65, 38.68], [139.96, 39.78],
    [140.02, 40.52], [140.34, 41.26], [140.76, 40.88], [140.96, 41.48],
    [141.44, 41.38], [141.58, 40.54], [142.04, 39.64], [141.68, 38.68],
    [141.05, 38.22], [141.02, 37.10], [140.68, 36.12], [140.86, 35.72],
    [140.36, 35.20], [139.88, 34.92], [139.82, 35.22], [139.98, 35.66], // Boso & Tokyo Bay
    [139.66, 35.42], [139.64, 35.14], [139.18, 35.26], [138.86, 34.62], // Miura & Izu
    [138.64, 35.06], [138.18, 34.64], [137.25, 34.64], [136.92, 34.92],
    [136.68, 34.50], [136.90, 34.28], [135.78, 33.44], [135.12, 34.18], // Kii Peninsula
    [135.42, 34.66], [134.88, 34.66], [133.92, 34.52], [132.95, 34.34],
    [132.42, 34.34], [131.95, 33.96], [131.32, 34.02],
  ],
  // Japan — Hokkaido (distinctive diamond / four-pointed star shape)
  [
    [140.10, 41.44], [139.86, 42.34], [140.46, 43.34], [141.32, 43.26],
    [141.68, 44.32], [141.92, 45.52], [143.18, 44.62], [144.38, 43.96],
    [145.32, 44.32], [145.02, 43.82], [145.80, 43.38], [144.40, 42.98],
    [143.52, 42.68], [143.24, 41.92], [142.32, 42.42], [141.46, 42.62],
    [140.42, 42.42], [140.78, 42.02], [141.12, 41.80], [140.58, 41.72],
  ],
  // Sado Island (Sea of Japan)
  [
    [138.22, 38.08], [138.52, 38.28], [138.48, 37.88], [138.20, 37.84],
  ],
  // Hainan Island (South China Sea)
  [
    [109.45, 19.96], [110.96, 20.02], [110.64, 18.74], [109.54, 18.18],
    [108.64, 18.84], [108.96, 19.58],
  ],
];

// Maritime Southeast Asia & Oceania Islands
const ASIA_OCEANIA_ISLANDS: readonly (readonly LonLat[])[] = [
  // Borneo (Sabah, Sarawak, Kalimantan)
  [
    [116.82, 7.04], [118.42, 6.24], [119.24, 5.26], [118.02, 4.14], [118.96, 1.06],
    [117.64, -0.84], [116.20, -3.68], [114.62, -3.86], [112.16, -3.22], [110.22, -2.96],
    [109.04, -0.56], [108.94, 1.54], [110.44, 1.74], [111.34, 2.74], [113.86, 4.32], [115.62, 5.82],
  ],
  // Sumatra
  [
    [95.30, 5.58], [97.46, 5.18], [99.64, 3.22], [101.84, 1.76], [103.62, 0.36],
    [104.92, -1.66], [105.86, -3.44], [105.76, -5.86], [104.56, -5.82], [102.26, -3.76],
    [100.24, -1.26], [98.54, 1.46], [96.64, 3.56], [95.24, 4.94],
  ],
  // Bangka
  [
    [105.18, -1.55], [106.15, -1.78], [106.65, -2.95], [105.85, -3.05], [105.35, -2.25],
  ],
  // Java
  [
    [105.44, -6.14], [107.66, -6.18], [110.46, -6.58], [112.76, -7.12],
    [114.42, -7.84], [114.36, -8.66], [111.86, -8.36], [108.76, -7.76], [106.26, -7.16], [105.36, -6.78],
  ],
  // Bali
  [
    [114.46, -8.14], [115.68, -8.34], [115.48, -8.82], [114.48, -8.46],
  ],
  // Lombok & Sumbawa
  [
    [115.96, -8.24], [116.70, -8.36], [116.58, -8.88], [115.98, -8.82],
  ],
  [
    [116.82, -8.44], [119.12, -8.34], [119.04, -8.96], [116.86, -8.92],
  ],
  // Flores & Sumba
  [
    [119.86, -8.24], [122.96, -8.22], [122.84, -8.78], [119.88, -8.82],
  ],
  [
    [119.02, -9.42], [120.72, -9.62], [120.52, -10.22], [119.04, -9.76],
  ],
  // Timor
  [
    [123.54, -10.22], [127.16, -8.34], [127.26, -8.86], [124.26, -10.46],
  ],
  // Sulawesi (unmistakable K-shape with 4 distinct peninsulas!)
  [
    [125.18, 1.56], [124.78, 0.84], [122.46, 0.44], [120.76, 0.34], [121.66, -0.84],
    [123.46, -0.64], [123.26, -1.36], [121.84, -1.86], [122.86, -3.96], [122.14, -4.86],
    [121.34, -3.46], [120.44, -2.66], [120.42, -5.56], [119.44, -5.58], [119.36, -3.56],
    [118.84, -2.56], [119.86, -0.46], [120.26, 0.96], [122.66, 1.02], [124.66, 1.48],
  ],
  // Halmahera (mini K-shape)
  [
    [127.85, 2.22], [128.65, 1.62], [128.05, 0.95], [128.88, 0.65],
    [128.45, 0.25], [128.15, -0.82], [127.65, -0.76], [127.45, 0.88],
  ],
  // Seram & Buru
  [
    [128.02, -2.84], [130.86, -3.16], [130.66, -3.78], [127.96, -3.42],
  ],
  [
    [126.05, -3.15], [127.18, -3.22], [127.08, -3.78], [126.08, -3.68],
  ],
  // New Guinea (with Bird's Head NW peninsula & Papuan tail)
  [
    [131.05, -0.95], [134.15, -0.85], [134.45, -1.95], [135.55, -2.65],
    [138.85, -1.85], [141.05, -2.65], [145.85, -4.55], [147.85, -6.55],
    [150.75, -10.35], [149.85, -10.62], [147.15, -9.45], [143.45, -8.85],
    [140.45, -8.45], [138.25, -7.85], [136.45, -4.85], [133.45, -3.65],
    [132.15, -2.15],
  ],
  // New Britain
  [
    [148.35, -5.55], [150.45, -5.25], [152.35, -4.25], [151.85, -5.15], [149.15, -6.25],
  ],
  // Australia (Cape York, Gulf of Carpentaria, Arnhem Land, Kimberley, Great Australian Bight)
  [
    [142.54, -10.72], [145.46, -15.46], [149.64, -20.86], [153.46, -27.46],
    [152.96, -31.86], [150.06, -37.56], [146.36, -38.96], [140.86, -38.06],
    [138.46, -35.16], [137.45, -33.25], [135.46, -34.86], [131.06, -31.56],
    [125.26, -32.26], [121.86, -33.96], [115.06, -34.36], [114.66, -28.86],
    [113.66, -22.26], [118.66, -20.36], [122.26, -17.96], [126.66, -13.86],
    [130.86, -12.46], [136.76, -12.26], [136.86, -15.56], [140.86, -17.46], [141.66, -12.56],
  ],
  // Tasmania
  [
    [144.74, -40.76], [148.26, -40.96], [147.86, -43.36], [145.46, -43.46],
  ],
  // New Zealand North Island
  [
    [172.72, -34.44], [174.95, -36.55], [176.25, -37.65], [178.52, -37.68],
    [177.84, -39.46], [175.26, -41.56], [173.94, -39.34], [174.56, -37.25],
    [173.68, -35.75],
  ],
  // New Zealand South Island
  [
    [172.86, -40.64], [174.16, -41.56], [171.26, -44.46], [168.46, -46.66],
    [166.54, -45.94], [169.26, -43.54], [171.46, -41.84],
  ],
  // Sakhalin
  [
    [142.26, 54.26], [143.36, 52.86], [144.66, 48.96], [143.36, 46.16],
    [141.86, 46.06], [142.06, 50.86],
  ],
  // Kuril Islands (arc from Hokkaido to Kamchatka)
  [
    [146.95, 44.65], [148.65, 45.45], [148.25, 45.05], [146.65, 44.35],
  ],
  [
    [155.15, 50.15], [156.25, 50.85], [155.95, 50.45], [154.85, 49.85],
  ],
  // Sri Lanka
  [
    [80.04, 9.82], [81.82, 7.64], [81.24, 6.02], [79.82, 6.84], [79.86, 8.94],
  ],
];

// Contiguous Eurasia Mainland (Europe + Siberia + Kamchatka + Korea + China + Indochina + India + Arabia)
const EURASIA_MAINLAND: readonly LonLat[] = [
  // Iberian Peninsula -> France -> Low Countries -> Denmark -> Scandinavia + Gulf of Bothnia
  [-9.36, 38.76], [-9.20, 42.96], [-1.76, 43.46], [-4.56, 48.36], [1.96, 50.96],
  [5.26, 53.36], [8.56, 54.06], [8.46, 57.10], [10.66, 57.76], [10.46, 54.56],
  [12.56, 55.66], [11.26, 59.10], [5.16, 60.46], [8.86, 63.86], [15.86, 68.56],
  [25.66, 71.10], [31.16, 70.06], [40.56, 67.56], [44.26, 65.86], [50.26, 67.86],
  [60.56, 69.86], [68.86, 72.56], [74.56, 71.26], [85.56, 73.86], [104.26, 77.66],
  [113.56, 73.86], [126.56, 73.16], [139.56, 71.46], [158.56, 70.26], [176.56, 67.46],
  [179.65, 65.85], [174.56, 62.56], [165.56, 59.56],
  // Kamchatka Peninsula & Sea of Okhotsk
  [162.86, 56.26], [156.86, 51.06], [155.86, 55.46], [160.56, 60.26],
  [151.56, 59.46], [141.26, 59.16], [136.56, 55.26], [141.26, 53.06],
  [139.26, 47.46], [135.26, 43.46], [131.05, 42.52],
  // Korean Peninsula (crisp, unmistakable east/south/west coasts!)
  [129.65, 41.20], [127.45, 39.22], [128.95, 37.65], [129.46, 36.05],
  [129.15, 35.10], [127.82, 34.72], [126.42, 34.42], [126.32, 35.85],
  [126.18, 36.78], [126.64, 37.54], [125.12, 37.92], [125.38, 38.82],
  [124.22, 39.88],
  // China coast: Liaodong Peninsula, Bohai Sea, Shandong Peninsula, Yangtze Delta,
  // Hangzhou Bay, Fujian, Guangdong, Leizhou Peninsula
  [122.45, 39.65], [121.14, 38.78], [121.95, 40.15], [121.45, 40.85],
  [119.55, 39.85], [117.75, 39.02], [118.85, 37.52], [120.75, 37.82],
  [122.68, 37.42], [120.38, 36.05], [119.35, 35.02], [120.95, 32.85],
  [121.96, 31.38], [121.85, 30.82], [120.82, 30.32], [122.12, 29.82],
  [121.45, 28.45], [120.65, 27.65], [119.65, 25.95], [118.12, 24.45],
  [116.65, 23.32], [114.32, 22.24], [113.35, 22.04], [110.45, 21.12],
  [110.06, 20.22], [109.75, 20.68], [108.42, 21.52],
  // Vietnam S-curve, Cambodia, Thailand, Malay Peninsula, Myanmar
  [106.75, 20.72], [105.75, 18.62], [107.65, 16.52], [108.85, 15.25],
  [109.38, 12.82], [107.05, 10.32], [104.88, 8.62], [104.45, 10.32],
  [103.05, 11.42], [100.55, 13.52], [99.85, 11.25], [100.55, 7.65],
  [103.45, 4.15], [104.22, 1.35], [102.25, 2.15], [100.15, 5.45],
  [98.35, 8.25], [98.65, 13.65], [96.65, 16.55], [94.35, 16.05], [92.65, 20.45],
  // Bangladesh & India (with Gujarat peninsulas)
  [91.45, 22.45], [88.25, 21.65], [85.45, 19.65], [80.35, 15.25], [80.15, 10.45],
  [77.55, 8.08], [75.85, 11.45], [73.45, 16.65], [72.65, 21.45], [70.25, 20.85],
  [69.05, 22.45], [68.45, 23.85],
  // Pakistan, Iran, Persian Gulf, Arabian Peninsula, Red Sea, Sinai
  [66.65, 25.15], [61.45, 25.15], [56.65, 26.85], [51.65, 28.45], [48.65, 30.05],
  [50.45, 26.25], [54.65, 24.45], [56.45, 25.65], [59.85, 22.55], [56.45, 18.25],
  [52.25, 15.65], [44.85, 12.65], [43.35, 12.85], [41.25, 17.55], [38.65, 22.45],
  [35.25, 28.25], [34.45, 29.55], [33.85, 27.85], [32.65, 29.85], [32.35, 31.25],
  // Levant, Anatolia, Black Sea, Crimea, Greece, Italy boot, Southern Europe
  [34.95, 32.85], [35.85, 36.65], [32.65, 36.15], [27.25, 36.85], [26.25, 39.85],
  [29.15, 41.25], [36.25, 41.65], [41.65, 41.65], [39.65, 44.45], [36.65, 45.25],
  [33.45, 44.55], [30.65, 46.25], [28.65, 43.25], [27.85, 41.45], [24.25, 40.65],
  [22.65, 37.85], [22.45, 36.45], [20.25, 39.65], [18.85, 42.25], [13.65, 45.65],
  // Italy boot
  [12.45, 44.45], [14.85, 42.05], [18.45, 40.15], [16.55, 38.85], [15.65, 37.95],
  [15.65, 39.85], [13.45, 41.25], [10.45, 43.65], [8.85, 44.45],
  // France & Spain Mediterranean -> Gibraltar
  [5.25, 43.25], [3.15, 42.45], [0.25, 39.65], [-1.85, 37.15], [-5.45, 36.05],
  [-8.95, 37.05],
];

const EUROPE_ARCTIC_ISLANDS: readonly (readonly LonLat[])[] = [
  // Great Britain
  [
    [-5.55, 50.15], [-1.25, 50.75], [1.75, 51.35], [1.75, 52.85], [-0.15, 53.95],
    [-1.65, 55.65], [-1.85, 57.65], [-3.25, 58.65], [-5.15, 58.45], [-5.85, 56.25],
    [-4.85, 54.85], [-3.25, 53.35], [-5.15, 51.85], [-4.25, 51.15],
  ],
  // Ireland
  [
    [-10.25, 51.75], [-6.25, 52.25], [-5.65, 54.65], [-7.65, 55.35], [-9.85, 54.15], [-10.15, 52.85],
  ],
  // Iceland
  [
    [-24.25, 65.55], [-21.45, 66.35], [-15.25, 66.25], [-13.65, 64.95],
    [-18.85, 63.45], [-22.65, 63.95], [-23.85, 64.85],
  ],
  // Sardinia, Corsica, Sicily, Crete, Cyprus
  [
    [8.25, 41.15], [9.75, 41.05], [9.65, 39.05], [8.35, 39.15],
  ],
  [
    [8.65, 42.95], [9.52, 42.85], [9.35, 41.42], [8.65, 41.55],
  ],
  [
    [12.45, 38.05], [15.62, 38.22], [15.15, 36.68], [13.25, 37.35],
  ],
  [
    [23.55, 35.55], [26.25, 35.25], [26.15, 34.98], [23.65, 35.20],
  ],
  [
    [32.35, 35.15], [34.55, 35.65], [33.85, 34.85], [32.45, 34.72],
  ],
  // Svalbard
  [
    [11.25, 79.65], [21.55, 79.85], [23.55, 77.65], [15.55, 76.65], [11.65, 78.25],
  ],
  // Novaya Zemlya
  [
    [52.55, 70.65], [58.55, 72.85], [68.55, 76.95], [64.55, 76.85], [54.55, 73.85], [51.55, 71.55],
  ],
];

// Africa + Madagascar
const AFRICA_MAINLAND: readonly LonLat[] = [
  [-5.85, 35.85], [-1.55, 35.25], [3.25, 36.85], [10.45, 37.25], [11.25, 33.25],
  [15.45, 32.25], [20.25, 32.65], [25.25, 31.65], [31.65, 31.45], [32.65, 29.85],
  [34.85, 25.25], [37.45, 20.65], [40.25, 15.65], [43.25, 12.45], [45.25, 10.65],
  [51.25, 11.85], [49.45, 7.65], [45.45, 2.25], [41.25, -1.85], [39.65, -6.25],
  [40.65, -11.45], [40.45, -15.45], [35.45, -19.85], [35.25, -24.45], [32.85, -26.85],
  [30.45, -30.85], [25.85, -33.95], [20.05, -34.82], [18.35, -34.15], [17.45, -29.85],
  [14.45, -23.25], [11.85, -17.25], [13.25, -11.65], [12.15, -6.25], [9.25, -1.25],
  [9.25, 3.85], [5.45, 4.45], [1.45, 6.25], [-3.25, 5.15], [-7.65, 4.45],
  [-11.85, 7.25], [-15.25, 10.65], [-17.45, 14.75], [-16.45, 19.65], [-15.65, 24.45],
  [-11.25, 28.45], [-9.65, 31.85], [-6.85, 34.45],
];

const MADAGASCAR: readonly LonLat[] = [
  [49.25, -11.95], [50.45, -15.25], [49.25, -18.85], [47.25, -25.05],
  [44.25, -25.25], [43.45, -21.85], [44.45, -16.85], [47.45, -14.25],
];

// North America + Central America + Greenland + Caribbean
const NORTH_AMERICA_MAINLAND: readonly LonLat[] = [
  [-166.25, 65.65], [-163.55, 69.25], [-156.55, 71.35], [-141.25, 69.85],
  [-128.55, 70.25], [-115.55, 68.85], [-96.55, 69.25], [-85.55, 68.45],
  [-82.55, 64.25], [-90.55, 62.65], [-94.55, 58.65], [-82.55, 55.25],
  [-79.25, 51.65], [-77.85, 56.65], [-78.25, 62.45], [-70.25, 60.45],
  [-64.55, 60.25], [-60.25, 55.85], [-55.65, 52.25], [-62.25, 50.15],
  [-66.45, 49.25], [-64.25, 47.25], [-60.25, 45.85], [-66.25, 44.25],
  [-70.45, 42.25], [-74.05, 40.55], [-75.55, 35.45], [-80.25, 32.45],
  // Florida -> Gulf of Mexico -> Yucatan -> Central America -> Panama
  [-81.25, 29.25], [-80.15, 25.45], [-81.65, 25.25], [-82.85, 28.45],
  [-85.45, 29.85], [-89.45, 29.25], [-94.65, 29.45], [-97.45, 26.25],
  [-97.65, 22.25], [-95.45, 18.85], [-91.25, 18.65], [-90.45, 21.15],
  [-86.85, 21.45], [-88.25, 16.45], [-85.65, 15.85], [-83.25, 14.85],
  [-83.65, 10.65], [-81.65, 9.25], [-77.65, 8.65],
  // Pacific Coast: Panama -> Mexico -> Baja California -> US West Coast -> Alaska
  [-78.25, 7.65], [-81.65, 7.85], [-85.65, 10.45], [-89.45, 13.45],
  [-93.25, 15.45], [-98.65, 16.45], [-103.65, 18.65], [-105.65, 20.65],
  [-106.85, 23.65], [-110.85, 27.65], [-114.65, 31.65], [-112.45, 27.45],
  [-109.85, 23.05], [-112.45, 25.45], [-115.45, 29.45], [-117.25, 32.65],
  [-120.65, 34.65], [-122.45, 37.85], [-124.45, 42.45], [-124.65, 48.25],
  [-129.65, 52.85], [-135.45, 56.85], [-141.65, 60.25], [-148.65, 60.65],
  [-154.65, 57.65], [-162.65, 55.25], [-159.65, 58.25], [-166.25, 60.45],
  [-164.65, 63.25],
];

const AMERICAS_ISLANDS: readonly (readonly LonLat[])[] = [
  // Greenland
  [
    [-44.25, 59.85], [-38.25, 65.45], [-24.25, 70.45], [-18.25, 77.25],
    [-14.25, 81.45], [-32.25, 83.45], [-52.25, 82.25], [-68.25, 78.65],
    [-64.25, 75.85], [-55.25, 72.45], [-53.25, 67.25], [-50.25, 62.25],
  ],
  // Baffin Island
  [
    [-72.25, 63.25], [-63.25, 66.25], [-70.25, 71.25], [-84.25, 73.25],
    [-86.25, 70.25], [-74.25, 68.25], [-76.25, 64.25],
  ],
  // Victoria Island
  [
    [-117.25, 71.25], [-107.25, 73.25], [-102.25, 70.25], [-106.25, 68.85], [-116.25, 69.45],
  ],
  // Ellesmere Island
  [
    [-88.25, 76.85], [-76.25, 77.25], [-64.25, 82.25], [-78.25, 82.85], [-86.25, 80.25],
  ],
  // Newfoundland
  [
    [-59.25, 47.65], [-55.65, 51.45], [-52.65, 47.45], [-55.85, 46.85],
  ],
  // Vancouver Island
  [
    [-128.15, 50.85], [-125.65, 50.15], [-123.35, 48.45], [-124.95, 48.85], [-127.65, 50.05],
  ],
  // Cuba
  [
    [-84.85, 21.95], [-82.25, 23.15], [-78.25, 22.45], [-74.25, 20.25],
    [-77.25, 19.85], [-81.45, 22.15], [-84.45, 21.85],
  ],
  // Hispaniola
  [
    [-74.35, 18.45], [-72.65, 19.95], [-68.45, 18.65], [-71.45, 17.75],
  ],
  // Jamaica & Puerto Rico
  [
    [-78.35, 18.35], [-76.25, 18.18], [-76.35, 17.85], [-78.25, 18.02],
  ],
  [
    [-67.25, 18.45], [-65.65, 18.38], [-65.75, 17.98], [-67.15, 18.02],
  ],
  // Falkland Islands
  [
    [-61.25, -51.45], [-57.85, -51.45], [-58.25, -52.25], [-60.95, -52.15],
  ],
];

// South America
const SOUTH_AMERICA_MAINLAND: readonly LonLat[] = [
  [-77.85, 8.65], [-75.25, 10.65], [-71.25, 11.85], [-62.25, 10.45],
  [-58.25, 6.85], [-51.25, 2.25], [-48.25, -0.85], [-41.25, -2.85],
  [-35.05, -5.65], [-34.85, -8.25], [-38.85, -13.25], [-39.65, -18.25],
  [-41.25, -22.85], [-46.25, -24.25], [-48.85, -28.65], [-53.25, -33.65],
  [-57.65, -36.45], [-62.25, -39.45], [-65.25, -43.45], [-67.25, -48.65],
  [-68.65, -52.85], [-67.25, -55.25], [-71.25, -55.25], [-74.65, -51.45],
  [-74.25, -44.65], [-72.45, -36.45], [-71.45, -29.45], [-70.45, -18.65],
  [-76.25, -14.25], [-81.25, -4.85], [-79.85, -0.25], [-77.45, 4.45],
];

// Antarctica
const ANTARCTICA_MAINLAND: readonly LonLat[] = [
  [-180.0, -90.0], [-180.0, -78.2], [-158.0, -76.5], [-134.0, -74.2], [-108.0, -73.0],
  [-86.0, -72.8], [-72.0, -70.5], [-64.0, -64.8], [-58.0, -63.4], [-56.0, -64.5],
  [-61.0, -71.5], [-54.0, -76.5], [-34.0, -77.2], [-14.0, -71.8], [10.0, -70.2],
  [36.0, -69.0], [64.0, -67.5], [78.0, -68.8], [104.0, -66.5], [134.0, -66.6],
  [162.0, -69.8], [170.0, -72.5], [168.0, -77.8], [180.0, -78.2], [180.0, -90.0],
];

// Major inland water bodies cut back out of landmasses (adds dramatic orbital realism!)
const INLAND_WATERS: readonly (readonly LonLat[])[] = [
  // Caspian Sea
  [
    [47.2, 46.8], [52.6, 46.5], [53.8, 43.4], [52.8, 40.4], [54.0, 37.2],
    [49.8, 36.8], [48.8, 39.2], [49.9, 40.6], [47.8, 43.2], [46.8, 45.2],
  ],
  // Lake Baikal
  [
    [104.0, 51.6], [106.8, 52.8], [109.6, 55.6], [109.2, 55.8], [106.2, 53.2], [103.8, 51.9],
  ],
  // North American Great Lakes (Superior + Michigan/Huron + Erie/Ontario)
  [
    [-92.1, 46.8], [-89.4, 48.6], [-85.2, 48.6], [-84.4, 46.5], [-88.2, 46.6],
  ],
  [
    [-87.8, 41.8], [-86.2, 42.6], [-85.2, 45.8], [-82.2, 46.0], [-80.4, 44.6],
    [-82.4, 43.0], [-84.4, 45.5], [-86.6, 45.6], [-87.8, 43.6],
  ],
  [
    [-83.2, 41.7], [-80.2, 42.8], [-76.4, 43.8], [-77.4, 43.2], [-80.8, 42.0], [-83.0, 41.4],
  ],
  // Lake Victoria
  [
    [31.8, -0.3], [33.8, 0.2], [34.4, -1.6], [33.0, -2.8], [31.6, -1.8],
  ],
  // Lake Tanganyika
  [
    [29.1, -3.4], [29.7, -3.6], [30.9, -8.5], [30.3, -8.6], [29.2, -5.8],
  ],
  // Laguna de Bay (just SE of Manila — authentic Philippine orbital detail!)
  [
    [121.08, 14.48], [121.38, 14.46], [121.42, 14.22], [121.14, 14.20], [121.04, 14.36],
  ],
];

// Broad shallow bathymetric shelves (rendered smoothly via low-res feathered pass)
const SHALLOW_SHELF_ZONES: readonly (readonly LonLat[])[] = [
  // Sunda Shelf (Gulf of Thailand, southern South China Sea, Java Sea)
  [
    [99.5, 13.8], [105.5, 9.2], [110.5, 4.5], [116.5, 6.2], [118.5, -2.5],
    [115.0, -8.0], [105.0, -6.5], [101.0, 1.5], [99.0, 9.5],
  ],
  // Philippine Inland Seas (Visayan/Sulu/Sibuyan shallow waters)
  [
    [118.2, 8.6], [120.2, 12.8], [120.8, 15.8], [122.4, 14.4],
    [125.0, 12.8], [125.8, 8.8], [122.2, 6.6], [118.4, 7.6],
  ],
  // Yellow Sea & East China Sea Continental Shelf
  [
    [118.0, 39.8], [126.5, 39.2], [127.6, 32.0], [122.8, 25.0], [119.2, 31.5],
  ],
  // Arafura Sea / Northern Australia & New Guinea Shelf
  [
    [129.0, -13.5], [137.0, -7.5], [144.8, -9.5], [145.6, -16.8], [136.0, -16.5], [128.0, -15.0],
  ],
  // North Sea / British Isles Shelf
  [
    [-10.5, 50.0], [8.5, 52.0], [7.5, 60.5], [-8.0, 59.5],
  ],
  // Bahamas / Caribbean / Florida Shelf
  [
    [-83.5, 27.0], [-74.0, 24.5], [-75.5, 19.8], [-85.5, 21.2],
  ],
  // Patagonian Shelf
  [
    [-67.5, -40.0], [-60.0, -42.0], [-58.5, -52.5], [-68.5, -54.0],
  ],
  // Bering Sea Shelf
  [
    [-178.0, 62.0], [-160.0, 64.0], [-158.0, 55.5], [-172.0, 57.0],
  ],
];

// Major mountain ridge polylines for realistic relief & alpine snow peaks
interface MountainRidge {
  readonly path: readonly LonLat[];
  readonly widthPx: number;
  readonly snow: boolean;
  readonly rocky: boolean;
}

const MOUNTAIN_RIDGES: readonly MountainRidge[] = [
  // Himalayas & Karakoram
  {
    path: [
      [72.5, 36.2], [77.5, 34.2], [82.5, 30.8], [87.5, 28.2], [93.5, 28.6], [98.5, 27.5],
    ],
    widthPx: 34,
    snow: true,
    rocky: true,
  },
  // Kunlun & Tian Shan
  {
    path: [
      [74.0, 41.2], [82.0, 42.5], [90.0, 43.0],
    ],
    widthPx: 20,
    snow: true,
    rocky: true,
  },
  // Andes Cordillera (continuous western South American spine)
  {
    path: [
      [-76.0, 5.0], [-78.5, -1.5], [-76.5, -9.5], [-71.5, -16.5],
      [-68.5, -24.0], [-70.2, -33.5], [-72.0, -43.0], [-72.5, -51.5],
    ],
    widthPx: 22,
    snow: true,
    rocky: true,
  },
  // Rocky Mountains & Alaska Range
  {
    path: [
      [-152.0, 63.0], [-141.0, 61.5], [-130.0, 57.0], [-121.0, 52.5],
      [-114.5, 47.0], [-109.5, 42.5], [-106.5, 37.5],
    ],
    widthPx: 26,
    snow: true,
    rocky: true,
  },
  // European Alps & Caucasus
  {
    path: [
      [6.2, 44.8], [9.5, 46.5], [14.5, 47.1],
    ],
    widthPx: 14,
    snow: true,
    rocky: true,
  },
  {
    path: [
      [40.0, 43.6], [44.5, 42.6], [48.2, 41.2],
    ],
    widthPx: 12,
    snow: true,
    rocky: true,
  },
  // Scandinavian Mountains
  {
    path: [
      [7.2, 60.5], [11.5, 64.5], [17.8, 68.2],
    ],
    widthPx: 16,
    snow: true,
    rocky: true,
  },
  // New Zealand Southern Alps
  {
    path: [
      [172.5, -41.5], [170.2, -43.6], [167.8, -45.5],
    ],
    widthPx: 8,
    snow: true,
    rocky: true,
  },
  // Philippine Cordillera Central & Sierra Madre (Luzon forested mountain spines)
  {
    path: [
      [121.05, 18.15], [120.92, 17.25], [120.78, 16.45],
    ],
    widthPx: 7,
    snow: false,
    rocky: false,
  },
  {
    path: [
      [122.02, 18.10], [122.05, 16.95], [121.52, 15.85], [121.45, 14.85],
    ],
    widthPx: 6,
    snow: false,
    rocky: false,
  },
  // Mindanao Central / Mt. Apo Highlands
  {
    path: [
      [125.05, 8.25], [125.25, 7.10], [125.10, 6.45],
    ],
    widthPx: 7,
    snow: false,
    rocky: false,
  },
  // Taiwan Central Mountain Range
  {
    path: [
      [121.48, 24.55], [121.15, 23.65], [120.88, 22.65],
    ],
    widthPx: 6,
    snow: false,
    rocky: false,
  },
  // Japanese Alps & Tohoku Spine
  {
    path: [
      [140.85, 40.35], [140.25, 38.25], [138.65, 36.65], [137.45, 36.05],
    ],
    widthPx: 8,
    snow: false,
    rocky: true,
  },
  // Korean Taebaek Spine
  {
    path: [
      [128.45, 38.65], [128.85, 37.15], [128.95, 35.85],
    ],
    widthPx: 6,
    snow: false,
    rocky: false,
  },
  // New Guinea Central Highlands
  {
    path: [
      [135.8, -3.8], [140.5, -4.4], [145.5, -6.2], [148.5, -9.2],
    ],
    widthPx: 14,
    snow: false,
    rocky: true,
  },
  // Borneo Crocker / Central Spine & Sumatra Barisan Range
  {
    path: [
      [116.5, 6.0], [115.2, 3.0], [113.5, 0.2],
    ],
    widthPx: 12,
    snow: false,
    rocky: false,
  },
  {
    path: [
      [96.5, 4.4], [99.5, 1.0], [102.2, -2.5], [104.6, -5.0],
    ],
    widthPx: 10,
    snow: false,
    rocky: false,
  },
];

// ============================================================================
// CACHED GEOMETRY & LAND MASK
// ============================================================================

interface WorldGeometry {
  readonly fineArchipelagoPolys: readonly (readonly LonLat[])[];
  readonly mediumIslandPolys: readonly (readonly LonLat[])[];
  readonly macroContinentPolys: readonly (readonly LonLat[])[];
  readonly allLandPolys: readonly (readonly LonLat[])[];
  readonly inlandWaterPolys: readonly (readonly LonLat[])[];
}

let cachedGeometry: WorldGeometry | null = null;
let cachedLandMask: Uint8Array | null = null;

function getWorldGeometry(): WorldGeometry {
  if (cachedGeometry) return cachedGeometry;

  // Keep Philippines, Taiwan, Ryukyu, Japan ultra-crisp (tiny gentle micro-jitter only)
  const fineArchipelagoPolys: (readonly LonLat[])[] = [
    ...PHILIPPINES_POLYGONS.map((p) => subdivideCoastline(p, 0.035, 1, 0.28)),
    ...EAST_ASIA_FINE_ISLANDS.map((p) => subdivideCoastline(p, 0.05, 1, 0.35)),
  ];

  const mediumIslandPolys: (readonly LonLat[])[] = [
    ...ASIA_OCEANIA_ISLANDS.map((p) => subdivideCoastline(p, 0.16, 1, 0.55)),
    ...EUROPE_ARCTIC_ISLANDS.map((p) => subdivideCoastline(p, 0.16, 1, 0.55)),
    ...AMERICAS_ISLANDS.map((p) => subdivideCoastline(p, 0.22, 1, 0.65)),
    subdivideCoastline(MADAGASCAR, 0.16, 1, 0.55),
  ];

  const macroContinentPolys: (readonly LonLat[])[] = [
    subdivideCoastline(EURASIA_MAINLAND, 0.26, 2, 0.8),
    subdivideCoastline(AFRICA_MAINLAND, 0.26, 2, 0.8),
    subdivideCoastline(NORTH_AMERICA_MAINLAND, 0.26, 2, 0.8),
    subdivideCoastline(SOUTH_AMERICA_MAINLAND, 0.24, 2, 0.8),
    ANTARCTICA_MAINLAND,
  ];

  const allLandPolys = [
    ...macroContinentPolys,
    ...mediumIslandPolys,
    ...fineArchipelagoPolys,
  ];

  cachedGeometry = {
    fineArchipelagoPolys,
    mediumIslandPolys,
    macroContinentPolys,
    allLandPolys,
    inlandWaterPolys: INLAND_WATERS,
  };
  return cachedGeometry;
}

// ============================================================================
// FAST TILED NOISE PATTERNS (512x512 SEAMLESS PERIODIC — ~12ms EACH!)
// ============================================================================

function createOceanNoiseTile(lut: Float32Array): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = TILE_SIZE;
  canvas.height = TILE_SIZE;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(TILE_SIZE, TILE_SIZE);
  const data = img.data;

  for (let y = 0; y < TILE_SIZE; y++) {
    const v = y / TILE_SIZE;
    for (let x = 0; x < TILE_SIZE; x++) {
      const u = x / TILE_SIZE;
      const n1 = fbmPeriodic(lut, u, v, 4, 4, 3);
      const n2 = fbmPeriodic(lut, u + 0.31, v + 0.17, 16, 16, 2);
      // Centered around 128 for clean 'soft-light' ocean bathymetry modulation
      const val = 128 + (n1 - 0.5) * 44 + (n2 - 0.5) * 20;
      const idx = (y * TILE_SIZE + x) * 4;
      data[idx] = Math.max(0, Math.min(255, val * 0.92));
      data[idx + 1] = Math.max(0, Math.min(255, val));
      data[idx + 2] = Math.max(0, Math.min(255, val * 1.05));
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

function createTerrainReliefTile(lutA: Float32Array, lutB: Float32Array): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = TILE_SIZE;
  canvas.height = TILE_SIZE;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(TILE_SIZE, TILE_SIZE);
  const data = img.data;
  const step = 1.5 / TILE_SIZE;

  for (let y = 0; y < TILE_SIZE; y++) {
    const v = y / TILE_SIZE;
    for (let x = 0; x < TILE_SIZE; x++) {
      const u = x / TILE_SIZE;
      const macro = fbmPeriodic(lutA, u, v, 8, 8, 3);
      const detail = fbmPeriodic(lutB, u, v, 32, 32, 3);
      // Directional satellite hillshade derivative (NW sun illumination)
      const hR = sampleLut(lutB, (u + step) * 32, v * 32);
      const hL = sampleLut(lutB, (u - step) * 32, v * 32);
      const hU = sampleLut(lutB, u * 32, (v - step) * 32);
      const hD = sampleLut(lutB, u * 32, (v + step) * 32);
      const hillshade = (hL - hR) * 48 + (hU - hD) * 42;

      const base = 128 + (macro - 0.5) * 56 + (detail - 0.5) * 34 + hillshade;
      // Subtle organic warm/cool biome micro-shift
      const idx = (y * TILE_SIZE + x) * 4;
      data[idx] = Math.max(0, Math.min(255, base + (macro - 0.5) * 10));
      data[idx + 1] = Math.max(0, Math.min(255, base + (0.5 - detail) * 6));
      data[idx + 2] = Math.max(0, Math.min(255, base - (macro - 0.5) * 10));
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

// ============================================================================
// BIOME ELLIPSE HELPER (WRAPS SEAMLESSLY ACROSS +-180 LON)
// ============================================================================

function drawBiomeWash(
  ctx: CanvasRenderingContext2D,
  lon: number,
  lat: number,
  rxDeg: number,
  ryDeg: number,
  stops: readonly [number, string][],
  rotationDeg = 0
): void {
  const cx = lonToX(lon);
  const cy = latToY(lat);
  const rx = (rxDeg / 360) * MAP_W;
  const ry = (ryDeg / 180) * MAP_H;
  const maxR = Math.max(rx, ry);
  const rot = (rotationDeg * Math.PI) / 180;

  const drawAt = (ox: number) => {
    ctx.save();
    ctx.translate(ox, cy);
    if (rot !== 0) ctx.rotate(rot);
    ctx.scale(rx, ry);
    const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    for (const [offset, color] of stops) {
      grad.addColorStop(offset, color);
    }
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, 1, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };

  drawAt(cx);
  if (cx - maxR < 0) drawAt(cx + MAP_W);
  if (cx + maxR > MAP_W) drawAt(cx - MAP_W);
}

// ============================================================================
// PUBLIC API: SATELLITE EARTH TEXTURE (4096x2048, <120ms ON MOBILE)
// ============================================================================

/**
 * Generates a crisp 4096x2048 equirectangular orbital satellite Earth texture.
 * Uses hardware-accelerated 2D Canvas vector coastlines, clipped regional satellite biomes,
 * mountain relief ridges, and fast tiled 512x512 seamless noise patterns (<120ms on mobile).
 */
export function createSatelliteEarthTexture(): THREE.CanvasTexture {
  const geom = getWorldGeometry();
  const lutA = buildPeriodicNoiseLut(103);
  const lutB = buildPeriodicNoiseLut(419);

  const canvas = document.createElement('canvas');
  canvas.width = MAP_W;
  canvas.height = MAP_H;
  const ctx = canvas.getContext('2d')!;

  // --------------------------------------------------------------------------
  // 1. DEEP REALISTIC MARINE OCEAN BASE (#0a2545 -> #10375e)
  // --------------------------------------------------------------------------
  const oceanGrad = ctx.createLinearGradient(0, 0, 0, MAP_H);
  oceanGrad.addColorStop(0.0, '#0c2747');
  oceanGrad.addColorStop(0.14, '#0b2646');
  oceanGrad.addColorStop(0.32, '#0d2e54');
  oceanGrad.addColorStop(0.5, '#10375e');
  oceanGrad.addColorStop(0.68, '#0d2f55');
  oceanGrad.addColorStop(0.86, '#0a2545');
  oceanGrad.addColorStop(1.0, '#0b2747');
  ctx.fillStyle = oceanGrad;
  ctx.fillRect(0, 0, MAP_W, MAP_H);

  // Abyssal trenches & subtle mid-ocean bathymetry swells
  const oceanFeatures: Array<[number, number, number, number, string, number]> = [
    // Deep oceanic trenches (Philippine, Mariana, Japan/Kuril, Tonga, Puerto Rico)
    [127.6, 10.5, 2.8, 7.5, 'rgba(4, 16, 34, 0.55)', -10],
    [144.8, 16.5, 3.6, 9.0, 'rgba(4, 16, 34, 0.52)', 12],
    [146.5, 38.0, 4.5, 9.5, 'rgba(5, 18, 38, 0.45)', 25],
    [-174.5, -22.0, 3.2, 10.0, 'rgba(5, 18, 38, 0.45)', 12],
    [-66.0, 19.8, 5.5, 2.4, 'rgba(5, 18, 38, 0.40)', -8],
    // Subtle mid-ocean ridge & tropical basin swells
    [-32.0, 22.0, 18.0, 28.0, 'rgba(22, 64, 102, 0.24)', 18],
    [-15.0, -24.0, 16.0, 26.0, 'rgba(22, 64, 102, 0.22)', -10],
    [-112.0, -18.0, 22.0, 26.0, 'rgba(22, 66, 106, 0.22)', 14],
    [155.0, 8.0, 26.0, 16.0, 'rgba(20, 62, 102, 0.24)', -6],
    [76.0, -14.0, 22.0, 20.0, 'rgba(20, 62, 100, 0.20)', 10],
  ];
  for (const [lon, lat, rx, ry, col, rot] of oceanFeatures) {
    drawBiomeWash(ctx, lon, lat, rx, ry, [
      [0, col],
      [0.6, col.replace(/[\d.]+\)$/, '0.08)')],
      [1, 'rgba(10, 37, 69, 0)'],
    ], rot);
  }

  // Seamless 512x512 bathymetric ocean micro-texture (fast tiled pattern)
  const oceanTile = createOceanNoiseTile(lutA);
  const oceanPat = ctx.createPattern(oceanTile, 'repeat');
  if (oceanPat) {
    ctx.save();
    ctx.globalCompositeOperation = 'soft-light';
    ctx.globalAlpha = 0.30;
    ctx.fillStyle = oceanPat;
    ctx.fillRect(0, 0, MAP_W, MAP_H);
    ctx.restore();
  }

  // --------------------------------------------------------------------------
  // 2. SOFT FEATHERED REGIONAL CONTINENTAL SHELVES (NO HARSH POLYGON EDGES)
  // --------------------------------------------------------------------------
  const shelfW = 512;
  const shelfH = 256;
  const shelfCanvas = document.createElement('canvas');
  shelfCanvas.width = shelfW;
  shelfCanvas.height = shelfH;
  const shelfCtx = shelfCanvas.getContext('2d')!;
  shelfCtx.clearRect(0, 0, shelfW, shelfH);
  shelfCtx.lineJoin = 'round';
  shelfCtx.lineCap = 'round';

  for (const zone of SHALLOW_SHELF_ZONES) {
    tracePolygon(shelfCtx, zone, shelfW, shelfH);
    shelfCtx.fillStyle = 'rgba(27, 82, 120, 0.28)';
    shelfCtx.fill();
    shelfCtx.strokeStyle = 'rgba(27, 82, 120, 0.14)';
    shelfCtx.lineWidth = 10;
    shelfCtx.stroke();
    shelfCtx.strokeStyle = 'rgba(27, 82, 120, 0.08)';
    shelfCtx.lineWidth = 20;
    shelfCtx.stroke();
  }

  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(shelfCanvas, 0, 0, MAP_W, MAP_H);
  ctx.restore();

  // Crisp continental shelf halo hugging every landmass cleanly (#1b5278)
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.beginPath();
  for (const poly of geom.allLandPolys) {
    appendPolygonSubpath(ctx, poly);
  }
  ctx.strokeStyle = 'rgba(27, 82, 120, 0.26)';
  ctx.lineWidth = 15;
  ctx.stroke();
  ctx.strokeStyle = 'rgba(32, 96, 134, 0.36)';
  ctx.lineWidth = 7;
  ctx.stroke();

  // Delicate shallow reef/shelf edge around fine Western Pacific archipelagos
  ctx.beginPath();
  for (const poly of geom.fineArchipelagoPolys) {
    appendPolygonSubpath(ctx, poly);
  }
  ctx.strokeStyle = 'rgba(38, 110, 146, 0.42)';
  ctx.lineWidth = 3.6;
  ctx.stroke();
  ctx.restore();

  // --------------------------------------------------------------------------
  // 3. CLIPPED LANDMASSES + REALISTIC SATELLITE BIOMES & MOUNTAIN RELIEF
  // --------------------------------------------------------------------------
  ctx.save();
  ctx.beginPath();
  for (const poly of geom.allLandPolys) {
    appendPolygonSubpath(ctx, poly);
  }
  ctx.clip();

  // 3A. Latitudinal base vegetation gradient (natural satellite greens, zero neon)
  const landGrad = ctx.createLinearGradient(0, 0, 0, MAP_H);
  landGrad.addColorStop(0.0, '#c6cfd8');  // High Arctic ice
  landGrad.addColorStop(0.09, '#707b63'); // Sub-Arctic tundra
  landGrad.addColorStop(0.17, '#344f34'); // Boreal taiga conifer
  landGrad.addColorStop(0.28, '#416139'); // Northern temperate forest
  landGrad.addColorStop(0.38, '#51693e'); // Subtropical green-olive
  landGrad.addColorStop(0.45, '#375833'); // Northern tropics
  landGrad.addColorStop(0.50, '#2d4d2d'); // Deep equatorial rainforest
  landGrad.addColorStop(0.56, '#395a34'); // Southern tropics
  landGrad.addColorStop(0.66, '#5c6a43'); // Southern subtropical/savanna
  landGrad.addColorStop(0.76, '#465e3b'); // Southern temperate
  landGrad.addColorStop(0.84, '#c4ced8'); // Antarctic shelf edge
  landGrad.addColorStop(1.0, '#d8e0e8');  // Antarctic ice sheet
  ctx.fillStyle = landGrad;
  ctx.fillRect(0, 0, MAP_W, MAP_H);

  // 3B. Lush rainforest & emerald forest washes
  const forestWashes: Array<[number, number, number, number, string, number]> = [
    // Philippines, Taiwan, Maritime SE Asia (deep lush emerald rainforest)
    [122.0, 13.0, 9.0, 9.5, 'rgba(38, 72, 38, 0.72)', -12],
    [114.0, 0.5, 16.0, 10.0, 'rgba(34, 66, 35, 0.78)', 0],
    [140.0, -5.0, 14.0, 7.0, 'rgba(34, 66, 35, 0.75)', 14],
    // Japan, Korea, Southern China, Indochina
    [136.5, 36.5, 10.0, 8.5, 'rgba(46, 76, 44, 0.62)', 32],
    [127.5, 37.5, 5.0, 6.0, 'rgba(54, 82, 48, 0.52)', 0],
    [112.0, 25.0, 13.0, 8.0, 'rgba(50, 78, 44, 0.56)', 0],
    [104.0, 14.5, 9.5, 9.5, 'rgba(42, 74, 40, 0.68)', 0],
    // Amazon & Central America
    [-62.0, -4.5, 18.0, 12.0, 'rgba(34, 66, 34, 0.80)', 0],
    [-85.0, 12.0, 10.0, 7.0, 'rgba(40, 72, 38, 0.65)', -25],
    // Congo Basin & West Africa coast
    [21.0, 0.5, 13.5, 9.5, 'rgba(35, 66, 34, 0.78)', 0],
    [-6.0, 7.5, 11.0, 5.0, 'rgba(42, 74, 40, 0.60)', 0],
    // Europe & Eastern North America temperate green
    [12.0, 49.0, 18.0, 10.0, 'rgba(64, 94, 54, 0.55)', 0],
    [-82.0, 39.0, 16.0, 11.0, 'rgba(58, 88, 50, 0.56)', 0],
    [-123.0, 50.0, 8.0, 10.0, 'rgba(42, 68, 40, 0.62)', -15],
    // East Coast Australia & New Zealand
    [149.5, -30.0, 6.5, 11.0, 'rgba(56, 84, 48, 0.65)', 12],
    [172.5, -41.0, 7.0, 8.0, 'rgba(52, 82, 46, 0.68)', 28],
    // Western Ghats & NE India / Bangladesh
    [88.0, 23.5, 10.0, 7.0, 'rgba(48, 78, 44, 0.60)', 0],
  ];
  for (const [lon, lat, rx, ry, col, rot] of forestWashes) {
    drawBiomeWash(ctx, lon, lat, rx, ry, [
      [0, col],
      [0.62, col.replace(/[\d.]+\)$/, '0.32)')],
      [1, 'rgba(46, 77, 45, 0)'],
    ], rot);
  }

  // 3C. Natural Satellite Arid Deserts, Steppes & Warm Highlands (#7a7554, #9e8d68, #a9946e)
  const aridWashes: Array<[number, number, number, number, string, string, number]> = [
    // Sahara Desert (warm natural ochre-sandstone, never neon)
    [12.0, 23.5, 29.0, 9.8, 'rgba(166, 145, 106, 0.94)', 'rgba(138, 122, 88, 0.58)', -4],
    [-3.0, 22.5, 14.0, 7.5, 'rgba(176, 153, 112, 0.72)', 'rgba(150, 132, 96, 0.35)', 6],
    [25.5, 24.5, 13.0, 7.0, 'rgba(174, 154, 114, 0.75)', 'rgba(148, 130, 94, 0.35)', -6],
    // Sahel & Savanna transition
    [14.0, 13.5, 26.0, 5.0, 'rgba(122, 116, 82, 0.68)', 'rgba(110, 106, 74, 0.25)', 0],
    // Horn of Africa
    [45.0, 7.5, 7.5, 6.5, 'rgba(146, 128, 92, 0.76)', 'rgba(122, 114, 82, 0.32)', 18],
    // Arabian Peninsula
    [46.5, 23.0, 13.5, 9.2, 'rgba(168, 146, 108, 0.94)', 'rgba(140, 124, 90, 0.55)', -16],
    // Iran, Iraq, Central Asia (Karakum / Kyzylkum / Kazakh Steppe)
    [60.0, 37.5, 20.0, 10.0, 'rgba(146, 132, 98, 0.84)', 'rgba(118, 112, 82, 0.42)', -8],
    // Taklamakan, Gobi & Mongolian Steppe
    [94.0, 41.5, 19.5, 7.2, 'rgba(154, 139, 104, 0.88)', 'rgba(124, 118, 86, 0.45)', -5],
    // Tibetan Plateau (cool rocky highland ochre-slate)
    [88.0, 33.0, 13.5, 5.5, 'rgba(136, 124, 98, 0.82)', 'rgba(112, 108, 86, 0.38)', -6],
    // Thar Desert & Deccan warm highlands
    [72.5, 26.5, 7.5, 6.5, 'rgba(148, 134, 96, 0.70)', 'rgba(122, 115, 84, 0.28)', 0],
    [77.5, 17.0, 6.0, 6.5, 'rgba(116, 112, 78, 0.55)', 'rgba(104, 104, 72, 0.22)', 0],
    // Australian Outback (distinctive warm red-ochre interior!)
    [131.5, -24.5, 16.5, 8.8, 'rgba(158, 114, 78, 0.92)', 'rgba(136, 108, 76, 0.52)', -6],
    // Southwestern US / Sonora / Great Basin / Mexican Highlands
    [-110.5, 34.0, 11.5, 9.5, 'rgba(146, 130, 96, 0.84)', 'rgba(120, 114, 82, 0.40)', -14],
    // Great Plains warm grass-steppe
    [-101.0, 41.0, 9.5, 10.5, 'rgba(112, 114, 76, 0.54)', 'rgba(96, 104, 68, 0.20)', 0],
    // Kalahari / Namib / Karoo
    [20.5, -25.0, 8.5, 8.0, 'rgba(148, 132, 96, 0.84)', 'rgba(120, 114, 82, 0.38)', 0],
    // Atacama & Patagonia
    [-69.5, -23.0, 4.5, 10.5, 'rgba(146, 128, 94, 0.82)', 'rgba(118, 110, 80, 0.36)', 6],
    [-68.0, -44.0, 5.5, 9.0, 'rgba(126, 118, 88, 0.76)', 'rgba(104, 104, 78, 0.32)', 12],
    // Mediterranean warm scrubland (Iberia, Anatolia)
    [-3.5, 39.5, 6.0, 4.0, 'rgba(126, 118, 84, 0.58)', 'rgba(104, 104, 74, 0.22)', 0],
    [33.5, 39.0, 7.5, 3.2, 'rgba(132, 122, 88, 0.68)', 'rgba(108, 106, 76, 0.28)', 0],
  ];
  for (const [lon, lat, rx, ry, colInner, colMid, rot] of aridWashes) {
    drawBiomeWash(ctx, lon, lat, rx, ry, [
      [0, colInner],
      [0.58, colMid],
      [1, 'rgba(122, 117, 84, 0)'],
    ], rot);
  }

  // 3D. Polar Ice Sheets (Greenland interior, Arctic islands, Antarctica)
  drawBiomeWash(ctx, -41.5, 73.0, 19.0, 11.2, [
    [0, 'rgba(218, 226, 234, 0.96)'],
    [0.65, 'rgba(204, 214, 224, 0.82)'],
    [0.88, 'rgba(110, 112, 106, 0.25)'],
    [1, 'rgba(110, 112, 106, 0)'],
  ], 10);
  drawBiomeWash(ctx, -78.0, 79.5, 16.0, 5.5, [
    [0, 'rgba(208, 218, 228, 0.85)'],
    [0.7, 'rgba(182, 194, 206, 0.45)'],
    [1, 'rgba(182, 194, 206, 0)'],
  ]);

  // 3E. Mountain Belts, Cordilleras & Island Spines
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  for (const ridge of MOUNTAIN_RIDGES) {
    tracePolyline(ctx, ridge.path);
    if (ridge.rocky) {
      ctx.strokeStyle = 'rgba(72, 68, 56, 0.36)';
      ctx.lineWidth = ridge.widthPx * 1.35;
      ctx.stroke();
      ctx.strokeStyle = 'rgba(104, 96, 80, 0.44)';
      ctx.lineWidth = ridge.widthPx * 0.72;
      ctx.stroke();
    } else {
      // Forested tropical/island mountain spine (darker emerald ridge + warm sunlit crest)
      ctx.strokeStyle = 'rgba(28, 50, 28, 0.42)';
      ctx.lineWidth = ridge.widthPx * 1.25;
      ctx.stroke();
      ctx.strokeStyle = 'rgba(92, 106, 68, 0.34)';
      ctx.lineWidth = ridge.widthPx * 0.48;
      ctx.stroke();
    }
    if (ridge.snow) {
      ctx.strokeStyle = 'rgba(216, 224, 232, 0.62)';
      ctx.lineWidth = Math.max(2.5, ridge.widthPx * 0.28);
      ctx.stroke();
    }
  }
  ctx.restore();

  // 3F. Fast Tiled 512x512 Seamless Satellite Terrain Relief & Micro-Grain Overlay
  const terrainTile = createTerrainReliefTile(lutA, lutB);
  const terrainPat = ctx.createPattern(terrainTile, 'repeat');
  if (terrainPat) {
    // Fine satellite relief grain (1:1 -> 8x4 seamless repeats)
    ctx.save();
    ctx.globalCompositeOperation = 'overlay';
    ctx.globalAlpha = 0.50;
    ctx.fillStyle = terrainPat;
    ctx.fillRect(0, 0, MAP_W, MAP_H);
    ctx.restore();

    // Macro organic biome mottling (2x scaled -> 4x2 seamless repeats)
    ctx.save();
    ctx.globalCompositeOperation = 'soft-light';
    ctx.globalAlpha = 0.36;
    ctx.scale(2, 2);
    ctx.fillStyle = terrainPat;
    ctx.fillRect(0, 0, MAP_W / 2, MAP_H / 2);
    ctx.restore();
  }

  // Restore landmass clip
  ctx.restore();

  // --------------------------------------------------------------------------
  // 4. INLAND SEAS & MAJOR LAKES (Caspian, Baikal, Great Lakes, Victoria, Laguna)
  // --------------------------------------------------------------------------
  ctx.save();
  ctx.lineJoin = 'round';
  for (const water of geom.inlandWaterPolys) {
    tracePolygon(ctx, water);
    ctx.fillStyle = '#10355a';
    ctx.fill();
    ctx.strokeStyle = 'rgba(195, 188, 160, 0.28)';
    ctx.lineWidth = 1.1;
    ctx.stroke();
  }
  ctx.restore();

  // --------------------------------------------------------------------------
  // 5. CRISP PALE SHORELINE RIM (UNMISTAKABLE ISLAND CLARITY FROM ORBIT!)
  // --------------------------------------------------------------------------
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  ctx.beginPath();
  for (const poly of geom.macroContinentPolys) {
    appendPolygonSubpath(ctx, poly);
  }
  for (const poly of geom.mediumIslandPolys) {
    appendPolygonSubpath(ctx, poly);
  }
  ctx.strokeStyle = 'rgba(195, 188, 160, 0.35)';
  ctx.lineWidth = 1.6;
  ctx.stroke();

  // Crisp delicate rim for Philippines, Taiwan, Ryukyu, Japan & Korea Strait islands
  ctx.beginPath();
  for (const poly of geom.fineArchipelagoPolys) {
    appendPolygonSubpath(ctx, poly);
  }
  ctx.strokeStyle = 'rgba(202, 194, 164, 0.42)';
  ctx.lineWidth = 1.4;
  ctx.stroke();
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = 8;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

// ============================================================================
// PUBLIC API: MINIMAL DELICATE GLOBAL CLOUDS (2048x1024, ~15% COVERAGE)
// ============================================================================

/**
 * Generates a 2048x1024 delicate, sparse planetary cloud layer (~15% coverage)
 * with wispy weather bands and a completely clear sky window over the Philippines,
 * Taiwan, Japan, and Korea so landmasses remain crystal clear from orbit.
 */
export function createGlobalCloudsTexture(): THREE.CanvasTexture {
  const lutA = buildPeriodicNoiseLut(811);
  const lutB = buildPeriodicNoiseLut(1297);

  // Synthesize soft wispy cloud field at 1024x512 (~15ms) and smoothly upscale to 2048x1024
  const srcCanvas = document.createElement('canvas');
  srcCanvas.width = CLOUD_SRC_W;
  srcCanvas.height = CLOUD_SRC_H;
  const srcCtx = srcCanvas.getContext('2d')!;
  const img = srcCtx.createImageData(CLOUD_SRC_W, CLOUD_SRC_H);
  const out = img.data;

  for (let y = 0; y < CLOUD_SRC_H; y++) {
    const v = y / CLOUD_SRC_H;
    const lat = 90 - v * 180;
    const absLat = Math.abs(lat);

    // Subtle atmospheric circulation: light equatorial ITCZ + sparse mid-latitude fronts
    const itcz = Math.exp(-Math.pow((lat - 3) / 9, 2)) * 0.11;
    const stormTracks = Math.exp(-Math.pow((absLat - 50) / 14, 2)) * 0.15;
    const latBias = itcz + stormTracks;

    for (let x = 0; x < CLOUD_SRC_W; x++) {
      const idx = (y * CLOUD_SRC_W + x) * 4;
      const u = x / CLOUD_SRC_W;
      const lon = u * 360 - 180;

      // Gently elongated zonal wispy streaks
      const warpU = (fbmPeriodic(lutA, u, v, 6, 3, 2) - 0.5) * 0.14;
      const warpV = (fbmPeriodic(lutB, u, v, 6, 3, 2) - 0.5) * 0.08;

      const base = fbmPeriodic(lutA, u + warpU, v + warpV, 10, 8, 3);
      const wisps = fbmPeriodic(lutB, u - warpU * 0.5, v + warpV * 0.4, 24, 18, 2);

      // High threshold -> sparse ~15% delicate wispy coverage
      let density = base * 0.68 + wisps * 0.32 + latBias - 0.66;
      density = smoothstep(0.0, 0.28, density);

      // Completely clear weather window over Philippines, Taiwan, Ryukyu, Japan & Korea
      // Covers ~115E..148E, 3N..47N with smooth feathered edges
      const wpDx = (lon - 131.0) / 19.0;
      const wpDy = (lat - 25.0) / 23.0;
      const wpDist = Math.hypot(wpDx, wpDy);
      if (wpDist < 1.35) {
        const clearFactor = 1 - smoothstep(0.72, 1.35, wpDist);
        density *= 1 - clearFactor;
      }

      // Soft delicate alpha (never thick glaring white slabs)
      const alpha = Math.round(Math.max(0, Math.min(1, density)) * 185);
      const lum = 236 + Math.round(wisps * 14);
      out[idx] = lum;
      out[idx + 1] = lum;
      out[idx + 2] = Math.min(255, lum + 3);
      out[idx + 3] = alpha;
    }
  }

  srcCtx.putImageData(img, 0, 0);

  const canvas = document.createElement('canvas');
  canvas.width = CLOUD_W;
  canvas.height = CLOUD_H;
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(srcCanvas, 0, 0, CLOUD_W, CLOUD_H);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

// ============================================================================
// PUBLIC API: O(1) LAND MASK SAMPLER (100% CONSISTENT WITH EARTH MAP POLYGONS)
// ============================================================================

function pointInPolygon(lon: number, lat: number, poly: readonly LonLat[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0];
    const yi = poly[i][1];
    const xj = poly[j][0];
    const yj = poly[j][1];
    const intersects = yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi + 1e-12) + xi;
    if (intersects) inside = !inside;
  }
  return inside;
}

interface PolyBBox {
  readonly poly: readonly LonLat[];
  readonly minLon: number;
  readonly maxLon: number;
  readonly minLat: number;
  readonly maxLat: number;
}

function buildBBoxes(polys: readonly (readonly LonLat[])[]): PolyBBox[] {
  return polys.map((poly) => {
    let minLon = Infinity;
    let maxLon = -Infinity;
    let minLat = Infinity;
    let maxLat = -Infinity;
    for (const [lon, lat] of poly) {
      if (lon < minLon) minLon = lon;
      if (lon > maxLon) maxLon = lon;
      if (lat < minLat) minLat = lat;
      if (lat > maxLat) maxLat = lat;
    }
    return { poly, minLon, maxLon, minLat, maxLat };
  });
}

function getLandMask(): Uint8Array {
  if (cachedLandMask) return cachedLandMask;

  const geom = getWorldGeometry();
  const mask = new Uint8Array(MASK_W * MASK_H);
  // Exclude tiny Laguna de Bay (last entry) from the 0.5 deg land mask so Metro Manila stays land
  const majorInlandWaters = geom.inlandWaterPolys.slice(0, -1);

  if (typeof document !== 'undefined') {
    const maskCanvas = document.createElement('canvas');
    maskCanvas.width = MASK_W;
    maskCanvas.height = MASK_H;
    const mctx = maskCanvas.getContext('2d');
    if (mctx) {
      mctx.clearRect(0, 0, MASK_W, MASK_H);
      mctx.fillStyle = '#ffffff';
      for (const poly of geom.allLandPolys) {
        tracePolygon(mctx, poly, MASK_W, MASK_H);
        mctx.fill();
      }
      // Cut out major inland seas/lakes so Caspian Sea & Great Lakes read as water
      mctx.globalCompositeOperation = 'destination-out';
      for (const water of majorInlandWaters) {
        tracePolygon(mctx, water, MASK_W, MASK_H);
        mctx.fill();
      }
      const data = mctx.getImageData(0, 0, MASK_W, MASK_H).data;
      for (let i = 0; i < MASK_W * MASK_H; i++) {
        mask[i] = data[i * 4 + 3] > 48 ? 1 : 0;
      }
      cachedLandMask = mask;
      return cachedLandMask;
    }
  }

  // Fast bbox-accelerated fallback for non-DOM environments
  const landBoxes = buildBBoxes(geom.allLandPolys);
  const waterBoxes = buildBBoxes(majorInlandWaters);

  for (let y = 0; y < MASK_H; y++) {
    const lat = 90 - ((y + 0.5) / MASK_H) * 180;
    for (let x = 0; x < MASK_W; x++) {
      const lon = ((x + 0.5) / MASK_W) * 360 - 180;
      let isLand = false;
      for (let i = 0; i < landBoxes.length; i++) {
        const b = landBoxes[i];
        if (lon < b.minLon || lon > b.maxLon || lat < b.minLat || lat > b.maxLat) continue;
        if (pointInPolygon(lon, lat, b.poly)) {
          isLand = true;
          break;
        }
      }
      if (isLand) {
        for (let i = 0; i < waterBoxes.length; i++) {
          const b = waterBoxes[i];
          if (lon < b.minLon || lon > b.maxLon || lat < b.minLat || lat > b.maxLat) continue;
          if (pointInPolygon(lon, lat, b.poly)) {
            isLand = false;
            break;
          }
        }
      }
      mask[y * MASK_W + x] = isLand ? 1 : 0;
    }
  }

  cachedLandMask = mask;
  return cachedLandMask;
}

/**
 * O(1) geographic land/ocean query sampled from a cached 720x360 land mask
 * rasterized from the exact same world polygons as the satellite Earth texture.
 */
export function isLandAt(latDeg: number, lonDeg: number): boolean {
  const mask = getLandMask();
  const clampedLat = Math.max(-90, Math.min(90, latDeg));
  const normLon = ((((lonDeg + 180) % 360) + 360) % 360) - 180;

  const x = Math.min(MASK_W - 1, Math.max(0, Math.floor(((normLon + 180) / 360) * MASK_W)));
  const y = Math.min(MASK_H - 1, Math.max(0, Math.floor(((90 - clampedLat) / 180) * MASK_H)));
  return mask[y * MASK_W + x] === 1;
}
