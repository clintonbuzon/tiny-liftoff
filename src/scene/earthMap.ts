import * as THREE from 'three';

type LonLat = readonly [number, number];

const MAP_W = 2048;
const MAP_H = 1024;
const LUT_SIZE = 256;
const LUT_MASK = LUT_SIZE - 1;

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

function fbmPeriodic(lut: Float32Array, u: number, v: number, freqU: number, freqV: number, octaves: number): number {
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

function gaussian2D(lon: number, lat: number, cx: number, cy: number, rx: number, ry: number): number {
  const dx = (lon - cx) / rx;
  const dy = (lat - cy) / ry;
  const d2 = dx * dx + dy * dy;
  return d2 > 6 ? 0 : Math.exp(-d2);
}

function lonToX(lon: number): number {
  return ((lon + 180) / 360) * MAP_W;
}

function latToY(lat: number): number {
  return ((90 - lat) / 180) * MAP_H;
}

/**
 * Adds deterministic micro-coastline fractal detail between polygon vertices
 * so coastlines look rugged and natural from orbit without losing geographic accuracy.
 */
function subdivideCoastline(poly: readonly LonLat[], jitterScale: number, passes = 1): LonLat[] {
  let pts: LonLat[] = poly.slice();
  for (let pass = 0; pass < passes; pass++) {
    const next: LonLat[] = [];
    const n = pts.length;
    const scale = jitterScale * Math.pow(0.52, pass);
    for (let i = 0; i < n; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % n];
      next.push(a);

      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      const segLen = Math.hypot(dx, dy);
      if (segLen > 0.35) {
        const mx = (a[0] + b[0]) * 0.5;
        const my = (a[1] + b[1]) * 0.5;
        const h = hash2D(Math.round(mx * 100), Math.round(my * 100), 71 + pass * 19) - 0.5;
        const amp = Math.min(segLen * 0.24, scale);
        const nx = -dy / segLen;
        const ny = dx / segLen;
        const clampedLon = Math.max(-179.9, Math.min(179.9, mx + nx * h * amp));
        const clampedLat = Math.max(-89.8, Math.min(89.8, my + ny * h * amp));
        next.push([clampedLon, clampedLat]);
      }
    }
    pts = next;
  }
  return pts;
}

function tracePolygon(ctx: CanvasRenderingContext2D, poly: readonly LonLat[]): void {
  if (poly.length < 3) return;
  ctx.beginPath();
  ctx.moveTo(lonToX(poly[0][0]), latToY(poly[0][1]));
  for (let i = 1; i < poly.length; i++) {
    ctx.lineTo(lonToX(poly[i][0]), latToY(poly[i][1]));
  }
  ctx.closePath();
}

// ============================================================================
// REAL-WORLD GEOGRAPHIC POLYGONS ([lon, lat] degrees)
// ============================================================================

// Detailed Philippine Archipelago centered around Manila Bay (14.60N, 120.98E)
const PHILIPPINES_POLYGONS: readonly (readonly LonLat[])[] = [
  // Luzon with distinct Manila Bay indentation (14.55N, 120.99E), Bataan Peninsula, Cavite,
  // Lingayen Gulf, Cagayan Valley, Sierra Madre, Bondoc Peninsula, and Bicol!
  [
    [120.80, 18.58], [121.45, 18.42], [122.15, 18.52], [122.30, 17.85], [122.35, 17.10],
    [122.12, 16.25], [121.62, 15.78], [121.40, 15.32], [121.66, 14.75], [121.78, 14.12],
    [122.25, 14.22], [122.88, 14.32], [123.35, 13.95], [123.92, 13.82], [124.12, 13.05],
    [124.12, 12.55], [123.75, 12.62], [123.45, 13.02], [122.95, 13.55], [122.62, 13.90],
    [122.68, 13.38], [122.48, 13.22], [122.15, 13.68], [121.62, 13.92], [121.12, 13.64],
    [120.64, 14.06], [120.78, 14.38], [120.91, 14.48], // Cavite hook
    [120.99, 14.56], [120.96, 14.72], [120.70, 14.79], // Manila Bay inner bay & Pampanga north shore
    [120.54, 14.62], [120.47, 14.42], [120.36, 14.55], // Bataan Peninsula jutting south-west
    [120.22, 14.84], [119.95, 15.22], [119.85, 15.88], [119.88, 16.38], // Zambales & Bolinao
    [120.12, 16.12], [120.34, 16.08], [120.32, 16.68], [120.36, 17.58], [120.54, 18.22],
  ],
  // Polillo Island
  [
    [121.82, 15.02], [122.05, 14.94], [122.02, 14.68], [121.80, 14.75],
  ],
  // Catanduanes
  [
    [124.14, 14.08], [124.42, 13.96], [124.38, 13.55], [124.08, 13.62],
  ],
  // Marinduque
  [
    [121.84, 13.52], [122.10, 13.48], [122.08, 13.22], [121.82, 13.28],
  ],
  // Mindoro
  [
    [120.34, 13.48], [121.02, 13.52], [121.48, 13.32], [121.54, 12.65],
    [121.35, 12.22], [120.92, 12.30], [120.68, 12.78], [120.35, 13.14],
  ],
  // Calamian / Busuanga
  [
    [119.85, 12.26], [120.28, 12.16], [120.18, 11.88], [119.82, 11.98],
  ],
  // Palawan (long diagonal SW-NE island)
  [
    [119.45, 11.42], [119.65, 10.95], [119.22, 10.22], [118.78, 9.72],
    [118.18, 9.08], [117.48, 8.55], [117.16, 8.34], [117.12, 8.65],
    [117.65, 9.15], [118.35, 9.78], [118.88, 10.38], [119.24, 11.15],
  ],
  // Masbate
  [
    [123.18, 12.56], [123.62, 12.42], [124.02, 11.98], [123.72, 11.86], [123.22, 12.18],
  ],
  // Panay (classic triangular island)
  [
    [121.92, 11.90], [122.72, 11.62], [123.16, 11.48], [122.92, 10.96],
    [122.46, 10.62], [121.94, 10.42], [121.86, 10.98], [121.95, 11.48],
  ],
  // Negros (boot shape)
  [
    [123.38, 10.96], [123.52, 10.52], [123.32, 9.92], [123.28, 9.32],
    [123.02, 9.05], [122.46, 9.25], [122.42, 9.78], [122.76, 10.22], [122.95, 10.75],
  ],
  // Cebu (narrow elongated)
  [
    [124.02, 11.28], [124.08, 10.78], [123.96, 10.28], [123.65, 9.78],
    [123.35, 9.42], [123.30, 9.65], [123.52, 10.12], [123.72, 10.68], [123.85, 11.18],
  ],
  // Bohol
  [
    [123.76, 10.05], [124.22, 10.18], [124.58, 10.00], [124.48, 9.68], [123.92, 9.62],
  ],
  // Leyte
  [
    [124.38, 11.54], [124.92, 11.42], [125.05, 10.85], [125.22, 10.22],
    [124.98, 9.98], [124.78, 10.35], [124.58, 10.75], [124.32, 11.15],
  ],
  // Samar
  [
    [124.32, 12.56], [125.05, 12.54], [125.52, 12.05], [125.75, 11.12],
    [125.45, 11.02], [124.96, 11.28], [124.80, 11.78], [124.36, 12.18],
  ],
  // Mindanao (with Zamboanga Peninsula, Moro Gulf, Davao Gulf, Surigao)
  [
    [125.50, 9.82], [126.18, 9.38], [126.48, 8.38], [126.58, 7.22],
    [126.20, 6.32], [125.95, 6.85], [125.62, 7.12], [125.55, 6.35],
    [125.42, 5.56], [124.72, 5.92], [124.05, 6.62], [124.18, 7.38],
    [123.58, 7.62], [123.12, 7.32], [122.48, 7.25], [122.05, 6.88], // Zamboanga tip
    [121.88, 7.18], [122.25, 7.82], [123.02, 8.32], [123.62, 8.65],
    [123.85, 8.20], [124.48, 8.48], [124.78, 8.95], [125.42, 9.18],
  ],
  // Basilan & Sulu Archipelago
  [
    [121.82, 6.72], [122.28, 6.68], [122.20, 6.45], [121.82, 6.52],
  ],
  [
    [120.85, 6.08], [121.35, 6.05], [121.28, 5.88], [120.82, 5.92],
  ],
];

// Southeast & East Asian Islands + Oceania
const ASIA_OCEANIA_ISLANDS: readonly (readonly LonLat[])[] = [
  // Taiwan
  [
    [121.55, 25.28], [121.95, 24.95], [121.62, 23.85], [121.12, 22.65],
    [120.82, 21.90], [120.38, 22.45], [120.06, 23.42], [120.55, 24.42], [121.12, 25.05],
  ],
  // Hainan
  [
    [109.45, 19.95], [110.95, 19.98], [110.65, 18.75], [109.52, 18.20], [108.65, 18.85], [108.95, 19.58],
  ],
  // Borneo
  [
    [116.85, 7.02], [118.45, 6.22], [119.22, 5.25], [118.02, 4.12], [118.92, 1.05],
    [117.65, -0.85], [116.18, -3.65], [114.62, -3.85], [112.15, -3.22], [110.22, -2.95],
    [109.05, -0.55], [108.95, 1.55], [110.45, 1.75], [111.35, 2.75], [113.85, 4.32], [115.62, 5.82],
  ],
  // Sumatra
  [
    [95.32, 5.58], [97.45, 5.18], [99.65, 3.22], [101.85, 1.75], [103.62, 0.35],
    [104.92, -1.65], [105.85, -3.45], [105.75, -5.85], [104.55, -5.82], [102.25, -3.75],
    [100.25, -1.25], [98.55, 1.45], [96.65, 3.55], [95.25, 4.95],
  ],
  // Java
  [
    [105.45, -6.15], [107.65, -6.18], [110.45, -6.58], [112.75, -7.12],
    [114.42, -7.85], [114.35, -8.65], [111.85, -8.35], [108.75, -7.75], [106.25, -7.15], [105.35, -6.78],
  ],
  // Bali / Lombok / Sumbawa / Flores / Timor
  [
    [114.55, -8.12], [115.68, -8.32], [115.52, -8.82], [114.52, -8.45],
  ],
  [
    [116.02, -8.32], [119.12, -8.42], [119.05, -8.98], [116.08, -8.88],
  ],
  [
    [119.85, -8.25], [122.95, -8.22], [122.85, -8.78], [119.88, -8.82],
  ],
  [
    [123.55, -10.22], [127.15, -8.35], [127.25, -8.88], [124.25, -10.45],
  ],
  // Sulawesi (K-shape)
  [
    [125.15, 1.55], [124.75, 0.85], [122.45, 0.45], [120.75, 0.32], [121.65, -0.85],
    [123.45, -0.65], [123.25, -1.35], [121.85, -1.85], [122.85, -3.95], [122.15, -4.85],
    [121.35, -3.45], [120.45, -2.65], [120.42, -5.55], [119.45, -5.58], [119.35, -3.55],
    [118.85, -2.55], [119.85, -0.45], [120.25, 0.95], [122.65, 1.02], [124.65, 1.48],
  ],
  // Halmahera & Seram
  [
    [127.55, 2.05], [128.65, 1.55], [128.25, 0.25], [128.45, -0.82], [127.65, -0.75], [127.45, 0.85],
  ],
  [
    [128.02, -2.85], [130.85, -3.15], [130.65, -3.78], [127.95, -3.42],
  ],
  // New Guinea
  [
    [131.05, -0.95], [134.15, -0.85], [135.55, -2.55], [138.85, -1.85],
    [141.05, -2.65], [145.85, -4.55], [147.85, -6.55], [150.75, -10.35],
    [149.85, -10.62], [147.15, -9.45], [143.45, -8.85], [140.45, -8.45],
    [138.25, -7.85], [136.45, -4.85], [133.45, -3.65], [132.15, -2.15],
  ],
  // Australia
  [
    [142.55, -10.75], [145.45, -15.45], [149.65, -20.85], [153.45, -27.45],
    [152.95, -31.85], [150.05, -37.55], [146.35, -38.95], [140.85, -38.05],
    [138.45, -35.15], [135.45, -34.85], [131.05, -31.55], [125.25, -32.25],
    [121.85, -33.95], [115.05, -34.35], [114.65, -28.85], [113.65, -22.25],
    [118.65, -20.35], [122.25, -17.95], [126.65, -13.85], [130.85, -12.45],
    [136.75, -12.25], [136.85, -15.55], [140.85, -17.45], [141.65, -12.55],
  ],
  // Tasmania
  [
    [144.75, -40.75], [148.25, -40.95], [147.85, -43.35], [145.45, -43.45],
  ],
  // New Zealand North & South Islands
  [
    [172.75, -34.45], [175.45, -36.55], [178.45, -37.65], [177.85, -39.45],
    [175.25, -41.55], [173.95, -39.35], [174.45, -37.05],
  ],
  [
    [172.85, -40.65], [174.15, -41.55], [171.25, -44.45], [168.45, -46.65],
    [166.55, -45.95], [169.25, -43.55], [171.45, -41.85],
  ],
  // Japan: Honshu, Hokkaido, Kyushu, Shikoku
  [
    [130.95, 34.05], [133.25, 35.55], [136.75, 36.95], [139.05, 38.05],
    [140.15, 41.25], [141.45, 41.35], [142.02, 39.55], [140.95, 36.95],
    [140.85, 35.65], [139.05, 35.15], [136.85, 34.45], [135.75, 33.48],
    [134.85, 34.55], [132.45, 34.35], [130.95, 33.95],
  ],
  [
    [140.25, 41.55], [141.65, 45.45], [145.45, 43.45], [143.25, 42.05], [141.15, 42.45],
  ],
  [
    [129.85, 33.55], [131.65, 33.55], [131.45, 31.35], [130.45, 31.05], [129.85, 32.25],
  ],
  [
    [132.35, 33.45], [134.65, 34.15], [134.25, 33.25], [132.65, 32.85],
  ],
  // Sakhalin
  [
    [142.25, 54.25], [143.35, 52.85], [144.65, 48.95], [143.35, 46.15],
    [141.85, 46.05], [142.05, 50.85],
  ],
  // Sri Lanka
  [
    [80.05, 9.82], [81.82, 7.65], [81.25, 6.02], [79.82, 6.85], [79.85, 8.95],
  ],
];

// Contiguous Eurasia Mainland (Europe + Asia + Arabian Peninsula + India + Indochina + Korea + Siberia)
const EURASIA_MAINLAND: readonly LonLat[] = [
  // Iberian Peninsula -> France -> Low Countries -> Denmark -> Scandinavia
  [-9.35, 38.75], [-9.20, 42.95], [-1.75, 43.45], [-4.55, 48.35], [1.95, 50.95],
  [5.25, 53.35], [8.55, 54.05], [8.45, 57.10], [10.65, 57.75], [10.45, 54.55],
  [12.55, 55.65], [11.25, 59.10], [5.15, 60.45], [8.85, 63.85], [15.85, 68.55],
  [25.65, 71.10], [31.15, 70.05], [40.55, 67.55], [44.25, 65.85], [50.25, 67.85],
  [60.55, 69.85], [68.85, 72.55], [74.55, 71.25], [85.55, 73.85], [104.25, 77.65],
  [113.55, 73.85], [126.55, 73.15], [139.55, 71.45], [158.55, 70.25], [176.55, 67.45],
  [179.45, 65.85], [174.55, 62.55], [165.55, 59.55],
  // Kamchatka Peninsula & Sea of Okhotsk
  [162.85, 56.25], [156.85, 51.05], [155.85, 55.45], [160.55, 60.25],
  [151.55, 59.45], [141.25, 59.15], [136.55, 55.25], [141.25, 53.05],
  [139.25, 47.45], [135.25, 43.45], [131.25, 42.55],
  // Korean Peninsula
  [129.45, 39.25], [129.35, 35.15], [126.55, 34.45], [126.35, 37.65], [124.45, 39.95],
  // China coast (Bohai, Shandong, Yangtze, Fujian, Guangdong)
  [121.65, 38.95], [121.85, 40.95], [118.25, 39.15], [118.85, 37.45], [122.45, 37.35],
  [119.55, 35.05], [121.95, 31.25], [121.45, 28.45], [119.55, 25.25], [116.55, 23.25],
  [113.55, 22.15], [110.25, 20.35], [108.45, 21.45],
  // Vietnam, Cambodia, Thailand, Malay Peninsula, Myanmar
  [106.55, 20.25], [106.25, 17.55], [108.85, 15.65], [109.45, 12.65], [107.15, 10.35],
  [105.05, 8.65], [103.55, 10.65], [100.85, 13.45], [99.85, 11.25], [100.55, 7.65],
  [103.45, 4.15], [104.25, 1.35], [102.25, 2.15], [100.15, 5.45], [98.35, 8.25],
  [98.65, 13.65], [96.65, 16.55], [94.35, 16.05], [92.65, 20.45],
  // Bangladesh & India
  [91.45, 22.45], [88.25, 21.65], [85.45, 19.65], [80.35, 15.25], [80.15, 10.45],
  [77.55, 8.08], [75.85, 11.45], [73.45, 16.65], [72.65, 21.45], [69.05, 22.45],
  [68.45, 23.85],
  // Pakistan, Iran, Persian Gulf, Arabian Peninsula
  [66.65, 25.15], [61.45, 25.15], [56.65, 26.85], [51.65, 28.45], [48.65, 30.05],
  [50.45, 26.25], [54.65, 24.45], [56.45, 25.65], [59.85, 22.55], [56.45, 18.25],
  [52.25, 15.65], [44.85, 12.65], [43.35, 12.85], [41.25, 17.55], [38.65, 22.45],
  [35.25, 28.25], [34.45, 29.55], [32.65, 29.85], [32.35, 31.25],
  // Levant, Anatolia, Black Sea, Greece, Italy, Southern Europe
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
  // Sardinia & Corsica
  [
    [8.25, 41.15], [9.75, 41.05], [9.65, 39.05], [8.35, 39.15],
  ],
  [
    [8.65, 42.95], [9.52, 42.85], [9.35, 41.42], [8.65, 41.55],
  ],
  // Sicily
  [
    [12.45, 38.05], [15.62, 38.22], [15.15, 36.68], [13.25, 37.35],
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
  // Alaska -> Arctic Canada -> Hudson Bay -> Labrador -> East Coast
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
  // Cuba
  [
    [-84.85, 21.95], [-82.25, 23.15], [-78.25, 22.45], [-74.25, 20.25],
    [-77.25, 19.85], [-81.45, 22.15], [-84.45, 21.85],
  ],
  // Hispaniola
  [
    [-74.35, 18.45], [-72.65, 19.95], [-68.45, 18.65], [-71.45, 17.75],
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

// Shallow turquoise-slate bathymetric shelf zones (Sunda Shelf, Philippine inland seas, etc.)
const SHALLOW_SHELF_ZONES: readonly (readonly LonLat[])[] = [
  // Philippine Archipelago & Sulu-Visayan Shelf
  [
    [117.0, 7.8], [119.8, 12.6], [119.5, 16.8], [120.5, 19.0], [122.8, 18.8],
    [124.8, 13.8], [126.8, 8.2], [125.6, 5.2], [121.0, 5.4], [117.0, 7.8],
  ],
  // Sunda Shelf (South China Sea south, Gulf of Thailand, Java Sea)
  [
    [99.5, 13.8], [105.5, 9.2], [110.0, 4.5], [116.5, 6.2], [118.5, -2.5],
    [115.0, -8.0], [105.0, -6.5], [101.0, 1.5], [99.0, 9.5],
  ],
  // Arafura Sea / Northern Australia & New Guinea shelf
  [
    [129.0, -13.5], [137.0, -7.5], [144.5, -9.5], [145.5, -16.5], [136.0, -16.5], [128.0, -15.0],
  ],
  // Yellow Sea / East China Sea shelf
  [
    [118.0, 39.5], [126.5, 39.0], [127.0, 31.0], [121.5, 25.5], [119.5, 31.5],
  ],
  // Caribbean / Bahamas shelf
  [
    [-83.0, 26.5], [-74.0, 24.5], [-75.0, 19.5], [-85.0, 21.0],
  ],
  // North Sea / British Isles shelf
  [
    [-10.5, 50.0], [8.5, 52.0], [7.5, 60.5], [-8.0, 59.5],
  ],
];

/**
 * Generates a 2048x1024 realistic orbital satellite Earth texture (equirectangular).
 * Accurate world continents + detailed Philippines archipelago centered around Manila Bay (14.6N, 121.0E).
 */
export function createSatelliteEarthTexture(): THREE.CanvasTexture {
  const lutA = buildPeriodicNoiseLut(103);
  const lutB = buildPeriodicNoiseLut(419);

  // 1. Render crisp anti-aliased landmass mask on offscreen canvas
  const landCanvas = document.createElement('canvas');
  landCanvas.width = MAP_W;
  landCanvas.height = MAP_H;
  const landCtx = landCanvas.getContext('2d')!;
  landCtx.clearRect(0, 0, MAP_W, MAP_H);

  // 2. Render shallow coastal bathymetry shelf mask
  const shelfCanvas = document.createElement('canvas');
  shelfCanvas.width = MAP_W;
  shelfCanvas.height = MAP_H;
  const shelfCtx = shelfCanvas.getContext('2d')!;
  shelfCtx.clearRect(0, 0, MAP_W, MAP_H);

  // Pre-fill broad regional shallow seas (Sunda Shelf, Visayan/Sulu reefs, Arafura, etc.)
  shelfCtx.fillStyle = 'rgba(255, 255, 255, 0.36)';
  for (const zone of SHALLOW_SHELF_ZONES) {
    tracePolygon(shelfCtx, zone);
    shelfCtx.fill();
  }

  // Subdivide coastlines with gentle geographic fidelity (finest detail on Philippines!)
  const phPolys = PHILIPPINES_POLYGONS.map((p) => subdivideCoastline(p, 0.08, 1));
  const detailPolys = [
    ...ASIA_OCEANIA_ISLANDS.map((p) => subdivideCoastline(p, 0.42, 2)),
    ...EUROPE_ARCTIC_ISLANDS.map((p) => subdivideCoastline(p, 0.45, 2)),
    ...AMERICAS_ISLANDS.map((p) => subdivideCoastline(p, 0.55, 2)),
    subdivideCoastline(MADAGASCAR, 0.45, 2),
  ];
  const macroPolys = [
    subdivideCoastline(EURASIA_MAINLAND, 0.72, 2),
    subdivideCoastline(AFRICA_MAINLAND, 0.68, 2),
    subdivideCoastline(NORTH_AMERICA_MAINLAND, 0.72, 2),
    subdivideCoastline(SOUTH_AMERICA_MAINLAND, 0.65, 2),
    ANTARCTICA_MAINLAND,
  ];

  const allLandPolys: readonly (readonly LonLat[])[] = [...macroPolys, ...detailPolys, ...phPolys];

  // Layered soft coastal shelf rings around every landmass
  shelfCtx.lineJoin = 'round';
  shelfCtx.lineCap = 'round';
  const shelfPasses: Array<[number, number]> = [
    [22, 0.14],
    [11, 0.24],
    [5, 0.42],
  ];
  for (const [width, alpha] of shelfPasses) {
    shelfCtx.strokeStyle = `rgba(255, 255, 255, ${alpha})`;
    shelfCtx.lineWidth = width;
    for (const poly of allLandPolys) {
      tracePolygon(shelfCtx, poly);
      shelfCtx.stroke();
    }
  }

  // Fill solid landmasses on landCanvas
  landCtx.fillStyle = '#ffffff';
  for (const poly of allLandPolys) {
    tracePolygon(landCtx, poly);
    landCtx.fill();
  }

  // Extra crisp coastal shelf glow around the Philippines so the archipelago gleams from orbit
  shelfCtx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
  shelfCtx.lineWidth = 4;
  for (const poly of phPolys) {
    tracePolygon(shelfCtx, poly);
    shelfCtx.stroke();
  }

  const landData = landCtx.getImageData(0, 0, MAP_W, MAP_H).data;
  const shelfData = shelfCtx.getImageData(0, 0, MAP_W, MAP_H).data;

  // 3. Per-pixel satellite biome, bathymetry, mountain relief & micro-noise synthesis
  const outCanvas = document.createElement('canvas');
  outCanvas.width = MAP_W;
  outCanvas.height = MAP_H;
  const outCtx = outCanvas.getContext('2d')!;
  const outImg = outCtx.createImageData(MAP_W, MAP_H);
  const out = outImg.data;

  for (let y = 0; y < MAP_H; y++) {
    const v = y / MAP_H;
    const lat = 90 - v * 180;
    const absLat = Math.abs(lat);
    const polarBand = smoothstep(58, 76, absLat);
    const tropicBand = 1 - smoothstep(14, 34, absLat);
    const antarcticIce = smoothstep(-62, -70, lat);

    for (let x = 0; x < MAP_W; x++) {
      const idx = (y * MAP_W + x) * 4;
      const u = x / MAP_W;
      const lon = u * 360 - 180;

      const landAlpha = landData[idx + 3] / 255;
      const shelfVal = shelfData[idx + 3] / 255;

      // Multi-scale periodic FBM noise (zero seam at ±180 lon!)
      const nMacro = fbmPeriodic(lutA, u, v, 10, 5, 3);
      const nDetail = fbmPeriodic(lutB, u, v, 36, 18, 3);
      const nMicro = sampleLut(lutA, u * 180, v * 90);

      // --- BATHYMETRIC OCEAN ---
      // Deep abyssal blue (#0a2342) -> mid-ocean (#143d66) -> shallow coastal shelf (#225c82)
      const oceanDepthVar = nMacro * 0.65 + nDetail * 0.35;
      let oR = 8 + oceanDepthVar * 12 + tropicBand * 4;
      let oG = 30 + oceanDepthVar * 28 + tropicBand * 12 - polarBand * 8;
      let oB = 60 + oceanDepthVar * 42 + tropicBand * 14 - polarBand * 14;

      // Deep oceanic trenches (Philippine Trench & Mariana Trench just east of Philippines)
      const phTrench = gaussian2D(lon, lat, 127.6, 10.5, 2.2, 6.5);
      const marianaTrench = gaussian2D(lon, lat, 144.5, 16.5, 3.0, 7.5);
      const trenchDark = Math.min(1, phTrench + marianaTrench) * 0.42;
      oR *= 1 - trenchDark;
      oG *= 1 - trenchDark;
      oB *= 1 - trenchDark * 0.7;

      // Shallow coastal shelves (turquoise-slate around Philippines, Indonesia, Caribbean, coasts)
      if (shelfVal > 0.01) {
        const s = Math.min(1, shelfVal * (0.78 + nDetail * 0.35));
        const shR = 28 + tropicBand * 12;
        const shG = 86 + tropicBand * 26;
        const shB = 124 + tropicBand * 16;
        oR += (shR - oR) * s * 0.82;
        oG += (shG - oG) * s * 0.82;
        oB += (shB - oB) * s * 0.82;
      }

      if (landAlpha <= 0.004) {
        out[idx] = oR;
        out[idx + 1] = oG;
        out[idx + 2] = oB;
        out[idx + 3] = 255;
        continue;
      }

      // --- SATELLITE CONTINENTAL BIOME & RELIEF ---
      // Base forest-to-grassland gradient by latitude
      let lR = 32 + (1 - tropicBand) * 24 + nMacro * 24;
      let lG = 68 + (1 - tropicBand) * 14 + nMacro * 26;
      let lB = 34 + (1 - tropicBand) * 14 + nMacro * 14;

      // Lush tropical rainforest darkening (Philippines, SE Asia, Amazon, Congo, New Guinea)
      const rainforestBoost =
        tropicBand *
        (0.55 +
          0.45 *
            Math.max(
              gaussian2D(lon, lat, 121.0, 12.0, 14, 10), // Philippines & Maritime SE Asia
              gaussian2D(lon, lat, 114.0, 0.0, 18, 10),  // Borneo/Sumatra/Indonesia
              gaussian2D(lon, lat, -62.0, -4.0, 16, 10), // Amazon
              gaussian2D(lon, lat, 22.0, 0.0, 12, 9)     // Congo
            ));
      lR = lR * (1 - rainforestBoost * 0.35) + 26 * rainforestBoost * 0.35;
      lG = lG * (1 - rainforestBoost * 0.20) + 74 * rainforestBoost * 0.20;
      lB = lB * (1 - rainforestBoost * 0.35) + 32 * rainforestBoost * 0.35;

      // Arid deserts & warm steppes (Sahara, Arabia, Central Asia/Gobi, Outback, SW US, Kalahari)
      const sahara = gaussian2D(lon, lat, 13.0, 23.5, 24.0, 8.5);
      const arabia = gaussian2D(lon, lat, 46.5, 23.5, 11.5, 8.0);
      const iranCentralAsia = gaussian2D(lon, lat, 62.0, 38.0, 18.0, 8.5);
      const gobi = gaussian2D(lon, lat, 96.0, 41.5, 16.0, 6.0);
      const outback = gaussian2D(lon, lat, 130.5, -24.5, 13.5, 7.0);
      const sonora = gaussian2D(lon, lat, -110.5, 32.0, 8.5, 6.5);
      const kalahari = gaussian2D(lon, lat, 20.0, -24.5, 7.0, 6.5);
      const atacama = gaussian2D(lon, lat, -69.5, -22.5, 4.0, 10.0);

      const desertRaw = Math.min(
        1,
        sahara * 1.35 +
          arabia * 1.25 +
          iranCentralAsia * 0.9 +
          gobi * 0.95 +
          outback * 1.15 +
          sonora * 0.9 +
          kalahari * 0.85 +
          atacama * 0.9
      );
      const desert = smoothstep(0.14, 0.72, desertRaw + (nMacro - 0.5) * 0.25);
      if (desert > 0.01) {
        // Warm ochre / sandstone / red-tan desert tones
        const dR = 176 + nDetail * 36 + outback * 14;
        const dG = 148 + nDetail * 28 - outback * 14;
        const dB = 104 + nDetail * 22 - outback * 16;
        lR += (dR - lR) * desert;
        lG += (dG - lG) * desert;
        lB += (dB - lB) * desert;
      }

      // High mountain belts & alpine snow (Himalayas/Tibet, Andes, Rockies, Alps, Philippine Cordillera)
      const himalaya = gaussian2D(lon, lat, 86.0, 32.5, 13.5, 4.5);
      const andes = gaussian2D(lon, lat, -70.5, -18.0, 3.2, 22.0);
      const rockies = gaussian2D(lon, lat, -114.0, 46.0, 6.5, 12.0);
      const alps = gaussian2D(lon, lat, 11.0, 46.5, 6.0, 2.5);
      const phSpine =
        gaussian2D(lon, lat, 121.15, 16.8, 0.85, 1.5) + // Luzon Cordillera & Sierra Madre
        gaussian2D(lon, lat, 125.3, 7.3, 1.1, 1.2);     // Mindanao Mt. Apo highlands

      const mountain = Math.min(1, (himalaya * 1.3 + andes * 0.9 + rockies * 0.75 + alps * 0.85 + phSpine * 0.65) * (0.65 + nDetail * 0.7));
      if (mountain > 0.15) {
        const rockMix = smoothstep(0.15, 0.65, mountain);
        const snowMix = smoothstep(0.62, 0.95, mountain * (himalaya > 0.25 || absLat > 26 ? 1.1 : 0.45));
        lR = lR * (1 - rockMix * 0.6) + 114 * rockMix * 0.6;
        lG = lG * (1 - rockMix * 0.6) + 106 * rockMix * 0.6;
        lB = lB * (1 - rockMix * 0.6) + 96 * rockMix * 0.6;
        if (snowMix > 0.01) {
          lR += (220 - lR) * snowMix;
          lG += (226 - lG) * snowMix;
          lB += (234 - lB) * snowMix;
        }
      }

      // Boreal tundra & polar snow/ice (Greenland, Arctic, Antarctica)
      const greenlandIce = gaussian2D(lon, lat, -41.0, 72.5, 18.0, 11.5);
      const iceCover = Math.min(
        1,
        Math.max(
          antarcticIce,
          smoothstep(0.28, 0.65, greenlandIce + (nDetail - 0.5) * 0.12),
          smoothstep(67, 79, lat + (nMacro - 0.5) * 8)
        )
      );
      if (iceCover > 0.01) {
        const snowR = 214 + nMicro * 24;
        const snowG = 222 + nMicro * 22;
        const snowB = 232 + nMicro * 18;
        lR += (snowR - lR) * iceCover;
        lG += (snowG - lG) * iceCover;
        lB += (snowB - lB) * iceCover;
      }

      // Organic terrain elevation relief shading & fine satellite micro-grain
      const nBase = sampleLut(lutB, u * 36, v * 18);
      const nRight = sampleLut(lutB, (u + 2 / MAP_W) * 36, v * 18);
      const nUp = sampleLut(lutB, u * 36, (v - 2 / MAP_H) * 18);
      const relief = ((nRight - nBase) * 3.4 + (nUp - nBase) * 2.6) * (1.0 + mountain * 1.6);
      const shade = 0.88 + nMicro * 0.22 + relief;

      lR = Math.max(0, Math.min(255, lR * shade));
      lG = Math.max(0, Math.min(255, lG * shade));
      lB = Math.max(0, Math.min(255, lB * shade));

      // Subtle warm coastal shoreline transition
      if (landAlpha < 0.92 && iceCover < 0.4) {
        const coastRim = (1 - landAlpha) * 0.45;
        lR = lR * (1 - coastRim) + 158 * coastRim;
        lG = lG * (1 - coastRim) + 148 * coastRim;
        lB = lB * (1 - coastRim) + 114 * coastRim;
      }

      out[idx] = oR + (lR - oR) * landAlpha;
      out[idx + 1] = oG + (lG - oG) * landAlpha;
      out[idx + 2] = oB + (lB - oB) * landAlpha;
      out[idx + 3] = 255;
    }
  }

  outCtx.putImageData(outImg, 0, 0);

  const tex = new THREE.CanvasTexture(outCanvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates a 2048x1024 soft alpha planetary cloud cover map with realistic
 * swirling mid-latitude storm systems, ITCZ tropical bands, and a gently parted
 * launch weather window over Manila Bay (14.6N, 121.0E) so Luzon shines through from orbit.
 */
export function createGlobalCloudsTexture(): THREE.CanvasTexture {
  const lutA = buildPeriodicNoiseLut(811);
  const lutB = buildPeriodicNoiseLut(1297);

  const canvas = document.createElement('canvas');
  canvas.width = MAP_W;
  canvas.height = MAP_H;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(MAP_W, MAP_H);
  const out = img.data;

  for (let y = 0; y < MAP_H; y++) {
    const v = y / MAP_H;
    const lat = 90 - v * 180;
    const absLat = Math.abs(lat);

    // Realistic atmospheric circulation bands:
    // ITCZ equatorial cloud band + mid-latitude cyclone tracks (40..62 deg)
    const itcz = Math.exp(-Math.pow((lat - 4) / 11, 2)) * 0.24;
    const stormTracks = Math.exp(-Math.pow((absLat - 48) / 16, 2)) * 0.30;
    const polarVeil = smoothstep(66, 84, absLat) * 0.16;
    const latBias = 0.08 + itcz + stormTracks + polarVeil;

    for (let x = 0; x < MAP_W; x++) {
      const idx = (y * MAP_W + x) * 4;
      const u = x / MAP_W;
      const lon = u * 360 - 180;

      // Domain-warped swirling planetary weather fronts
      const warpU = (fbmPeriodic(lutA, u, v, 6, 3, 2) - 0.5) * 0.16;
      const warpV = (fbmPeriodic(lutB, u, v, 6, 3, 2) - 0.5) * 0.11;

      const base = fbmPeriodic(lutA, u + warpU, v + warpV, 12, 6, 4);
      const wisps = fbmPeriodic(lutB, u - warpU * 0.6, v + warpV * 0.5, 28, 14, 3);

      let density = base * 0.72 + wisps * 0.28 + latBias - 0.56;
      density = smoothstep(0.0, 0.34, density);

      // Gentle clear-sky launch window directly over Manila Bay (14.6N, 121.0E)
      // while preserving scenic scattered tropical clouds framing the archipelago
      const dLon = lon - 120.98;
      const dLat = lat - 14.6;
      const manilaDist = Math.hypot(dLon, dLat);
      if (manilaDist < 6.8) {
        const clearWindow = 1 - smoothstep(1.8, 6.8, manilaDist);
        density *= 1 - clearWindow * 0.84;
      }

      const alpha = Math.round(Math.max(0, Math.min(1, density)) * 228);
      // Warm-neutral high-albedo cloud tops
      const lum = 242 + Math.round(wisps * 13);
      out[idx] = lum;
      out[idx + 1] = lum;
      out[idx + 2] = Math.min(255, lum + 3);
      out[idx + 3] = alpha;
    }
  }

  ctx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}
