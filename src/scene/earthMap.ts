import * as THREE from 'three';
import earthCloudsUrl from '../assets/earth/earth_clouds_1024.png';
import earthDayUrl from '../assets/earth/earth_day_4096.jpg';
import earthNormalUrl from '../assets/earth/earth_normal_2048.jpg';
import earthSpecularUrl from '../assets/earth/earth_specular_2048.jpg';

const loader = new THREE.TextureLoader();

const MASK_W = 512;
const MASK_H = 256;
let landMask: Uint8Array | null = null;
let landMaskLoading = false;

/**
 * Loads NASA's real 2K land/water specular mask into a compact 512x256 Uint8Array
 * for instant O(1) isLandAt(lat, lon) checks (in NASA's mask, dark pixels = land, bright = ocean).
 */
function ensureLandMaskLoaded(): void {
  if (landMask || landMaskLoading || typeof document === 'undefined') return;
  landMaskLoading = true;

  const img = new Image();
  img.onload = () => {
    const canvas = document.createElement('canvas');
    canvas.width = MASK_W;
    canvas.height = MASK_H;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(img, 0, 0, MASK_W, MASK_H);
    const data = ctx.getImageData(0, 0, MASK_W, MASK_H).data;
    const mask = new Uint8Array(MASK_W * MASK_H);
    for (let i = 0; i < MASK_W * MASK_H; i++) {
      // NASA earth_specular_2048: ocean is ~255, land is ~0..40
      mask[i] = data[i * 4] < 128 ? 1 : 0;
    }
    landMask = mask;
  };
  img.src = earthSpecularUrl;
}

/**
 * Real 4K (4096x2048) NASA Blue Marble Next Generation equirectangular daytime satellite map.
 * Bundled 100% offline inside the Vite/Capacitor app assets.
 */
export function createSatelliteEarthTexture(): THREE.CanvasTexture | THREE.Texture {
  ensureLandMaskLoaded();
  const tex = loader.load(earthDayUrl);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = 8;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  return tex;
}

/**
 * Real 2K (2048x1024) Earth topography normal map for authentic mountain relief
 * (Philippine Cordillera, Taiwan ranges, Japanese Alps, Himalayas, Andes).
 */
export function createEarthNormalTexture(): THREE.Texture {
  const tex = loader.load(earthNormalUrl);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = 8;
  return tex;
}

/**
 * Real NASA satellite global cloud cover layer (subtle transparent overlay).
 */
export function createGlobalCloudsTexture(): THREE.Texture {
  const tex = loader.load(earthCloudsUrl);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Fast O(1) land vs. ocean lookup backed directly by NASA's real coastline mask.
 */
export function isLandAt(latDeg: number, lonDeg: number): boolean {
  ensureLandMaskLoaded();
  if (!landMask) return false;
  const wrappedLon = ((((lonDeg + 180) % 360) + 360) % 360) - 180;
  const clampedLat = Math.max(-90, Math.min(90, latDeg));
  const x = Math.min(MASK_W - 1, Math.max(0, Math.floor(((wrappedLon + 180) / 360) * MASK_W)));
  const y = Math.min(MASK_H - 1, Math.max(0, Math.floor(((90 - clampedLat) / 180) * MASK_H)));
  return landMask[y * MASK_W + x] === 1;
}
