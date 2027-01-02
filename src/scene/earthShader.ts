import * as THREE from 'three';
import { ATMOSPHERE_GLSL_INCLUDE, R_EARTH_TRUE_KM } from './atmosphere';
import { LUZON_BOUNDS, MANILA_BAY_BOUNDS } from './earthMap';

export interface EarthHemisphereShaderOptions {
  hemisphere: 'west' | 'east';
  albedoMap: THREE.Texture;
  normalMap: THREE.Texture;
  specularMap: THREE.Texture;
  luzonAlbedo?: THREE.Texture;
  luzonNormal?: THREE.Texture;
  manilaBayAlbedo?: THREE.Texture;
  transmittanceLut: THREE.DataTexture;
  sunDir: THREE.Vector3;
}

let fallbackAlbedoTex: THREE.DataTexture | null = null;
let fallbackNormalTex: THREE.DataTexture | null = null;

function getFallbackAlbedo(): THREE.DataTexture {
  if (!fallbackAlbedoTex) {
    const data = new Uint8Array([128, 128, 128, 255]);
    fallbackAlbedoTex = new THREE.DataTexture(data, 1, 1, THREE.RGBAFormat);
    fallbackAlbedoTex.needsUpdate = true;
  }
  return fallbackAlbedoTex;
}

function getFallbackNormal(): THREE.DataTexture {
  if (!fallbackNormalTex) {
    const data = new Uint8Array([128, 128, 255, 255]);
    fallbackNormalTex = new THREE.DataTexture(data, 1, 1, THREE.RGBAFormat);
    fallbackNormalTex.needsUpdate = true;
  }
  return fallbackNormalTex;
}

/**
 * Custom PBR-inspired true-scale Earth hemisphere shader (1 world unit = 1 km).
 *
 * - Seamlessly composites NASA Blue Marble hemisphere albedo/normal with regional
 *   Luzon and Manila Bay high-resolution overlays on the East hemisphere using
 *   smooth feathered borders (zero rectangular box seams).
 * - Adds altitude-weighted 3-octave procedural terrain micro-detail below 35 km
 *   (fading smoothly to 0 by 45 km) so low/mid-altitude views stay crisp and tactile.
 * - Uses NASA's global specular mask (equirectangular UV) for matte land vs.
 *   restrained Fresnel + golden sun glint exclusively over water.
 * - Applies physical aerial perspective from the shared atmosphere transmittance LUT
 *   so the surface blends naturally into the curved horizon haze.
 */
export function createEarthHemisphereMaterial(
  opts: EarthHemisphereShaderOptions
): THREE.ShaderMaterial {
  const isEast = opts.hemisphere === 'east';
  const hasLuzon = isEast && Boolean(opts.luzonAlbedo) && Boolean(opts.luzonNormal);
  const hasManilaBay = isEast && Boolean(opts.manilaBayAlbedo);

  const uniforms: Record<string, THREE.IUniform> = {
    uAlbedoMap: { value: opts.albedoMap },
    uNormalMap: { value: opts.normalMap },
    uSpecularMap: { value: opts.specularMap },
    uLuzonAlbedo: { value: opts.luzonAlbedo ?? getFallbackAlbedo() },
    uLuzonNormal: { value: opts.luzonNormal ?? getFallbackNormal() },
    uManilaBayAlbedo: { value: opts.manilaBayAlbedo ?? getFallbackAlbedo() },
    uTransmittanceLut: { value: opts.transmittanceLut },
    uLuzonBounds: {
      value: new THREE.Vector4(
        LUZON_BOUNDS.lonMin,
        LUZON_BOUNDS.lonMax,
        LUZON_BOUNDS.latMin,
        LUZON_BOUNDS.latMax
      ),
    },
    uManilaBayBounds: {
      value: new THREE.Vector4(
        MANILA_BAY_BOUNDS.lonMin,
        MANILA_BAY_BOUNDS.lonMax,
        MANILA_BAY_BOUNDS.latMin,
        MANILA_BAY_BOUNDS.latMax
      ),
    },
    uSunDir: { value: opts.sunDir.clone().normalize() },
    uAltitudeKm: { value: 0.0 },
    uPlanetCenterKm: { value: new THREE.Vector3(0, -R_EARTH_TRUE_KM, 0) },
    uPlanetRadiusKm: { value: R_EARTH_TRUE_KM },
    uTime: { value: 0.0 },
    uIsEast: { value: isEast ? 1.0 : 0.0 },
    uHasLuzon: { value: hasLuzon ? 1.0 : 0.0 },
    uHasManilaBay: { value: hasManilaBay ? 1.0 : 0.0 },
  };

  return new THREE.ShaderMaterial({
    uniforms,
    fog: false,
    depthWrite: true,
    depthTest: true,
    defines: {
      IS_EAST_HEMISPHERE: isEast ? 1 : 0,
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vLocalDir;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      varying vec3 vWorldTangent;
      varying vec3 vWorldBitangent;

      void main() {
        vUv = uv;
        vec3 localDir = normalize(position);
        vLocalDir = localDir;

        float horizLen = length(vec2(localDir.x, localDir.z));
        vec3 localT = horizLen > 1e-4
          ? vec3(localDir.z / horizLen, 0.0, -localDir.x / horizLen)
          : vec3(1.0, 0.0, 0.0);
        vec3 localB = cross(localDir, localT);

        mat3 modelRot = mat3(modelMatrix);
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldPos = worldPos.xyz;
        vWorldNormal = normalize(modelRot * normal);
        vWorldTangent = normalize(modelRot * localT);
        vWorldBitangent = normalize(modelRot * localB);

        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;

      uniform sampler2D uAlbedoMap;
      uniform sampler2D uNormalMap;
      uniform sampler2D uSpecularMap;
      uniform sampler2D uLuzonAlbedo;
      uniform sampler2D uLuzonNormal;
      uniform sampler2D uManilaBayAlbedo;
      uniform sampler2D uTransmittanceLut;

      uniform vec4 uLuzonBounds;
      uniform vec4 uManilaBayBounds;
      uniform vec3 uSunDir;
      uniform float uAltitudeKm;
      uniform vec3 uPlanetCenterKm;
      uniform float uPlanetRadiusKm;
      uniform float uTime;
      uniform float uIsEast;
      uniform float uHasLuzon;
      uniform float uHasManilaBay;

      varying vec2 vUv;
      varying vec3 vLocalDir;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      varying vec3 vWorldTangent;
      varying vec3 vWorldBitangent;

      ${ATMOSPHERE_GLSL_INCLUDE}

      const float RAD_TO_DEG = 57.29577951308232;

      float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      float valueNoise2D(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        float a = hash21(i);
        float b = hash21(i + vec2(1.0, 0.0));
        float c = hash21(i + vec2(0.0, 1.0));
        float d = hash21(i + vec2(1.0, 1.0));
        return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
      }

      float fbm3(vec2 p) {
        float sum = 0.0;
        float amp = 0.54;
        mat2 rot = mat2(0.80, 0.60, -0.60, 0.80);
        for (int i = 0; i < 3; i++) {
          sum += amp * valueNoise2D(p);
          p = rot * p * 2.13 + vec2(11.7, 7.3);
          amp *= 0.48;
        }
        return sum;
      }

      void main() {
        vec3 localDir = normalize(vLocalDir);

        // Exact geographic coordinates matching Three.js SphereGeometry:
        //   x =  R * cos(lat) * cos(lon)
        //   y =  R * sin(lat)
        //   z = -R * cos(lat) * sin(lon)
        float latDeg = asin(clamp(localDir.y, -1.0, 1.0)) * RAD_TO_DEG;
        float lonDeg = atan(-localDir.z, localDir.x) * RAD_TO_DEG;

        // Global equirectangular UV derived from hemisphere vUv avoids seam wrap derivatives
        vec2 globalUv = vec2(vUv.x * 0.5 + uIsEast * 0.5, vUv.y);

        vec3 albedo = texture2D(uAlbedoMap, vUv).rgb;
        vec3 tangentNormal = texture2D(uNormalMap, vUv).xyz * 2.0 - 1.0;
        float normalStrength = 1.08;

        // NASA earth_specular_2048: ocean ≈ 1.0 (white), land ≈ 0.0 (dark)
        float specSample = texture2D(uSpecularMap, globalUv).r;
        float oceanMask = smoothstep(0.30, 0.66, specSample);

        #if IS_EAST_HEMISPHERE
          // Sample regional overlays unconditionally for clean mip derivatives, blend by feathered mask
          vec2 luzonSpan = uLuzonBounds.yw - uLuzonBounds.xz;
          vec2 luzonUv = vec2(
            (lonDeg - uLuzonBounds.x) / luzonSpan.x,
            (latDeg - uLuzonBounds.z) / luzonSpan.y
          );
          vec2 lEdge = min(luzonUv, 1.0 - luzonUv);
          float wLuzon = smoothstep(0.0, 0.12, lEdge.x) * smoothstep(0.0, 0.12, lEdge.y) * uHasLuzon;

          vec3 luzonAlb = texture2D(uLuzonAlbedo, clamp(luzonUv, 0.0, 1.0)).rgb;
          vec3 luzonNrm = texture2D(uLuzonNormal, clamp(luzonUv, 0.0, 1.0)).xyz * 2.0 - 1.0;
          albedo = mix(albedo, luzonAlb, wLuzon);
          tangentNormal = mix(tangentNormal, luzonNrm, wLuzon);
          normalStrength = mix(normalStrength, 1.52, wLuzon);

          vec2 baySpan = uManilaBayBounds.yw - uManilaBayBounds.xz;
          vec2 bayUv = vec2(
            (lonDeg - uManilaBayBounds.x) / baySpan.x,
            (latDeg - uManilaBayBounds.z) / baySpan.y
          );
          vec2 bEdge = min(bayUv, 1.0 - bayUv);
          float wBay = smoothstep(0.0, 0.15, bEdge.x) * smoothstep(0.0, 0.15, bEdge.y) * uHasManilaBay;

          vec3 bayAlb = texture2D(uManilaBayAlbedo, clamp(bayUv, 0.0, 1.0)).rgb;
          albedo = mix(albedo, bayAlb, wBay);
        #endif

        // Altitude-weighted 3-octave procedural micro-detail splatting (sharp below 35 km, 0 above 45 km)
        float microFade = 1.0 - smoothstep(32.0, 45.0, uAltitudeKm);
        float microDetail = 0.5;
        float microWave = 0.5;
        if (microFade > 0.004) {
          float cosLat = max(0.15, cos(radians(latDeg)));
          vec2 geoKm = vec2(lonDeg * 111.32 * cosLat, latDeg * 110.57);
          float nMacro = fbm3(geoKm * 0.14);
          float nFine = valueNoise2D(geoKm * 1.15 + vec2(3.7, -9.2));
          float nGrain = valueNoise2D(geoKm * 3.4 - vec2(17.1, 4.8));
          microDetail = nMacro * 0.58 + nFine * 0.27 + nGrain * 0.15;
          microWave = valueNoise2D(geoKm * 0.85 + vec2(uTime * 0.04, -uTime * 0.025));

          float landMask = 1.0 - oceanMask;
          // Foliage / ridge tonal break-up on land so low-altitude Luzon never looks like blurry texels
          vec3 lushShift = mix(vec3(0.84, 0.86, 0.78), vec3(1.16, 1.14, 1.02), microDetail);
          float ridgeMod = (nFine - 0.5) * 0.18 + (nGrain - 0.5) * 0.10;
          vec3 landDetailed = albedo * lushShift * (1.0 + ridgeMod);
          // Subtle coastal shoal & sea-state modulation on water
          float waterMod = (microDetail - 0.5) * 0.09 + (microWave - 0.5) * 0.06;
          vec3 waterDetailed = albedo * (1.0 + waterMod);

          albedo = mix(albedo, mix(landDetailed, waterDetailed, oceanMask), microFade);
          // Add subtle micro slope perturbation on land
          tangentNormal.x += (nFine - nMacro) * 0.22 * landMask * microFade;
          tangentNormal.y += (nGrain - nFine) * 0.22 * landMask * microFade;
        }

        // Orthonormalize vertex-computed world tangent basis against interpolated sphere normal
        vec3 Ngeo = normalize(vWorldNormal);
        vec3 T = normalize(vWorldTangent - Ngeo * dot(Ngeo, vWorldTangent));
        vec3 B = normalize(cross(Ngeo, T));
        if (dot(B, vWorldBitangent) < 0.0) {
          B = -B;
        }

        vec3 N = normalize(
          T * (tangentNormal.x * normalStrength) +
          B * (tangentNormal.y * normalStrength) +
          Ngeo * max(0.25, tangentNormal.z)
        );

        vec3 L = normalize(uSunDir);
        vec3 toCam = cameraPosition - vWorldPos;
        float distKm = length(toCam);
        vec3 V = toCam / max(distKm, 1e-4);
        vec3 rayDir = -V;
        vec3 H = normalize(L + V);

        // Daylight lighting with smooth terminator wrap & subtle twilight amber edge
        float geoNdotL = dot(Ngeo, L);
        float dayFactor = smoothstep(-0.14, 0.14, geoNdotL);
        float terrainNdotL = max(dot(N, L), 0.0);
        float geoWrap = max(geoNdotL, 0.0);

        // Blend mountain normal shading subtly so lowlands stay bright & natural while ridges pop
        float diffuseTerm = mix(geoWrap, terrainNdotL, 0.72) * dayFactor;
        float tw = (geoNdotL + 0.02) / 0.14;
        float twilightBand = exp(-(tw * tw));

        // Physically balanced solar irradiance + cool atmospheric sky fill + soft earthshine
        vec3 sunColor = vec3(1.0, 0.985, 0.955) * 2.15;
        vec3 twilightTint = vec3(1.0, 0.54, 0.28) * 0.18 * twilightBand;
        vec3 skyFill = vec3(0.32, 0.48, 0.72) * (0.04 + 0.20 * smoothstep(-0.22, 0.35, geoNdotL));

        // Subtle atmospheric limb cooling over distant low-angle view rays
        float NdotV = clamp(dot(Ngeo, V), 0.0, 1.0);
        float grazing = pow(max(0.0, 1.0 - NdotV), 3.2);

        // Compute surface base color: keep land completely matte, give ocean calm physical reflection
        vec3 litColor = albedo * (sunColor * diffuseTerm + skyFill + twilightTint);

        // Subtle deep-ocean color richness on shaded side
        vec3 oceanTint = mix(vec3(0.015, 0.042, 0.095), albedo, 0.85);
        litColor = mix(litColor, oceanTint * (sunColor * diffuseTerm + skyFill + twilightTint), oceanMask * 0.22);

        // Ocean-only restrained Fresnel sheen + warm golden sun glint (zero land glare!)
        float fresnel = pow(max(0.0, 1.0 - clamp(dot(N, V), 0.0, 1.0)), 4.2);
        vec3 horizonReflectCol = vec3(0.22, 0.44, 0.72);
        float reflectAmt = fresnel * (0.14 + 0.08 * grazing) * oceanMask * smoothstep(-0.08, 0.20, geoNdotL);
        litColor = mix(litColor, horizonReflectCol * 0.95, reflectAmt);

        float NdotH = clamp(dot(mix(Ngeo, N, 0.45), H), 0.0, 1.0);
        float waveBreak = mix(0.82, 1.18, microWave);
        float sunSpecBroad = pow(max(NdotH, 1e-4), 32.0) * 0.12;
        float sunSpecTight = pow(max(NdotH, 1e-4), 180.0) * 0.34;
        float sunGlint = (sunSpecBroad + sunSpecTight) * waveBreak * oceanMask * dayFactor * smoothstep(0.02, 0.25, geoNdotL);
        litColor += vec3(1.0, 0.90, 0.72) * sunGlint;

        // Slight night-side silhouette floor so planet dark limb never looks broken
        litColor = max(litColor, albedo * vec3(0.008, 0.014, 0.028));

        // Sample physical transmittance toward sun slightly (gentle orbital attenuation near terminator)
        float rSurfaceKm = max(uPlanetRadiusKm + 0.05, length(vWorldPos - uPlanetCenterKm));
        vec3 sunTrans = sampleTransmittanceLut(uTransmittanceLut, rSurfaceKm, geoNdotL);
        float transWeight = smoothstep(0.25, -0.05, geoNdotL) * 0.45;
        litColor *= mix(vec3(1.0), clamp(sunTrans * 1.4, 0.25, 1.0), transWeight);

        // Apply physical aerial perspective using shared atmosphere LUT so Earth blends into horizon haze
        vec3 finalColor = applyAerialPerspective(
          litColor,
          rayDir,
          distKm,
          uAltitudeKm,
          L,
          uTransmittanceLut
        );

        gl_FragColor = vec4(finalColor, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}
