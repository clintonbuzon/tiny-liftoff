import * as THREE from 'three';
import type { RocketBuildResult, RocketSpec } from './types';

function seededNoise(i: number): number {
  const x = Math.sin(i * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

function finalizeTexture(tex: THREE.CanvasTexture, isAlbedo: boolean): THREE.CanvasTexture {
  if (isAlbedo) {
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  tex.wrapS = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  return tex;
}

interface TextureSet {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  metalnessMap?: THREE.CanvasTexture;
}

interface SaturnVCachedTextures {
  s1: Required<TextureSet>;
  s2: TextureSet;
  s4b: TextureSet;
  sm: Required<TextureSet>;
  cm: TextureSet;
  chute: THREE.CanvasTexture;
}

let cachedTextures: SaturnVCachedTextures | null = null;

/**
 * S-IC First Stage paired PBR textures (512 x 1024):
 * - Weathered matte off-white tank skin with fine vertical stringer corrugation & panel seams
 * - Authentic bold matte-black Saturn V roll-pattern bands (upper checker + lower fin panels)
 * - Clean subtle red stacked "USA" decal strip centered in each inter-fin quadrant
 * - Exhaust soot darkening meeting the black thrust skirt
 */
function createS1Textures(): Required<TextureSet> {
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

  // Base weathered aerospace off-white cryo paint
  const whiteGrad = ctx.createLinearGradient(0, 0, 0, h);
  whiteGrad.addColorStop(0.0, '#c9cac4');
  whiteGrad.addColorStop(0.18, '#dcdcd5');
  whiteGrad.addColorStop(0.68, '#d4d3cb');
  whiteGrad.addColorStop(0.88, '#c2c0b7');
  whiteGrad.addColorStop(1.0, '#78736c'); // subtle soot grime near lower thrust skirt
  ctx.fillStyle = whiteGrad;
  ctx.fillRect(0, 0, w, h);

  // Base matte painted aluminum roughness (~0.62) and low metalness (~0.14)
  rCtx.fillStyle = '#9e9e9e';
  rCtx.fillRect(0, 0, w, h);
  mCtx.fillStyle = '#242424';
  mCtx.fillRect(0, 0, w, h);

  // Fine S-IC vertical skin stringer corrugation lines
  for (let x = 0; x < w; x += 8) {
    ctx.fillStyle = x % 16 === 0 ? 'rgba(40, 42, 46, 0.055)' : 'rgba(255, 252, 245, 0.06)';
    ctx.fillRect(x, 108, 2, h - 108);
  }

  // Organic cryo condensation & flight weathering streaks
  for (let i = 0; i < 210; i++) {
    const x = seededNoise(i * 3 + 11) * w;
    const y = seededNoise(i * 3 + 17) * h;
    const sw = 4 + seededNoise(i * 3 + 23) * 28;
    const sh = 24 + seededNoise(i * 7 + 5) * 110;
    ctx.fillStyle = i % 3 === 0 ? 'rgba(40, 38, 34, 0.045)' : 'rgba(235, 232, 224, 0.045)';
    ctx.fillRect(x, y, sw, sh);
  }

  // Upper solid matte-black interstage collar band (y = 0..92)
  const paintBlackBand = (x: number, y: number, bw: number, bh: number) => {
    ctx.fillStyle = '#181a1f';
    ctx.fillRect(x, y, bw, bh);
    // Satin-matte carbon-black paint roughness (~0.50), subtle pigment sheen
    rCtx.fillStyle = '#808080';
    rCtx.fillRect(x, y, bw, bh);
    mCtx.fillStyle = '#333333';
    mCtx.fillRect(x, y, bw, bh);
  };
  paintBlackBand(0, 0, w, 92);

  // Upper alternating roll-pattern checker blocks (y = 92..246)
  // Staggered across 4 quadrants (128px each); half-quadrant 64px black blocks centered at fin azimuths
  for (let q = 0; q < 4; q++) {
    const qx = q * 128;
    paintBlackBand(qx + 32, 92, 64, 154);
    // Fine white calibration divider ticks along the band border
    ctx.fillStyle = '#d4d3cb';
    ctx.fillRect(qx + 63, 92, 2, 18);
  }

  // Upper silver tank weld flange ring
  ctx.fillStyle = '#9aa0a6';
  ctx.fillRect(0, 88, w, 6);
  rCtx.fillStyle = '#555555';
  rCtx.fillRect(0, 88, w, 6);
  mCtx.fillStyle = '#c8c8c8';
  mCtx.fillRect(0, 88, w, 6);

  // Lower iconic Saturn V black roll-pattern blocks (aligned with the 4 fins at u=0.125,0.375,0.625,0.875)
  for (let q = 0; q < 4; q++) {
    const qx = q * 128;
    // Tall wide matte-black vertical stripe rising up from the skirt above each fin fairing
    paintBlackBand(qx + 32, 690, 64, 334);
    // Narrow complementary black check near skirt edge for unmistakable checker contrast
    paintBlackBand(qx, 932, 128, 92);
  }

  // Crisp narrow black accent band framing the upper USA zone
  paintBlackBand(0, 684, w, 10);

  // Slight soot roughening near bottom skirt
  rCtx.fillStyle = '#c2c2c2';
  rCtx.fillRect(0, 945, w, 79);

  // Crisp circumferential weld seams & subtle sunlit highlights
  for (const sy of [246, 374, 512, 684, 828, 932]) {
    ctx.fillStyle = 'rgba(28, 30, 36, 0.34)';
    ctx.fillRect(0, sy, w, 2);
    ctx.fillStyle = 'rgba(248, 244, 236, 0.16)';
    ctx.fillRect(0, sy + 2, w, 2);
  }

  // Vertical quadrant panel seam lines
  ctx.strokeStyle = 'rgba(28, 30, 36, 0.25)';
  ctx.lineWidth = 1.5;
  for (let x = 0; x < w; x += 32) {
    ctx.beginPath();
    ctx.moveTo(x, 92);
    ctx.lineTo(x, h);
    ctx.stroke();
  }

  // Subtle red stacked "USA" decal strips on all 4 inter-fin axes (0/512, 128, 256, 384)
  // Drawing at both x=0 and x=w stitches cleanly across CylinderGeometry's UV seam!
  ctx.save();
  ctx.fillStyle = '#a42923'; // restrained weathered NASA crimson (never neon)
  ctx.font = '700 44px "Arial Narrow", "Helvetica Neue", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const decalCenters = [0, 128, 256, 384, 512];
  const letters = ['U', 'S', 'A'];
  for (const cx of decalCenters) {
    // Subtle dark-gray instrument band stripe behind each USA column
    ctx.fillStyle = '#20242a';
    ctx.fillRect(cx - 24, 318, 48, 8);
    ctx.fillRect(cx - 24, 608, 48, 8);

    // Subtle crisp vertical crimson letters
    ctx.fillStyle = '#a42923';
    for (let li = 0; li < letters.length; li++) {
      ctx.fillText(letters[li], cx, 405 + li * 68);
    }

    // Restrained small horizontal US flag badge below "USA" (muted aerospace tones)
    const fw = 34;
    const fh = 20;
    const fx = cx - fw / 2;
    const fy = 626;
    ctx.fillStyle = '#d8d5cc';
    ctx.fillRect(fx, fy, fw, fh);
    ctx.fillStyle = '#9c2c27';
    for (let s = 0; s < 4; s++) {
      ctx.fillRect(fx, fy + s * 5.2, fw, 2.6);
    }
    ctx.fillStyle = '#233554';
    ctx.fillRect(fx, fy, fw * 0.44, fh * 0.54);
  }
  ctx.restore();

  return {
    map: finalizeTexture(new THREE.CanvasTexture(colCanvas), true),
    roughnessMap: finalizeTexture(new THREE.CanvasTexture(roughCanvas), false),
    metalnessMap: finalizeTexture(new THREE.CanvasTexture(metalCanvas), false),
  };
}

/**
 * S-II Second Stage LH2/LOX white tank textures (512 x 512):
 * Clean weathered white cryogenic hull, upper matte-black roll checker collar,
 * opposite vertical roll stripes, and fine weld seams.
 */
function createS2Textures(): TextureSet {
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

  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0.0, '#d2d2cc');
  grad.addColorStop(0.45, '#dad9d2');
  grad.addColorStop(0.88, '#c8c7bf');
  grad.addColorStop(1.0, '#8d8c86');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  rCtx.fillStyle = '#9c9c9c';
  rCtx.fillRect(0, 0, w, h);

  // Subtle vertical cryo spray-foam ribs & grime streaks
  for (let i = 0; i < 110; i++) {
    ctx.fillStyle = i % 2 === 0 ? 'rgba(34, 34, 32, 0.042)' : 'rgba(244, 240, 232, 0.045)';
    ctx.fillRect(
      seededNoise(i * 5 + 3) * w,
      seededNoise(i * 5 + 9) * h,
      8 + (i % 4) * 7,
      26 + (i % 5) * 18
    );
  }

  // Solid matte-black upper ring band meeting the black S-II/S-IVB interstage cone
  ctx.fillStyle = '#181a1f';
  ctx.fillRect(0, 0, w, 62);
  rCtx.fillStyle = '#7e7e7e';
  rCtx.fillRect(0, 0, w, 62);

  // Crisp S-II roll-pattern black blocks right below upper band
  for (let q = 0; q < 4; q++) {
    const qx = q * 128;
    ctx.fillStyle = '#181a1f';
    ctx.fillRect(qx + 32, 62, 64, 58);
    rCtx.fillStyle = '#7e7e7e';
    rCtx.fillRect(qx + 32, 62, 64, 58);
  }

  // Vertical black roll stripes on two opposite faces (+X and -X)
  for (const sx of [112, 368]) {
    ctx.fillStyle = '#1b1e24';
    ctx.fillRect(sx, 120, 32, 392);
    rCtx.fillStyle = '#808080';
    rCtx.fillRect(sx, 120, 32, 392);
  }

  // Thin dark red-brown & black instrumentation datum band near bottom
  ctx.fillStyle = '#9a2f28';
  ctx.fillRect(0, 442, w, 6);
  ctx.fillStyle = '#22252b';
  ctx.fillRect(0, 488, w, 24);

  // Circumferential weld seams
  ctx.strokeStyle = 'rgba(30, 32, 36, 0.28)';
  ctx.lineWidth = 2;
  for (let y = 120; y < h; y += 82) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }
  ctx.lineWidth = 1.25;
  for (let x = 0; x < w; x += 64) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  }

  // Crisp small black "USA" stencil on the two wide white faces (0/512 and 256)
  ctx.save();
  ctx.fillStyle = '#9e2924';
  ctx.font = '700 32px "Arial Narrow", "Helvetica Neue", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const cx of [0, 256, 512]) {
    ctx.fillText('USA', cx, 290);
  }
  ctx.restore();

  return {
    map: finalizeTexture(new THREE.CanvasTexture(canvas), true),
    roughnessMap: finalizeTexture(new THREE.CanvasTexture(rCanvas), false),
  };
}

/**
 * S-IVB Third Tank (combined upper portion of stage2) textures (512 x 512):
 * Signature Saturn V black-and-white Instrument Unit & quadrant roll-pattern block design.
 */
function createS4BTextures(): TextureSet {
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

  // Base weathered white
  ctx.fillStyle = '#d7d6cf';
  ctx.fillRect(0, 0, w, h);
  rCtx.fillStyle = '#989898';
  rCtx.fillRect(0, 0, w, h);

  const blackBlock = (x: number, y: number, bw: number, bh: number) => {
    ctx.fillStyle = '#17191e';
    ctx.fillRect(x, y, bw, bh);
    rCtx.fillStyle = '#7c7c7c';
    rCtx.fillRect(x, y, bw, bh);
  };

  // Top Instrument Unit black band with silver trim ring
  blackBlock(0, 0, w, 74);
  ctx.fillStyle = '#9ca2a8';
  ctx.fillRect(0, 8, w, 6);
  ctx.fillRect(0, 72, w, 6);
  rCtx.fillStyle = '#525252';
  rCtx.fillRect(0, 8, w, 6);
  rCtx.fillRect(0, 72, w, 6);

  // Iconic bold black-and-white S-IVB vertical quadrant blocks (mostly black lower + alternating mid)
  blackBlock(0, 78, 96, 310);
  blackBlock(256, 78, 96, 310);
  blackBlock(416, 78, 96, 310);
  blackBlock(160, 78, 32, 310);

  // Lower solid matte-black skirt merging seamlessly into conical S-II/S-IVB interstage
  blackBlock(0, 388, w, 124);

  // Subtle horizontal metallic panel datum & rivets
  ctx.fillStyle = 'rgba(220, 218, 210, 0.2)';
  ctx.fillRect(0, 386, w, 3);
  ctx.strokeStyle = 'rgba(28, 30, 36, 0.28)';
  ctx.lineWidth = 1.5;
  for (let y = 140; y < 388; y += 82) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }

  return {
    map: finalizeTexture(new THREE.CanvasTexture(canvas), true),
    roughnessMap: finalizeTexture(new THREE.CanvasTexture(rCanvas), false),
  };
}

/**
 * Apollo Service Module brushed satin aluminum textures (512 x 512):
 * Clean metallic panel segments, crisp horizontal brushed grain, and matte pale-ivory radiator bays.
 */
function createServiceModuleTextures(): Required<TextureSet> {
  const w = 512;
  const h = 512;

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

  // Gleaming brushed aluminum cylinder base
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0.0, '#aeb3b8');
  grad.addColorStop(0.18, '#c2c7cc');
  grad.addColorStop(0.65, '#b6bbc0');
  grad.addColorStop(0.92, '#8b9096');
  grad.addColorStop(1.0, '#4d5157');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  rCtx.fillStyle = '#525252'; // satin metallic ~0.32
  rCtx.fillRect(0, 0, w, h);
  mCtx.fillStyle = '#d4d4d4'; // brushed aluminum ~0.83
  mCtx.fillRect(0, 0, w, h);

  // Horizontal brushed aluminum grain
  for (let i = 0; i < 280; i++) {
    const y = seededNoise(i * 4 + 1) * h;
    const alpha = 0.03 + seededNoise(i * 4 + 7) * 0.055;
    ctx.fillStyle = i % 2 === 0 ? `rgba(255,252,246,${alpha})` : `rgba(30,34,40,${alpha})`;
    ctx.fillRect(0, y, w, 1 + (i % 2));
  }

  // 6 structural bay seam lines & subtle horizontal stringers
  ctx.strokeStyle = 'rgba(32, 36, 42, 0.36)';
  ctx.lineWidth = 2;
  for (let i = 0; i < 6; i++) {
    const x = Math.round((i * w) / 6);
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  }
  for (const y of [44, 178, 338, 456]) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }

  // 8 subtle pale-ivory Apollo thermal radiator panels (2 staggered bands)
  const radBands = [
    { y: 58, h: 108 },
    { y: 350, h: 96 },
  ];
  for (let i = 0; i < 4; i++) {
    const rx = i * 128 + 18;
    for (const band of radBands) {
      ctx.fillStyle = '#d6d6d0';
      ctx.fillRect(rx, band.y, 92, band.h);
      ctx.strokeStyle = 'rgba(42, 46, 52, 0.35)';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(rx, band.y, 92, band.h);
      // Fine radiator louver lines
      ctx.fillStyle = 'rgba(70, 74, 80, 0.14)';
      for (let ly = band.y + 8; ly < band.y + band.h - 4; ly += 10) {
        ctx.fillRect(rx + 4, ly, 84, 2);
      }
      // Matte painted radiator finish
      rCtx.fillStyle = '#a0a0a0';
      rCtx.fillRect(rx, band.y, 92, band.h);
      mCtx.fillStyle = '#262626';
      mCtx.fillRect(rx, band.y, 92, band.h);
    }
  }

  // Dark umbilical fairing channel along tower-facing (-X, x=384) bay
  ctx.fillStyle = '#2b2f36';
  ctx.fillRect(374, 0, 20, h);
  rCtx.fillStyle = '#7c7c7c';
  rCtx.fillRect(374, 0, 20, h);
  mCtx.fillStyle = '#707070';
  mCtx.fillRect(374, 0, 20, h);

  return {
    map: finalizeTexture(new THREE.CanvasTexture(colCanvas), true),
    roughnessMap: finalizeTexture(new THREE.CanvasTexture(roughCanvas), false),
    metalnessMap: finalizeTexture(new THREE.CanvasTexture(metalCanvas), false),
  };
}

/**
 * Apollo Command Module conical hull textures (512 x 256):
 * Satin silver-titanium ablative outer coat transitioning to subtle heat-darkened aft lip,
 * radial seam lines, clean crew hatch outline, and muted markings.
 */
function createCommandModuleTextures(): TextureSet {
  const w = 512;
  const h = 256;

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const rCanvas = document.createElement('canvas');
  rCanvas.width = w;
  rCanvas.height = h;
  const rCtx = rCanvas.getContext('2d')!;

  // Note: flipY=true => y=0 is apex (top of cone), y=h is aft base rim
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0.0, '#c0c5ca');
  grad.addColorStop(0.28, '#b2b7bd');
  grad.addColorStop(0.78, '#95989c');
  grad.addColorStop(0.92, '#564c45'); // subtle charred rim meeting heat shield
  grad.addColorStop(1.0, '#2a2422');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  rCtx.fillStyle = '#5c5c5c';
  rCtx.fillRect(0, 0, w, h);
  rCtx.fillStyle = '#b4b4b4';
  rCtx.fillRect(0, Math.round(h * 0.88), w, Math.round(h * 0.12));

  // Fine radial stainless thermal block seams
  ctx.strokeStyle = 'rgba(30, 34, 40, 0.28)';
  ctx.lineWidth = 1.5;
  for (let x = 0; x < w; x += 32) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h * 0.9);
    ctx.stroke();
  }
  for (let y = 38; y < h * 0.88; y += 54) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }

  // Crew hatch outline on +X front-right face (x = 128)
  ctx.strokeStyle = '#20242a';
  ctx.lineWidth = 3;
  ctx.strokeRect(102, 102, 52, 92);
  ctx.fillStyle = '#8b9096';
  ctx.fillRect(104, 104, 48, 88);
  ctx.fillStyle = '#0e1620';
  ctx.fillRect(118, 118, 20, 26); // small rounded hatch window
  ctx.fillStyle = '#3b3e44';
  ctx.fillRect(110, 166, 36, 4); // hatch handle bar

  // Subtle dark crimson "USA" on opposite sides
  ctx.save();
  ctx.fillStyle = '#9e2924';
  ctx.font = '700 22px "Arial Narrow", "Helvetica Neue", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('USA', 256, 152);
  ctx.fillText('USA', 0, 152);
  ctx.fillText('USA', 512, 152);
  ctx.restore();

  return {
    map: finalizeTexture(new THREE.CanvasTexture(canvas), true),
    roughnessMap: finalizeTexture(new THREE.CanvasTexture(rCanvas), false),
  };
}

/**
 * Classic Apollo orange-and-white striped ringsail parachute texture (512 x 256):
 * 12 alternating gores in authentic international orange & warm bleached nylon ivory
 * with concentric ringsail slot seams.
 */
function createApolloParachuteTexture(): THREE.CanvasTexture {
  const w = 512;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const stripes = 12;
  const stripeW = w / stripes;
  for (let i = 0; i < stripes; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#c8501c' : '#e9e4da';
    ctx.fillRect(i * stripeW, 0, stripeW + 1, h);
  }

  // Orange crown vent ring
  ctx.fillStyle = '#a93f16';
  ctx.fillRect(0, 0, w, 24);

  // Subtle concentric ringsail slot seams & reinforcement tapes
  ctx.fillStyle = 'rgba(28, 24, 20, 0.16)';
  ctx.fillRect(0, Math.round(h * 0.34), w, 4);
  ctx.fillRect(0, Math.round(h * 0.62), w, 4);
  ctx.fillRect(0, Math.round(h * 0.82), w, 4);
  ctx.fillStyle = '#9c3b15';
  ctx.fillRect(0, h - 14, w, 7);
  ctx.fillStyle = 'rgba(24, 22, 20, 0.28)';
  ctx.fillRect(0, h - 7, w, 7);

  // Gore seam stitching lines
  ctx.strokeStyle = 'rgba(20, 22, 26, 0.24)';
  ctx.lineWidth = 2;
  for (let i = 0; i <= stripes; i++) {
    ctx.beginPath();
    ctx.moveTo(i * stripeW, 0);
    ctx.lineTo(i * stripeW, h);
    ctx.stroke();
  }

  return finalizeTexture(new THREE.CanvasTexture(canvas), true);
}

function getTextures(): SaturnVCachedTextures {
  if (!cachedTextures) {
    cachedTextures = {
      s1: createS1Textures(),
      s2: createS2Textures(),
      s4b: createS4BTextures(),
      sm: createServiceModuleTextures(),
      cm: createCommandModuleTextures(),
      chute: createApolloParachuteTexture(),
    };
  }
  return cachedTextures;
}

/**
 * Lean, realistic parabolic engine bell (F-1 / J-2) with outer soot-tinted shell,
 * inner incandescent throat liner, and single cooling manifold band.
 */
function buildEngineBell(
  throatRadius: number,
  exitRadius: number,
  height: number,
  exteriorMat: THREE.Material,
  glowMat: THREE.MeshStandardMaterial,
  radialSegments: number,
  heightSteps: number
): THREE.Group {
  const bellGroup = new THREE.Group();

  const points: THREE.Vector2[] = [];
  for (let i = 0; i <= heightSteps; i++) {
    const t = i / heightSteps;
    const y = t * height;
    let r: number;
    if (t < 0.84) {
      const k = t / 0.84;
      r = exitRadius - (exitRadius - throatRadius) * Math.pow(k, 1.48);
    } else {
      const k = (t - 0.84) / 0.16;
      r = throatRadius + exitRadius * 0.16 * k;
    }
    points.push(new THREE.Vector2(r, y));
  }

  const outerGeo = new THREE.LatheGeometry(points, radialSegments);
  const outerMesh = new THREE.Mesh(outerGeo, exteriorMat);
  outerMesh.castShadow = true;
  bellGroup.add(outerMesh);

  const innerPoints = points
    .filter((_, idx) => idx === 0 || idx === heightSteps || idx % 2 === 1)
    .map((p) => new THREE.Vector2(Math.max(0.02, p.x * 0.91), p.y + 0.02));
  const innerGeo = new THREE.LatheGeometry(innerPoints, Math.max(10, radialSegments - 2));
  const innerMesh = new THREE.Mesh(innerGeo, glowMat);
  bellGroup.add(innerMesh);

  // Authentic turbine-exhaust / regenerative cooling manifold band around mid-bell
  const bandR = THREE.MathUtils.lerp(exitRadius, throatRadius, 0.36);
  const bandMesh = new THREE.Mesh(
    new THREE.CylinderGeometry(bandR * 1.03, bandR * 1.06, height * 0.11, radialSegments, 1, true),
    exteriorMat
  );
  bandMesh.position.y = height * 0.36;
  bellGroup.add(bandMesh);

  // Reinforced bottom exit lip (lean flange collar, ~85% fewer tris than torus)
  const lipMesh = new THREE.Mesh(
    new THREE.CylinderGeometry(
      exitRadius * 1.03,
      exitRadius * 1.0,
      height * 0.055,
      radialSegments,
      1,
      true
    ),
    exteriorMat
  );
  lipMesh.position.y = height * 0.028;
  bellGroup.add(lipMesh);

  return bellGroup;
}

/**
 * Articulated separation clamp latch pivoted at local (0, 0, 0).
 * Rotating clampPivot.rotation.z negatively swings the latch arm cleanly outward.
 */
function buildSeparationClamp(
  armMat: THREE.Material,
  hingeMat: THREE.Material,
  scale = 1.0
): THREE.Group {
  const pivot = new THREE.Group();

  const knuckle = new THREE.Mesh(
    new THREE.CylinderGeometry(0.05 * scale, 0.05 * scale, 0.22 * scale, 10),
    hingeMat
  );
  knuckle.rotation.x = Math.PI / 2;
  pivot.add(knuckle);

  const arm = new THREE.Mesh(
    new THREE.BoxGeometry(0.072 * scale, 0.42 * scale, 0.15 * scale),
    armMat
  );
  arm.position.set(0.04 * scale, 0.19 * scale, 0);
  arm.castShadow = true;
  pivot.add(arm);

  const jaw = new THREE.Mesh(
    new THREE.BoxGeometry(0.14 * scale, 0.08 * scale, 0.17 * scale),
    hingeMat
  );
  jaw.position.set(0.005 * scale, 0.39 * scale, 0);
  pivot.add(jaw);

  return pivot;
}

// Iconic Saturn V 1 center + 4 corners (X-configuration aligned with the 4 fins)
const S1_F1_ENGINE_OFFSETS: ReadonlyArray<{ x: number; z: number; scale: number }> = [
  { x: 0, z: 0, scale: 1.0 },
  { x: 0.86, z: 0.86, scale: 0.94 },
  { x: -0.86, z: 0.86, scale: 0.94 },
  { x: -0.86, z: -0.86, scale: 0.94 },
  { x: 0.86, z: -0.86, scale: 0.94 },
];

// Iconic S-II 5x J-2 cluster: 1 center + 4 corners inside lower interstage bay
const S2_J2_ENGINE_OFFSETS: ReadonlyArray<{ x: number; z: number; scale: number }> = [
  { x: 0, z: 0, scale: 0.95 },
  { x: 0.78, z: 0.78, scale: 0.85 },
  { x: -0.78, z: 0.78, scale: 0.85 },
  { x: -0.78, z: -0.78, scale: 0.85 },
  { x: 0.78, z: -0.78, scale: 0.85 },
];

export const saturnVSpec: RocketSpec = {
  id: 'saturn-v',
  name: 'Saturn V',
  icon: 'saturnV',
  cryoVentPos: { x: 1.72, y: 12.6, z: 0 },
  chuteCenterY: 6.4,
  stages: [
    {
      id: 'saturnv-stage1',
      heightM: 14.0,
      radiusM: 1.68,
      dryMassKg: 30_000,
      fuelMassKg: 210_000,
      thrustN: 11_600_000,
      burnSeconds: 48.0,
      engineCount: 5,
      plumeStyle: 'kerolox',
      engineOffsets: S1_F1_ENGINE_OFFSETS,
    },
    {
      id: 'saturnv-stage2',
      heightM: 11.4,
      radiusM: 1.68,
      dryMassKg: 8_200,
      fuelMassKg: 58_000,
      thrustN: 3_100_000,
      burnSeconds: 38.0,
      engineCount: 5,
      plumeStyle: 'hydrolox',
      engineOffsets: S2_J2_ENGINE_OFFSETS,
    },
    {
      id: 'saturnv-stage3',
      heightM: 5.4,
      radiusM: 1.18,
      dryMassKg: 5_800,
      fuelMassKg: 900,
      thrustN: 92_000,
      burnSeconds: 3.5,
      engineCount: 1,
      plumeStyle: 'methalox',
      engineOffsets: [{ x: 0, z: 0, scale: 0.65 }],
    },
  ],

  buildMeshes(): RocketBuildResult {
    const stage1 = new THREE.Group();
    stage1.name = 'saturnv-stage1';
    const stage2 = new THREE.Group();
    stage2.name = 'saturnv-stage2';
    const stage3 = new THREE.Group();
    stage3.name = 'saturnv-stage3';
    const parachutes = new THREE.Group();
    parachutes.name = 'saturnv-parachutes';

    const tex = getTextures();

    // Physically based golden-hour aerospace materials
    const s1HullMat = new THREE.MeshStandardMaterial({
      map: tex.s1.map,
      roughnessMap: tex.s1.roughnessMap,
      metalnessMap: tex.s1.metalnessMap,
      roughness: 1.0,
      metalness: 1.0,
    });
    const s2HullMat = new THREE.MeshStandardMaterial({
      map: tex.s2.map,
      roughnessMap: tex.s2.roughnessMap,
      roughness: 0.92,
      metalness: 0.16,
    });
    const s4bHullMat = new THREE.MeshStandardMaterial({
      map: tex.s4b.map,
      roughnessMap: tex.s4b.roughnessMap,
      roughness: 0.9,
      metalness: 0.18,
    });
    const smHullMat = new THREE.MeshStandardMaterial({
      map: tex.sm.map,
      roughnessMap: tex.sm.roughnessMap,
      metalnessMap: tex.sm.metalnessMap,
      roughness: 1.0,
      metalness: 1.0,
    });
    const cmHullMat = new THREE.MeshPhysicalMaterial({
      map: tex.cm.map,
      roughnessMap: tex.cm.roughnessMap,
      roughness: 0.86,
      metalness: 0.62,
      clearcoat: 0.25,
      clearcoatRoughness: 0.42,
    });

    const matteBlackMat = new THREE.MeshStandardMaterial({
      color: 0x191c22,
      roughness: 0.56,
      metalness: 0.22,
    });
    const matteBlackDoubleMat = matteBlackMat.clone();
    matteBlackDoubleMat.side = THREE.DoubleSide;

    const fairingWhiteMat = new THREE.MeshStandardMaterial({
      color: 0xd8d7d0,
      roughness: 0.6,
      metalness: 0.14,
    });
    const lesWhiteMat = new THREE.MeshStandardMaterial({
      color: 0xdeddd6,
      roughness: 0.64,
      metalness: 0.12,
    });
    const brushedAluminumMat = new THREE.MeshStandardMaterial({
      color: 0xaab0b6,
      roughness: 0.3,
      metalness: 0.88,
    });
    const gunmetalMat = new THREE.MeshStandardMaterial({
      color: 0x3e4249,
      roughness: 0.4,
      metalness: 0.8,
    });
    const gunmetalDoubleMat = gunmetalMat.clone();
    gunmetalDoubleMat.side = THREE.DoubleSide;

    const sootNozzleMat = new THREE.MeshStandardMaterial({
      color: 0x262528,
      roughness: 0.46,
      metalness: 0.8,
      side: THREE.DoubleSide,
    });
    const charredHeatShieldMat = new THREE.MeshStandardMaterial({
      color: 0x261f1c,
      roughness: 0.88,
      metalness: 0.12,
    });
    const windowMat = new THREE.MeshPhysicalMaterial({
      color: 0x0f1822,
      roughness: 0.08,
      metalness: 0.48,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
    });

    const stage1NozzleGlow: THREE.MeshStandardMaterial[] = [];
    const stage2NozzleGlow: THREE.MeshStandardMaterial[] = [];
    const stage1Clamps: THREE.Object3D[] = [];
    const stage2Clamps: THREE.Object3D[] = [];

    // =========================================================================
    // STAGE 1: S-IC BOOSTER (y = 0 .. 14.0, r = 1.68)
    // =========================================================================
    const s1Tank = new THREE.Mesh(
      new THREE.CylinderGeometry(1.68, 1.68, 11.4, 24, 1, true),
      s1HullMat
    );
    s1Tank.position.y = 2.0 + 5.7; // y = 2.0 .. 13.4
    s1Tank.castShadow = true;
    s1Tank.receiveShadow = true;
    stage1.add(s1Tank);

    // Matte-black base thrust skirt (y = 1.04 .. 2.06)
    const s1Skirt = new THREE.Mesh(
      new THREE.CylinderGeometry(1.69, 1.81, 1.02, 24, 1, true),
      matteBlackMat
    );
    s1Skirt.position.y = 1.55;
    s1Skirt.castShadow = true;
    stage1.add(s1Skirt);

    // Thermal base heat-shield deck plate
    const s1Deck = new THREE.Mesh(
      new THREE.CylinderGeometry(1.77, 1.77, 0.16, 20),
      charredHeatShieldMat
    );
    s1Deck.position.y = 1.08;
    stage1.add(s1Deck);

    // Open upper interstage rim & internal LOX bulkhead bay (y = 13.4 .. 14.0)
    const s1TopRing = new THREE.Mesh(
      new THREE.CylinderGeometry(1.68, 1.68, 0.6, 24, 1, true),
      matteBlackDoubleMat
    );
    s1TopRing.position.y = 13.7;
    stage1.add(s1TopRing);

    const s1InnerLiner = new THREE.Mesh(
      new THREE.CylinderGeometry(1.56, 1.58, 0.58, 20, 1, true),
      gunmetalDoubleMat
    );
    s1InnerLiner.position.y = 13.7;
    stage1.add(s1InnerLiner);

    const s1TopLip = new THREE.Mesh(
      new THREE.RingGeometry(1.54, 1.69, 24),
      brushedAluminumMat
    );
    s1TopLip.rotation.x = -Math.PI / 2;
    s1TopLip.position.y = 13.99;
    stage1.add(s1TopLip);

    const s1SepFlange = new THREE.Mesh(
      new THREE.CylinderGeometry(1.71, 1.71, 0.08, 24, 1, true),
      brushedAluminumMat
    );
    s1SepFlange.position.y = 13.96;
    stage1.add(s1SepFlange);

    // Domed brushed-aluminum LOX upper bulkhead revealed on Stage 1 separation
    const s1LoxDome = new THREE.Mesh(
      new THREE.SphereGeometry(1.55, 16, 5, 0, Math.PI * 2, 0, Math.PI * 0.5),
      brushedAluminumMat
    );
    s1LoxDome.position.y = 13.4;
    s1LoxDome.scale.set(1.0, 0.34, 1.0);
    stage1.add(s1LoxDome);

    const s1PolarCap = new THREE.Mesh(
      new THREE.CylinderGeometry(0.24, 0.3, 0.14, 12),
      gunmetalMat
    );
    s1PolarCap.position.y = 13.9;
    stage1.add(s1PolarCap);

    // 4 internal pneumatic separation pusher rods + 4 structural ribs
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2;
      const strut = new THREE.Mesh(
        new THREE.CylinderGeometry(0.055, 0.07, 0.42, 6),
        brushedAluminumMat
      );
      strut.position.set(Math.cos(a) * 0.88, 13.78, Math.sin(a) * 0.88);
      stage1.add(strut);

      const ribAngle = a + Math.PI / 4;
      const rib = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.54, 0.08), brushedAluminumMat);
      rib.position.set(Math.cos(ribAngle) * 1.54, 13.7, Math.sin(ribAngle) * 1.54);
      rib.rotation.y = -ribAngle;
      stage1.add(rib);
    }

    // 4 articulated separation clamp latches around Stage 1 top rim (y = 13.94)
    for (let i = 0; i < 4; i++) {
      const angle = (i * Math.PI) / 2 + Math.PI / 4;
      const clampMount = new THREE.Group();
      clampMount.position.y = 13.94;
      clampMount.rotation.y = angle;

      const clampPivot = buildSeparationClamp(brushedAluminumMat, gunmetalMat, 1.0);
      clampPivot.name = `stage1-clamp-${i}`;
      clampPivot.position.set(1.69, 0, 0);
      clampMount.add(clampPivot);

      stage1.add(clampMount);
      stage1Clamps.push(clampPivot);
    }

    // 4 flared black-and-white aerodynamic F-1 engine fairings & swept stabilizer fins
    // Placed at 45° diagonals cleanly between the launchpad hold-down clamps (0, 90°, 180°, 270°)
    const finBladeShape = new THREE.Shape();
    finBladeShape.moveTo(0, 0);
    finBladeShape.lineTo(1.02, -0.08);
    finBladeShape.lineTo(1.02, 0.52);
    finBladeShape.lineTo(0, 1.88);
    finBladeShape.closePath();

    const finBladeGeo = new THREE.ExtrudeGeometry(finBladeShape, {
      depth: 0.06,
      bevelEnabled: true,
      bevelThickness: 0.015,
      bevelSize: 0.012,
      bevelSegments: 1,
    });
    finBladeGeo.translate(0, 0, -0.03);

    const finWhiteStripeShape = new THREE.Shape();
    finWhiteStripeShape.moveTo(0.62, -0.05);
    finWhiteStripeShape.lineTo(1.01, -0.075);
    finWhiteStripeShape.lineTo(1.01, 0.52);
    finWhiteStripeShape.lineTo(0.62, 1.04);
    finWhiteStripeShape.closePath();
    const finWhiteStripeGeo = new THREE.ExtrudeGeometry(finWhiteStripeShape, {
      depth: 0.092,
      bevelEnabled: false,
    });
    finWhiteStripeGeo.translate(0, 0, -0.046);

    const lowerFairingGeo = new THREE.CylinderGeometry(0.24, 0.36, 1.56, 8);
    const upperFairingGeo = new THREE.CylinderGeometry(0.06, 0.24, 1.82, 8);

    for (let i = 0; i < 4; i++) {
      const angle = (i * Math.PI) / 2 + Math.PI / 4;
      const finGroup = new THREE.Group();
      finGroup.rotation.y = angle;

      // Flared matte-black lower F-1 engine fairing
      const lowerPod = new THREE.Mesh(lowerFairingGeo, matteBlackMat);
      lowerPod.position.set(1.68, 1.84, 0);
      lowerPod.rotation.z = 0.08;
      lowerPod.castShadow = true;
      finGroup.add(lowerPod);

      // Tapered crisp white upper fairing transition hugging tank wall
      const upperPod = new THREE.Mesh(upperFairingGeo, fairingWhiteMat);
      upperPod.position.set(1.62, 3.48, 0);
      upperPod.rotation.z = 0.075;
      upperPod.castShadow = true;
      finGroup.add(upperPod);

      // Matte-black swept aerodynamic fin blade
      const blade = new THREE.Mesh(finBladeGeo, matteBlackMat);
      blade.position.set(1.74, 1.12, 0);
      blade.castShadow = true;
      finGroup.add(blade);

      // Authentic white outer chevron accent panel on each Saturn V fin
      const whiteTip = new THREE.Mesh(finWhiteStripeGeo, fairingWhiteMat);
      whiteTip.position.set(1.74, 1.12, 0);
      finGroup.add(whiteTip);

      stage1.add(finGroup);
    }

    // Two slim external LOX/systems cable tunnels running up opposite tank walls
    const tunnel1 = new THREE.Mesh(new THREE.BoxGeometry(0.11, 11.1, 0.14), fairingWhiteMat);
    tunnel1.position.set(1.71, 7.65, 0.22);
    stage1.add(tunnel1);
    const tunnel2 = new THREE.Mesh(new THREE.BoxGeometry(0.1, 10.6, 0.12), matteBlackMat);
    tunnel2.position.set(-1.71, 7.35, -0.22);
    stage1.add(tunnel2);

    // 5 clustered F-1 engine bells (1 center + 4 corners) with soot-tinted exteriors
    for (const offset of S1_F1_ENGINE_OFFSETS) {
      const glowMat = new THREE.MeshStandardMaterial({
        color: 0x362014,
        emissive: new THREE.Color(0xff9434),
        emissiveIntensity: 0,
        roughness: 0.48,
        metalness: 0.35,
        side: THREE.BackSide,
      });
      stage1NozzleGlow.push(glowMat);

      const bell = buildEngineBell(
        0.2 * offset.scale,
        0.47 * offset.scale,
        1.14,
        sootNozzleMat,
        glowMat,
        12,
        4
      );
      bell.position.set(offset.x, 0.0, offset.z);
      stage1.add(bell);
    }

    // =========================================================================
    // STAGE 2: S-II + S-IVB (y = 0 .. 11.4, r = 1.68 -> 1.18)
    // =========================================================================
    // Open matte-black S-IC/S-II lower interstage ring (y = 0 .. 1.55)
    const s2Interstage = new THREE.Mesh(
      new THREE.CylinderGeometry(1.68, 1.68, 1.55, 24, 1, true),
      matteBlackDoubleMat
    );
    s2Interstage.position.y = 0.775;
    s2Interstage.castShadow = true;
    stage2.add(s2Interstage);

    const s2BaseRing = new THREE.Mesh(
      new THREE.CylinderGeometry(1.71, 1.71, 0.08, 24, 1, true),
      brushedAluminumMat
    );
    s2BaseRing.position.y = 0.05;
    stage2.add(s2BaseRing);

    const s2AftBulkhead = new THREE.Mesh(
      new THREE.CylinderGeometry(1.64, 1.65, 0.14, 20),
      gunmetalMat
    );
    s2AftBulkhead.position.y = 1.52;
    stage2.add(s2AftBulkhead);

    // 5× J-2 vacuum engine bells tucked inside lower black interstage bay
    for (const offset of S2_J2_ENGINE_OFFSETS) {
      const j2GlowMat = new THREE.MeshStandardMaterial({
        color: 0x36241b,
        emissive: new THREE.Color(0xff8434),
        emissiveIntensity: 0,
        roughness: 0.42,
        metalness: 0.44,
        side: THREE.BackSide,
      });
      stage2NozzleGlow.push(j2GlowMat);

      const bell = buildEngineBell(
        0.14 * offset.scale,
        0.4 * offset.scale,
        1.32,
        sootNozzleMat,
        j2GlowMat,
        10,
        4
      );
      bell.position.set(offset.x, 0.18, offset.z);
      stage2.add(bell);
    }

    // S-II white cryogenic LH2/LOX tank (y = 1.55 .. 5.55, r = 1.68)
    const s2Tank = new THREE.Mesh(
      new THREE.CylinderGeometry(1.68, 1.68, 4.0, 24, 1, true),
      s2HullMat
    );
    s2Tank.position.y = 3.55;
    s2Tank.castShadow = true;
    s2Tank.receiveShadow = true;
    stage2.add(s2Tank);

    // Slim external systems tunnel & 4 compact ullage motor blisters around lower S-II skirt
    const s2Tunnel = new THREE.Mesh(new THREE.BoxGeometry(0.1, 3.85, 0.12), matteBlackMat);
    s2Tunnel.position.set(-1.71, 3.55, 0);
    stage2.add(s2Tunnel);

    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2 + Math.PI / 4;
      const blister = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.56, 0.18), matteBlackMat);
      blister.position.set(Math.cos(a) * 1.7, 1.25, Math.sin(a) * 1.7);
      blister.rotation.y = -a;
      stage2.add(blister);
    }

    // Iconic tapered conical black S-II / S-IVB interstage (y = 5.55 .. 7.15, r = 1.68 -> 1.18)
    const s2To4bCone = new THREE.Mesh(
      new THREE.CylinderGeometry(1.18, 1.68, 1.6, 24, 1, true),
      matteBlackMat
    );
    s2To4bCone.position.y = 6.35;
    s2To4bCone.castShadow = true;
    s2To4bCone.receiveShadow = true;
    stage2.add(s2To4bCone);

    const coneBotRing = new THREE.Mesh(
      new THREE.CylinderGeometry(1.695, 1.705, 0.07, 24, 1, true),
      brushedAluminumMat
    );
    coneBotRing.position.y = 5.55;
    stage2.add(coneBotRing);

    const coneTopRing = new THREE.Mesh(
      new THREE.CylinderGeometry(1.195, 1.205, 0.065, 22, 1, true),
      brushedAluminumMat
    );
    coneTopRing.position.y = 7.15;
    stage2.add(coneTopRing);

    // S-IVB upper tank with iconic bold black-and-white roll blocks (y = 7.15 .. 10.65, r = 1.18)
    const s4bTank = new THREE.Mesh(
      new THREE.CylinderGeometry(1.18, 1.18, 3.5, 22, 1, true),
      s4bHullMat
    );
    s4bTank.position.y = 8.9;
    s4bTank.castShadow = true;
    s4bTank.receiveShadow = true;
    stage2.add(s4bTank);

    // Twin APS auxiliary propulsion pods mounted on opposite sides of lower S-IVB
    for (const sideSign of [-1, 1]) {
      const aps = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.72, 0.2), matteBlackMat);
      aps.position.set(sideSign * 1.2, 7.72, 0);
      stage2.add(aps);
    }

    // Open upper Instrument Unit / SLA adapter collar (y = 10.65 .. 11.40)
    const s2UpperCollar = new THREE.Mesh(
      new THREE.CylinderGeometry(1.18, 1.18, 0.75, 22, 1, true),
      matteBlackDoubleMat
    );
    s2UpperCollar.position.y = 11.025;
    stage2.add(s2UpperCollar);

    const s2UpperLiner = new THREE.Mesh(
      new THREE.CylinderGeometry(1.08, 1.1, 0.68, 18, 1, true),
      gunmetalDoubleMat
    );
    s2UpperLiner.position.y = 11.02;
    stage2.add(s2UpperLiner);

    const s2TopDome = new THREE.Mesh(
      new THREE.SphereGeometry(1.08, 16, 5, 0, Math.PI * 2, 0, Math.PI * 0.5),
      brushedAluminumMat
    );
    s2TopDome.position.y = 10.72;
    s2TopDome.scale.set(1.0, 0.34, 1.0);
    stage2.add(s2TopDome);

    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2;
      const strut = new THREE.Mesh(
        new THREE.CylinderGeometry(0.036, 0.048, 0.36, 6),
        brushedAluminumMat
      );
      strut.position.set(Math.cos(a) * 0.72, 11.16, Math.sin(a) * 0.72);
      stage2.add(strut);
    }

    const s2PayloadRing = new THREE.Mesh(
      new THREE.CylinderGeometry(1.205, 1.205, 0.075, 22, 1, true),
      brushedAluminumMat
    );
    s2PayloadRing.position.y = 11.37;
    stage2.add(s2PayloadRing);

    const s2PayloadLip = new THREE.Mesh(
      new THREE.RingGeometry(1.06, 1.19, 22),
      brushedAluminumMat
    );
    s2PayloadLip.rotation.x = -Math.PI / 2;
    s2PayloadLip.position.y = 11.39;
    stage2.add(s2PayloadLip);

    // 4 articulated separation clamp latches around Stage 2 top rim (y = 11.35)
    for (let i = 0; i < 4; i++) {
      const angle = (i * Math.PI) / 2 + Math.PI / 4;
      const clampMount = new THREE.Group();
      clampMount.position.y = 11.35;
      clampMount.rotation.y = angle;

      const clampPivot = buildSeparationClamp(brushedAluminumMat, gunmetalMat, 0.85);
      clampPivot.name = `stage2-clamp-${i}`;
      clampPivot.position.set(1.2, 0, 0);
      clampMount.add(clampPivot);

      stage2.add(clampMount);
      stage2Clamps.push(clampPivot);
    }

    // =========================================================================
    // STAGE 3: APOLLO CSM (y = 0 .. 4.25) + LES NOSE CAP (y = 4.15 .. 7.7)
    // =========================================================================
    // Service Module aft bay collar + recessed dark SPS engine nozzle rim (cleanly flush at y=0)
    const spsRim = new THREE.Mesh(
      new THREE.CylinderGeometry(0.42, 0.66, 0.36, 14, 1, true),
      sootNozzleMat
    );
    spsRim.position.y = 0.18;
    stage3.add(spsRim);

    const spsThroatCap = new THREE.Mesh(
      new THREE.CircleGeometry(0.42, 12),
      charredHeatShieldMat
    );
    spsThroatCap.rotation.x = Math.PI / 2;
    spsThroatCap.position.y = 0.35;
    stage3.add(spsThroatCap);

    const smAftSkirt = new THREE.Mesh(
      new THREE.CylinderGeometry(1.18, 1.08, 0.36, 24, 1, true),
      gunmetalDoubleMat
    );
    smAftSkirt.position.y = 0.18;
    smAftSkirt.castShadow = true;
    stage3.add(smAftSkirt);

    const smAftAnnulus = new THREE.Mesh(
      new THREE.RingGeometry(0.66, 1.08, 22),
      gunmetalMat
    );
    smAftAnnulus.rotation.x = Math.PI / 2;
    smAftAnnulus.position.y = 0.005;
    stage3.add(smAftAnnulus);

    // Metallic brushed-aluminum Service Module (y = 0.36 .. 2.48, r = 1.18)
    const smBody = new THREE.Mesh(
      new THREE.CylinderGeometry(1.18, 1.18, 2.12, 24, 1, true),
      smHullMat
    );
    smBody.position.y = 1.42;
    smBody.castShadow = true;
    smBody.receiveShadow = true;
    stage3.add(smBody);

    // Crisp aluminum ring dividing Service Module and Command Module aft heat shield
    const smTopRing = new THREE.Mesh(
      new THREE.CylinderGeometry(1.2, 1.2, 0.06, 24, 1, true),
      brushedAluminumMat
    );
    smTopRing.position.y = 2.45;
    stage3.add(smTopRing);

    // 4 iconic Apollo Service Module quad RCS thruster pods
    const rcsPodGeo = new THREE.BoxGeometry(0.16, 0.36, 0.22);
    const rcsNozGeo = new THREE.CylinderGeometry(0.024, 0.042, 0.1, 5);
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2 + Math.PI / 4;
      const rcsGroup = new THREE.Group();
      rcsGroup.position.set(Math.cos(a) * 1.2, 1.56, Math.sin(a) * 1.2);
      rcsGroup.rotation.y = -a;

      const housing = new THREE.Mesh(rcsPodGeo, brushedAluminumMat);
      housing.castShadow = true;
      rcsGroup.add(housing);

      // Four tiny cruciform attitude nozzles (±Y and ±Z)
      const upNoz = new THREE.Mesh(rcsNozGeo, sootNozzleMat);
      upNoz.position.set(0.05, 0.22, 0);
      rcsGroup.add(upNoz);
      const dnNoz = new THREE.Mesh(rcsNozGeo, sootNozzleMat);
      dnNoz.position.set(0.05, -0.22, 0);
      dnNoz.rotation.z = Math.PI;
      rcsGroup.add(dnNoz);
      const fwdNoz = new THREE.Mesh(rcsNozGeo, sootNozzleMat);
      fwdNoz.position.set(0.05, 0, 0.14);
      fwdNoz.rotation.x = Math.PI / 2;
      rcsGroup.add(fwdNoz);
      const aftNoz = new THREE.Mesh(rcsNozGeo, sootNozzleMat);
      aftNoz.position.set(0.05, 0, -0.14);
      aftNoz.rotation.x = -Math.PI / 2;
      rcsGroup.add(aftNoz);

      stage3.add(rcsGroup);
    }

    // Dark charred aft heat-shield rounded lip (y = 2.44 .. 2.68)
    const hsPoints = [
      new THREE.Vector2(1.14, 2.44),
      new THREE.Vector2(1.21, 2.52),
      new THREE.Vector2(1.22, 2.6),
      new THREE.Vector2(1.18, 2.68),
    ];
    const cmHeatShieldLip = new THREE.Mesh(
      new THREE.LatheGeometry(hsPoints, 24),
      charredHeatShieldMat
    );
    cmHeatShieldLip.castShadow = true;
    stage3.add(cmHeatShieldLip);

    // Conical Apollo Command Module gumdrop hull (y = 2.66 .. 4.18, r = 1.18 -> 0.36)
    const cmPoints = [
      new THREE.Vector2(1.18, 2.66),
      new THREE.Vector2(1.06, 2.94),
      new THREE.Vector2(0.84, 3.36),
      new THREE.Vector2(0.61, 3.78),
      new THREE.Vector2(0.41, 4.12),
      new THREE.Vector2(0.36, 4.18),
    ];
    const cmHull = new THREE.Mesh(new THREE.LatheGeometry(cmPoints, 24), cmHullMat);
    cmHull.castShadow = true;
    cmHull.receiveShadow = true;
    stage3.add(cmHull);

    // Subtle 3D hatch window bezel & flanking rendezvous windows on +X side
    const hatchGroup = new THREE.Group();
    const hatchBezel = new THREE.Mesh(
      new THREE.BoxGeometry(0.06, 0.22, 0.18),
      brushedAluminumMat
    );
    hatchBezel.position.set(0.79, 3.44, 0);
    hatchBezel.rotation.z = 0.49;
    hatchGroup.add(hatchBezel);

    const hatchGlass = new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.16, 0.12), windowMat);
    hatchGlass.position.set(0.8, 3.44, 0);
    hatchGlass.rotation.z = 0.49;
    hatchGroup.add(hatchGlass);

    for (const side of [-1, 1]) {
      const rWinAngle = side * 0.42;
      const rwGroup = new THREE.Group();
      rwGroup.rotation.y = rWinAngle;
      const rGlass = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.14, 0.12), windowMat);
      rGlass.position.set(0.71, 3.6, 0);
      rGlass.rotation.z = 0.49;
      rwGroup.add(rGlass);
      stage3.add(rwGroup);
    }
    stage3.add(hatchGroup);

    // Dark forward apex parachute deck exposed once LES noseCap pops off
    const cmDeck = new THREE.Mesh(
      new THREE.CylinderGeometry(0.36, 0.38, 0.12, 18),
      matteBlackMat
    );
    cmDeck.position.y = 4.2;
    stage3.add(cmDeck);

    // =========================================================================
    // NOSE CAP: APOLLO LAUNCH ESCAPE SYSTEM (LES) — mounted at noseCapY: 4.15
    // =========================================================================
    const noseCap = new THREE.Group();
    noseCap.name = 'noseCap';

    // White fiberglass Boost Protective Cover (BPC) wrapping CM apex cleanly
    const bpc = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.45, 0.5, 16), lesWhiteMat);
    bpc.position.y = 0.23;
    bpc.castShadow = true;
    noseCap.add(bpc);

    const bpcCollar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.2, 0.2, 0.08, 12),
      brushedAluminumMat
    );
    bpcCollar.position.y = 0.48;
    noseCap.add(bpcCollar);

    // Slender 4-leg escape tower truss lattice (y = 0.48 .. 1.38)
    const legGeo = new THREE.CylinderGeometry(0.022, 0.026, 0.94, 5);
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2 + Math.PI / 4;
      const leg = new THREE.Mesh(legGeo, brushedAluminumMat);
      leg.position.set(Math.cos(a) * 0.19, 0.93, Math.sin(a) * 0.19);
      leg.rotation.z = Math.cos(a) * 0.11;
      leg.rotation.x = -Math.sin(a) * 0.11;
      noseCap.add(leg);
    }
    // Two mid horizontal ring braces giving the lattice crisp silhouette readability
    for (const ry of [0.8, 1.12]) {
      const rr = THREE.MathUtils.lerp(0.22, 0.15, (ry - 0.48) / 0.9);
      const braceRing = new THREE.Mesh(
        new THREE.CylinderGeometry(rr, rr, 0.028, 12, 1, true),
        gunmetalDoubleMat
      );
      braceRing.position.y = ry;
      noseCap.add(braceRing);
    }

    // Launch Escape Motor housing (y = 1.36 .. 2.74)
    const lesMotor = new THREE.Mesh(
      new THREE.CylinderGeometry(0.145, 0.165, 1.38, 12),
      lesWhiteMat
    );
    lesMotor.position.y = 2.05;
    lesMotor.castShadow = true;
    noseCap.add(lesMotor);

    // Base black aero ring + 4 tiny canted exhaust nozzles at base of escape motor
    const lesBand = new THREE.Mesh(
      new THREE.CylinderGeometry(0.172, 0.174, 0.16, 12, 1, true),
      matteBlackMat
    );
    lesBand.position.y = 1.44;
    noseCap.add(lesBand);

    const lesNozGeo = new THREE.CylinderGeometry(0.025, 0.044, 0.18, 5);
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2;
      const noz = new THREE.Mesh(lesNozGeo, sootNozzleMat);
      noz.position.set(Math.cos(a) * 0.19, 1.4, Math.sin(a) * 0.19);
      noz.rotation.z = Math.cos(a) * 0.56;
      noz.rotation.x = -Math.sin(a) * 0.56;
      noseCap.add(noz);
    }

    // Upper black aero trim stripe & slender tapered Q-ball nose cone
    const lesTopBand = new THREE.Mesh(
      new THREE.CylinderGeometry(0.146, 0.148, 0.1, 12, 1, true),
      matteBlackMat
    );
    lesTopBand.position.y = 2.66;
    noseCap.add(lesTopBand);

    const lesCone = new THREE.Mesh(
      new THREE.CylinderGeometry(0.032, 0.145, 0.54, 12),
      lesWhiteMat
    );
    lesCone.position.y = 3.0;
    noseCap.add(lesCone);

    // Twin swept canard fins + metallic Q-ball pitot spike
    for (const side of [-1, 1]) {
      const canard = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.075, 0.02), matteBlackMat);
      canard.position.set(side * 0.14, 2.86, 0);
      canard.rotation.z = side * -0.45;
      noseCap.add(canard);
    }

    const qBallTip = new THREE.Mesh(
      new THREE.CylinderGeometry(0.008, 0.026, 0.28, 6),
      brushedAluminumMat
    );
    qBallTip.position.y = 3.4;
    noseCap.add(qBallTip);

    noseCap.position.set(0, 4.15, 0);
    stage3.add(noseCap);

    // =========================================================================
    // TRIPLE APOLLO ORANGE-AND-WHITE RINGSAIL PARACHUTES (CLOTH SHADER)
    // =========================================================================
    const sharedClothUniforms = {
      uTime: { value: 0 },
      uAirspeed: { value: 18 },
      uReef: { value: 1 },
      uSunDir: { value: new THREE.Vector3(90, 95, 45).normalize() },
    };

    const baseChuteCanopyMat = new THREE.MeshStandardMaterial({
      map: tex.chute,
      roughness: 0.78,
      metalness: 0.02,
      side: THREE.DoubleSide,
    });
    const cordMat = new THREE.LineBasicMaterial({
      color: 0xd9d6ce,
      transparent: true,
      opacity: 0.8,
    });

    const chuteCanopies: THREE.Group[] = [];
    const canopyCount = 3;
    const canopyRadius = 3.15;
    const lineLength = 9.5;
    const spreadAngle = 0.34;
    // 24 radial segments hit every one of the 12 gore seams (sin=0) and 12 gore peaks (|sin|=1)
    const domeGeo = new THREE.SphereGeometry(
      canopyRadius,
      24,
      8,
      0,
      Math.PI * 2,
      0.08,
      Math.PI * 0.44
    );

    for (let i = 0; i < canopyCount; i++) {
      const az = (i * Math.PI * 2) / canopyCount + Math.PI / 6;
      const chuteArm = new THREE.Group();
      chuteArm.rotation.y = az;

      const tiltedCluster = new THREE.Group();
      tiltedCluster.name = `chute-canopy-${i}`;
      tiltedCluster.rotation.z = -spreadAngle;

      const phaseOffset = i * 2.094;
      const canopyMat = i === 0 ? baseChuteCanopyMat : baseChuteCanopyMat.clone();
      canopyMat.customProgramCacheKey = () => 'saturnv-ringsail-cloth-v1';
      canopyMat.onBeforeCompile = (shader) => {
        shader.uniforms.uTime = sharedClothUniforms.uTime;
        shader.uniforms.uAirspeed = sharedClothUniforms.uAirspeed;
        shader.uniforms.uReef = sharedClothUniforms.uReef;
        shader.uniforms.uSunDir = sharedClothUniforms.uSunDir;
        shader.uniforms.uPhaseOffset = { value: phaseOffset };

        shader.vertexShader = shader.vertexShader
          .replace(
            '#include <common>',
            `#include <common>
            uniform float uTime;
            uniform float uAirspeed;
            uniform float uReef;
            uniform float uPhaseOffset;
            varying vec3 vChuteWorldPos;`
          )
          .replace(
            '#include <beginnormal_vertex>',
            `#include <beginnormal_vertex>
            {
              float _rLen = max(length(position), 0.0001);
              float _theta = acos(clamp(position.y / _rLen, -1.0, 1.0));
              float _thetaNorm = clamp((_theta - 0.08) / (3.14159265 * 0.44), 0.0, 1.0);
              float _azimuth = atan(position.z, position.x);
              float _sin6 = sin(_azimuth * 6.0);
              float _dGoreDaz = 6.0 * cos(_azimuth * 6.0) * (_sin6 / sqrt(_sin6 * _sin6 + 0.02));
              float _goreSlope = _dGoreDaz * 0.11 * sin(_thetaNorm * 3.14159) * (0.35 + 0.65 * uReef);
              vec3 _azTan = vec3(-sin(_azimuth), 0.0, cos(_azimuth));
              objectNormal = normalize(objectNormal - _azTan * (_goreSlope * 0.24));
            }`
          )
          .replace(
            '#include <begin_vertex>',
            `#include <begin_vertex>
            {
              float _rLen = max(length(transformed), 0.0001);
              float _theta = acos(clamp(transformed.y / _rLen, -1.0, 1.0));
              float _thetaNorm = clamp((_theta - 0.08) / (3.14159265 * 0.44), 0.0, 1.0);
              float _azimuth = atan(transformed.z, transformed.x);
              float _skirtMask = smoothstep(0.15, 1.0, _thetaNorm);

              float goreBulge = abs(sin(_azimuth * 6.0)) * 0.11 * sin(_thetaNorm * 3.14159) * (0.35 + 0.65 * uReef);
              float breathe = sin(uTime * 5.2 + uPhaseOffset) * 0.065 * _skirtMask;
              float ripple = sin(_thetaNorm * 20.0 - uTime * (9.5 + clamp(uAirspeed, 0.0, 50.0) * 0.45) + _azimuth * 3.0) * 0.032 * _skirtMask;

              float radialScale = 1.0 + goreBulge + breathe + ripple;
              transformed.xz *= radialScale;
              transformed.y += goreBulge * _rLen * 0.22;
            }`
          )
          .replace(
            '#include <project_vertex>',
            `#include <project_vertex>
            vChuteWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`
          );

        shader.fragmentShader = shader.fragmentShader
          .replace(
            '#include <common>',
            `#include <common>
            uniform vec3 uSunDir;
            varying vec3 vChuteWorldPos;`
          )
          .replace(
            '#include <opaque_fragment>',
            `{
              vec3 viewDir = normalize(cameraPosition - vChuteWorldPos);
              float backlit = pow(clamp(dot(-uSunDir, viewDir), 0.0, 1.0), 2.8) * 0.32;
              float ambientTrans = 0.12 * smoothstep(-0.05, 0.35, uSunDir.y);
              vec3 warmSunTint = vec3(1.04, 0.94, 0.80);
              outgoingLight += (backlit + ambientTrans) * diffuseColor.rgb * warmSunTint;
            }
            #include <opaque_fragment>`
          );
      };

      const dome = new THREE.Mesh(domeGeo, canopyMat);
      dome.name = 'canopy-dome';
      dome.position.y = lineLength;
      dome.scale.set(1.0, 0.82, 1.0);
      dome.castShadow = true;
      tiltedCluster.add(dome);

      const cordPositions: number[] = [];
      const hemY = lineLength + canopyRadius * 0.82 * Math.cos(0.08 + Math.PI * 0.44);
      const hemR = canopyRadius * Math.sin(0.08 + Math.PI * 0.44);
      const cordCount = 12;
      for (let c = 0; c < cordCount; c++) {
        const ca = (c * Math.PI * 2) / cordCount;
        cordPositions.push(0, 0, 0);
        cordPositions.push(Math.cos(ca) * hemR, hemY, Math.sin(ca) * hemR);
      }
      const cordGeo = new THREE.BufferGeometry();
      cordGeo.setAttribute('position', new THREE.Float32BufferAttribute(cordPositions, 3));
      const cords = new THREE.LineSegments(cordGeo, cordMat);
      cords.name = 'canopy-cords';
      tiltedCluster.add(cords);

      chuteArm.add(tiltedCluster);
      parachutes.add(chuteArm);
      chuteCanopies.push(tiltedCluster);
    }

    parachutes.position.set(0, 4.25, 0);
    parachutes.visible = false;
    parachutes.scale.setScalar(0.001);

    const updateChuteCloth = (
      timeSec: number,
      airspeedMps: number,
      reefFactor: number,
      sunDir: THREE.Vector3
    ): void => {
      sharedClothUniforms.uTime.value = timeSec;
      sharedClothUniforms.uAirspeed.value = airspeedMps;
      sharedClothUniforms.uReef.value = reefFactor;
      if (sunDir.lengthSq() > 1e-6) {
        sharedClothUniforms.uSunDir.value.copy(sunDir).normalize();
      }
    };

    return {
      stage1,
      stage2,
      stage3,
      parachutes,
      handles: {
        stage1NozzleGlow,
        stage2NozzleGlow,
        noseCap,
        noseCapY: 4.15,
        chuteMountY: 4.25,
        beaconPos: { x: 0.48, y: 3.9, z: 0 },
        chuteCanopies,
        stage1Clamps,
        stage2Clamps,
        updateChuteCloth,
      },
    };
  },
};
