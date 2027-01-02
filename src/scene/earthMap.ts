import * as THREE from 'three';
import earthCloudsUrl from '../assets/earth/earth_clouds_1024.png';
import earthEastUrl from '../assets/earth/earth_east_4096.webp';
import earthNormalEastUrl from '../assets/earth/earth_normal_east.webp';
import earthNormalWestUrl from '../assets/earth/earth_normal_west.webp';
import earthSpecularUrl from '../assets/earth/earth_specular_2048.jpg';
import earthWestUrl from '../assets/earth/earth_west_4096.webp';
import luzonAlbedoUrl from '../assets/earth/luzon_2048.webp';
import luzonNormalUrl from '../assets/earth/luzon_normal_1024.webp';
import manilaBayAlbedoUrl from '../assets/earth/manila_bay_2048.webp';

const loader = new THREE.TextureLoader();

const MASK_W = 512;
const MASK_H = 256;
let landMask: Uint8Array | null = null;
let landMaskLoading = false;

export interface GeoBounds {
  lonMin: number;
  lonMax: number;
  latMin: number;
  latMax: number;
}

export const LUZON_BOUNDS: GeoBounds = {
  lonMin: 118.0,
  lonMax: 125.0,
  latMin: 11.5,
  latMax: 18.5,
};

export const MANILA_BAY_BOUNDS: GeoBounds = {
  lonMin: 120.25,
  lonMax: 121.55,
  latMin: 13.95,
  latMax: 15.25,
};

export interface EarthTextureBundle {
  westAlbedo: THREE.Texture;
  eastAlbedo: THREE.Texture;
  westNormal: THREE.Texture;
  eastNormal: THREE.Texture;
  specular: THREE.Texture;
  luzonAlbedo: THREE.Texture;
  luzonNormal: THREE.Texture;
  manilaBayAlbedo: THREE.Texture;
}

/** @deprecated Prefer EarthTextureBundle / createEarthTextureBundle for new scene code. */
export interface EarthHemisphereTextures {
  westMap: THREE.Texture;
  eastMap: THREE.Texture;
  westNormal: THREE.Texture;
  eastNormal: THREE.Texture;
}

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

function configureEarthTexture(
  tex: THREE.Texture,
  isColor: boolean,
  maxAnisotropy: number
): THREE.Texture {
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

/**
 * Full offline satellite texture bundle:
 * - Global 8K (8192x4096 combined) dual-hemisphere NASA Blue Marble Next Generation albedo & normals + specular mask
 * - Regional Sentinel-2 cloudless 2024 Luzon (2048x2048) & Copernicus 30m DEM normal map (1024x1024)
 * - High-resolution Manila Bay Sentinel-2 cloudless 2024 detail map (2048x2048)
 */
export function createEarthTextureBundle(maxAnisotropy = 8): EarthTextureBundle {
  ensureLandMaskLoaded();
  return {
    westAlbedo: configureEarthTexture(loader.load(earthWestUrl), true, maxAnisotropy),
    eastAlbedo: configureEarthTexture(loader.load(earthEastUrl), true, maxAnisotropy),
    westNormal: configureEarthTexture(loader.load(earthNormalWestUrl), false, maxAnisotropy),
    eastNormal: configureEarthTexture(loader.load(earthNormalEastUrl), false, maxAnisotropy),
    specular: configureEarthTexture(loader.load(earthSpecularUrl), false, maxAnisotropy),
    luzonAlbedo: configureEarthTexture(loader.load(luzonAlbedoUrl), true, maxAnisotropy),
    luzonNormal: configureEarthTexture(loader.load(luzonNormalUrl), false, maxAnisotropy),
    manilaBayAlbedo: configureEarthTexture(loader.load(manilaBayAlbedoUrl), true, maxAnisotropy),
  };
}

/**
 * @deprecated Prefer createEarthTextureBundle for global + regional satellite textures.
 */
export function createEarthHemisphereTextures(maxAnisotropy = 8): EarthHemisphereTextures {
  ensureLandMaskLoaded();
  return {
    westMap: configureEarthTexture(loader.load(earthWestUrl), true, maxAnisotropy),
    eastMap: configureEarthTexture(loader.load(earthEastUrl), true, maxAnisotropy),
    westNormal: configureEarthTexture(loader.load(earthNormalWestUrl), false, maxAnisotropy),
    eastNormal: configureEarthTexture(loader.load(earthNormalEastUrl), false, maxAnisotropy),
  };
}

/**
 * Real NASA satellite global cloud cover layer (subtle transparent overlay).
 */
export function createGlobalCloudsTexture(maxAnisotropy = 8): THREE.Texture {
  const tex = loader.load(earthCloudsUrl);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = maxAnisotropy;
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
