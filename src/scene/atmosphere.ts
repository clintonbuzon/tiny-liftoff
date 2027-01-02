import * as THREE from 'three';

export const R_EARTH_TRUE_KM = 6371.0;
export const R_ATMO_TOP_KM = 6471.0;

const ATMO_HEIGHT_KM = R_ATMO_TOP_KM - R_EARTH_TRUE_KM;
const LUT_WIDTH = 256;
const LUT_HEIGHT = 64;
const LUT_MU_MIN = -0.25;
const LUT_MU_MAX = 1.0;
const LUT_MU_SPAN = LUT_MU_MAX - LUT_MU_MIN;

// Hillaire (2020) / Bruneton physical scattering & absorption coefficients (units: km^-1)
const SCALE_HEIGHT_RAYLEIGH_KM = 8.0;
const SCALE_HEIGHT_MIE_KM = 1.2;
const OZONE_CENTER_KM = 25.0;
const OZONE_HALF_WIDTH_KM = 15.0;

const BETA_RAYLEIGH: readonly [number, number, number] = [5.802e-3, 13.558e-3, 33.1e-3];
const BETA_MIE_EXTINCT = 4.436e-3;
const BETA_OZONE: readonly [number, number, number] = [0.65e-3, 1.881e-3, 0.085e-3];

/**
 * Shared GLSL ES 1.00 / 3.00 compatible atmosphere helpers.
 * Safe under WebGL2 `precision highp float` with zero NaN-prone operations.
 */
export const ATMOSPHERE_GLSL_INCLUDE = /* glsl */ `
#if __VERSION__ >= 300
  #define ATMO_TEX2D(s, uv) texture(s, uv)
#else
  #define ATMO_TEX2D(s, uv) texture2D(s, uv)
#endif

const float ATMO_PI = 3.14159265359;
const float ATMO_R_EARTH_KM = 6371.0;
const float ATMO_R_TOP_KM = 6471.0;
const float ATMO_HEIGHT_KM = 100.0;
const float ATMO_H_RAYLEIGH = 8.0;
const float ATMO_H_MIE = 1.2;
const float ATMO_OZONE_CENTER = 25.0;
const float ATMO_OZONE_HALF_W = 15.0;

const vec3 ATMO_BETA_R = vec3(0.005802, 0.013558, 0.033100);
const float ATMO_BETA_MS = 0.003996;
const float ATMO_BETA_ME = 0.004436;
const vec3 ATMO_BETA_O = vec3(0.000650, 0.001881, 0.000085);
const vec3 ATMO_SUN_RADIANCE = vec3(12.2, 11.4, 10.6);
const vec3 ATMO_MS_TINT = vec3(0.70, 0.83, 1.0);

vec2 atmoRaySphere(vec3 ro, vec3 rd, float radius) {
  float b = dot(ro, rd);
  vec3 closest = ro - rd * b;
  float dPerp = length(closest);
  // Difference-of-squares avoids catastrophic cancellation when altitude << radius
  float disc = (radius - dPerp) * (radius + dPerp);
  if (disc < 0.0) {
    return vec2(-1.0, -1.0);
  }
  float s = sqrt(max(disc, 0.0));
  return vec2(-b - s, -b + s);
}

float atmoDensityOzone(float altKm) {
  return max(0.0, 1.0 - abs(altKm - ATMO_OZONE_CENTER) / ATMO_OZONE_HALF_W);
}

float atmoPhaseRayleigh(float cosTheta) {
  return (3.0 / (16.0 * ATMO_PI)) * (1.0 + cosTheta * cosTheta);
}

float atmoPhaseMie(float cosTheta, float g) {
  float g2 = g * g;
  float denom = max(0.012, 1.0 + g2 - 2.0 * g * cosTheta);
  return (1.0 / (4.0 * ATMO_PI)) * (1.0 - g2) / (denom * sqrt(denom));
}

vec3 sampleTransmittanceLut(sampler2D tLut, float rKm, float mu) {
  float u = clamp((mu + 0.25) / 1.25, 0.0, 1.0);
  float v = clamp((rKm - ATMO_R_EARTH_KM) / ATMO_HEIGHT_KM, 0.0, 1.0);
  // Texel-center alignment matching the 256x64 CPU DataTexture
  vec2 uv = vec2((u * 255.0 + 0.5) / 256.0, (v * 63.0 + 0.5) / 64.0);
  return clamp(ATMO_TEX2D(tLut, uv).rgb, 0.0, 1.0);
}

vec3 applyAerialPerspective(
  vec3 surfaceColor,
  vec3 rayDir,
  float distKm,
  float camAltKm,
  vec3 sunDir,
  sampler2D tLut
) {
  float safeDist = max(distKm, 0.0);
  if (safeDist <= 0.0001) {
    return surfaceColor;
  }

  vec3 rd = normalize(rayDir);
  vec3 L = normalize(sunDir);
  float safeCamAlt = max(camAltKm, 0.0);
  vec3 ro = vec3(0.0, ATMO_R_EARTH_KM + safeCamAlt, 0.0);

  vec2 tAtmo = atmoRaySphere(ro, rd, ATMO_R_TOP_KM);
  if (tAtmo.y <= 0.0) {
    return surfaceColor;
  }

  float t0 = max(0.0, tAtmo.x);
  float t1 = min(safeDist, tAtmo.y);
  float segLen = t1 - t0;
  if (segLen <= 0.0001) {
    return surfaceColor;
  }

  float cosTheta = clamp(dot(rd, L), -1.0, 1.0);
  float pR = atmoPhaseRayleigh(cosTheta);
  float pM = atmoPhaseMie(cosTheta, 0.72);

  // Warm golden-hour coastal horizon hue shift near the sun azimuth
  float sunLowWarm = smoothstep(0.05, 0.92, cosTheta) * (1.0 - smoothstep(4.0, 32.0, safeCamAlt));
  vec3 sunTint = mix(vec3(1.0), vec3(1.08, 0.94, 0.78), sunLowWarm * 0.35);

  const int AP_STEPS = 6;
  vec3 throughput = vec3(1.0);
  vec3 inScatter = vec3(0.0);

  // Concentrate integration steps toward the lower, denser end of the segment
  // (near t0 when looking up/out from low altitude, near t1 when looking down from orbit).
  float prevT = t0;
  bool lookingDown = rd.y < 0.0;

  for (int i = 0; i < AP_STEPS; i++) {
    float u = float(i + 1) / float(AP_STEPS);
    float f = lookingDown ? (1.0 - (1.0 - u) * (1.0 - u)) : (u * u);
    // Blend 65% quadratic concentration with 35% linear spacing for smooth horizons
    float frac = mix(u, f, 0.65);
    float nextT = t0 + segLen * frac;
    float ds = max(nextT - prevT, 0.0001);
    float tMid = 0.5 * (prevT + nextT);
    prevT = nextT;

    vec3 p = ro + rd * tMid;
    float pLen = max(length(p), 1.0);
    float altKm = clamp(pLen - ATMO_R_EARTH_KM, 0.0, ATMO_HEIGHT_KM);

    float dR = exp(-altKm / ATMO_H_RAYLEIGH);
    float dM = exp(-altKm / ATMO_H_MIE);
    float dO = atmoDensityOzone(altKm);

    float muSun = dot(p, L) / pLen;
    vec3 tSun = sampleTransmittanceLut(tLut, ATMO_R_EARTH_KM + altKm, muSun);
    float msVis = smoothstep(-0.22, 0.28, muSun);

    vec3 sigmaS = ATMO_BETA_R * dR + vec3(ATMO_BETA_MS * dM);
    vec3 sigmaE = max(vec3(1e-6), ATMO_BETA_R * dR + vec3(ATMO_BETA_ME * dM) + ATMO_BETA_O * dO);
    vec3 stepT = exp(-sigmaE * ds);

    vec3 singleS = (ATMO_BETA_R * dR * pR + vec3(ATMO_BETA_MS * dM * pM)) * tSun * sunTint;
    vec3 multiS = sigmaS * (0.020 * msVis) * ATMO_MS_TINT;
    vec3 source = (singleS + multiS) * (ATMO_SUN_RADIANCE * 0.68);

    // Hillaire (2020) exact analytic segment integration
    inScatter += throughput * ((source - source * stepT) / sigmaE);
    throughput *= stepT;
  }

  // Keep nadir/mid-angle continental & Manila Bay contrast crisp while preserving full limb haze
  float nadirClarity = smoothstep(0.18, 0.72, abs(rd.y)) * smoothstep(3.0, 22.0, safeCamAlt);
  vec3 effThroughput = mix(throughput, max(throughput, vec3(0.76, 0.80, 0.84)), nadirClarity * 0.55);
  vec3 effInScatter = inScatter * mix(1.0, 0.52, nadirClarity);

  return max(vec3(0.0), surfaceColor * effThroughput + effInScatter);
}
`;

function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

function raySphereExitDistance(rKm: number, mu: number, radiusKm: number): number {
  const b = rKm * mu;
  const dPerpSq = Math.max(0.0, rKm * rKm * (1.0 - mu * mu));
  const dPerp = Math.sqrt(dPerpSq);
  const disc = (radiusKm - dPerp) * (radiusKm + dPerp);
  if (disc <= 0.0) return 0.0;
  return Math.max(0.0, -b + Math.sqrt(disc));
}

function buildTransmittanceLutTexture(): THREE.DataTexture {
  const data = new Uint8Array(LUT_WIDTH * LUT_HEIGHT * 4);
  const INTEGRATION_STEPS = 24;

  for (let y = 0; y < LUT_HEIGHT; y++) {
    const v = y / (LUT_HEIGHT - 1);
    const rKm = R_EARTH_TRUE_KM + v * ATMO_HEIGHT_KM;

    for (let x = 0; x < LUT_WIDTH; x++) {
      const u = x / (LUT_WIDTH - 1);
      const mu = LUT_MU_MIN + u * LUT_MU_SPAN;
      const sinTheta = Math.sqrt(Math.max(0.0, 1.0 - mu * mu));

      const pathLen = raySphereExitDistance(rKm, mu, R_ATMO_TOP_KM);
      const ds = pathLen / INTEGRATION_STEPS;

      let odR = 0.0;
      let odM = 0.0;
      let odO = 0.0;

      for (let i = 0; i < INTEGRATION_STEPS; i++) {
        const t = (i + 0.5) * ds;
        const px = sinTheta * t;
        const py = rKm + mu * t;
        const altKm = Math.max(0.0, Math.sqrt(px * px + py * py) - R_EARTH_TRUE_KM);

        odR += Math.exp(-altKm / SCALE_HEIGHT_RAYLEIGH_KM) * ds;
        odM += Math.exp(-altKm / SCALE_HEIGHT_MIE_KM) * ds;
        const ozone = Math.max(0.0, 1.0 - Math.abs(altKm - OZONE_CENTER_KM) / OZONE_HALF_WIDTH_KM);
        odO += ozone * ds;
      }

      const tr = Math.exp(-(BETA_RAYLEIGH[0] * odR + BETA_MIE_EXTINCT * odM + BETA_OZONE[0] * odO));
      const tg = Math.exp(-(BETA_RAYLEIGH[1] * odR + BETA_MIE_EXTINCT * odM + BETA_OZONE[1] * odO));
      const tb = Math.exp(-(BETA_RAYLEIGH[2] * odR + BETA_MIE_EXTINCT * odM + BETA_OZONE[2] * odO));

      const idx = (y * LUT_WIDTH + x) * 4;
      data[idx] = Math.round(clamp(tr, 0.0, 1.0) * 255.0);
      data[idx + 1] = Math.round(clamp(tg, 0.0, 1.0) * 255.0);
      data[idx + 2] = Math.round(clamp(tb, 0.0, 1.0) * 255.0);
      data[idx + 3] = 255;
    }
  }

  const texture = new THREE.DataTexture(
    data,
    LUT_WIDTH,
    LUT_HEIGHT,
    THREE.RGBAFormat,
    THREE.UnsignedByteType
  );
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.generateMipmaps = false;
  texture.colorSpace = THREE.NoColorSpace;
  texture.needsUpdate = true;
  return texture;
}

/**
 * Unified Hillaire (2020) physical Rayleigh + Mie + Ozone atmosphere system.
 * Drives the sky dome from golden-hour coastal ground (0 m), deep-cobalt stratosphere (20-55 km),
 * and gossamer blue orbital limb around the curved Earth (220 km) using a single transmittance LUT.
 */
export class AtmosphereSystem {
  public readonly skyMesh: THREE.Mesh;
  public readonly transmittanceTexture: THREE.DataTexture;

  private readonly material: THREE.ShaderMaterial;
  private readonly geometry: THREE.SphereGeometry;

  constructor() {
    this.transmittanceTexture = buildTransmittanceLutTexture();

    this.geometry = new THREE.SphereGeometry(14_000, 48, 32);
    this.material = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      depthTest: true,
      fog: false,
      uniforms: {
        uTransmittanceLut: { value: this.transmittanceTexture },
        uSunDir: { value: new THREE.Vector3(70, 145, 50).normalize() },
        uAltitudeKm: { value: 0.0 },
        uEarthCenterYKm: { value: -R_EARTH_TRUE_KM - 0.003 },
        uPlanetRadiusKm: { value: R_EARTH_TRUE_KM },
      },
      vertexShader: /* glsl */ `
        varying vec3 vWorldPos;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;

        uniform sampler2D uTransmittanceLut;
        uniform vec3 uSunDir;
        uniform float uAltitudeKm;
        uniform float uEarthCenterYKm;
        uniform float uPlanetRadiusKm;

        varying vec3 vWorldPos;

        ${ATMOSPHERE_GLSL_INCLUDE}

        void main() {
          vec3 rd = normalize(vWorldPos - cameraPosition);
          vec3 L = normalize(uSunDir);

          float safePlanetR = max(100.0, uPlanetRadiusKm);
          float trueScaleT = smoothstep(1500.0, 6000.0, safePlanetR);

          // At true Earth scale (6371 km) keep exact 100 km shell.
          // At visual planetary scale (e.g. 1150 km) smoothly taper from rich 78 km sky dome
          // at ground/stratosphere to a crisp ~28 km gossamer orbital limb in 220 km orbit.
          float scaledShellKm = mix(78.0, 28.0, smoothstep(18.0, 75.0, uAltitudeKm));
          float visualShellKm = mix(scaledShellKm, ATMO_HEIGHT_KM, trueScaleT);
          float visualTopR = safePlanetR + visualShellKm;
          float hScale = ATMO_HEIGHT_KM / max(visualShellKm, 1.0);

          vec3 earthCenter = vec3(0.0, uEarthCenterYKm, 0.0);
          vec3 ro = cameraPosition - earthCenter;
          float rCam = length(ro);
          if (rCam < safePlanetR + 0.001) {
            vec3 fallbackUp = rCam > 0.001 ? ro / rCam : vec3(0.0, 1.0, 0.0);
            ro = fallbackUp * (safePlanetR + 0.001);
            rCam = safePlanetR + 0.001;
          }

          vec3 camUp = ro / rCam;
          float muView = dot(camUp, rd);
          float cosTheta = clamp(dot(rd, L), -1.0, 1.0);

          // Exact horizon tangent mu for the curved planet sphere (zero dark seam at edge)
          float rRatio = clamp(safePlanetR / rCam, 0.0, 1.0);
          float muHoriz = -sqrt(max(0.0, 1.0 - rRatio * rRatio));

          // Low-altitude seamless horizon continuation so sub-horizon pixels behind fading
          // ocean edges match the sunlit horizon sky continuously without any dark band.
          float lowAltBlend = 1.0 - smoothstep(10.0, 50.0, uAltitudeKm);
          float belowHoriz = max(0.0, muHoriz - muView);
          float horizContinuity = lowAltBlend * (1.0 - smoothstep(0.0, 0.24, belowHoriz));

          vec3 rdRay = rd;
          if (horizContinuity > 0.001 && muView < muHoriz) {
            vec3 horizTangent = rd - camUp * muView;
            float tLen = length(horizTangent);
            vec3 horizDir = tLen > 1e-5 ? horizTangent / tLen : vec3(1.0, 0.0, 0.0);
            float sinHoriz = sqrt(max(0.0, 1.0 - muHoriz * muHoriz));
            vec3 exactHorizRay = normalize(horizDir * sinHoriz + camUp * (muHoriz + 0.0005));
            rdRay = normalize(mix(rd, exactHorizRay, horizContinuity));
          }

          vec2 tAtmo = atmoRaySphere(ro, rdRay, visualTopR);
          vec2 tPlanet = atmoRaySphere(ro, rdRay, safePlanetR);

          // Space background matching #02040a in linear space
          vec3 spaceBg = vec3(0.0006, 0.0012, 0.0030);
          vec3 lum = vec3(0.0);
          vec3 throughput = vec3(1.0);

          if (tAtmo.y > 0.0) {
            float t0 = max(0.0, tAtmo.x);
            float t1 = tAtmo.y;
            bool hitPlanet = tPlanet.x > 0.0;
            if (hitPlanet) {
              t1 = min(t1, tPlanet.x);
            }

            float segTotal = max(0.0, t1 - t0);
            if (segTotal > 0.0001) {
              float rayCosTheta = clamp(dot(rdRay, L), -1.0, 1.0);
              float pR = atmoPhaseRayleigh(rayCosTheta);
              float pM = atmoPhaseMie(rayCosTheta, 0.72);

              float warmFactor = smoothstep(0.10, 0.92, rayCosTheta)
                * (1.0 - smoothstep(0.08, 0.65, max(0.0, muView)))
                * (1.0 - smoothstep(6.0, 38.0, uAltitudeKm));
              vec3 sunTint = mix(vec3(1.0), vec3(1.08, 0.94, 0.78), warmFactor * 0.40);

              const int SKY_STEPS = 10;
              float prevT = t0;

              for (int i = 0; i < SKY_STEPS; i++) {
                float u = float(i + 1) / float(SKY_STEPS);
                // Slightly concentrate steps near the camera for smooth grazing horizons
                float f = hitPlanet ? u : (0.55 * u + 0.45 * u * u);
                float nextT = t0 + segTotal * f;
                float ds = nextT - prevT;
                float tMid = 0.5 * (prevT + nextT);
                prevT = nextT;

                float dsPhys = ds * hScale;
                vec3 p = ro + rdRay * tMid;
                float pLen = max(length(p), 1.0);
                float altKm = clamp((pLen - safePlanetR) * hScale, 0.0, ATMO_HEIGHT_KM);

                float dR = exp(-altKm / ATMO_H_RAYLEIGH);
                float dM = exp(-altKm / ATMO_H_MIE);
                float dO = atmoDensityOzone(altKm);

                float muSun = dot(p, L) / pLen;
                vec3 tSun = sampleTransmittanceLut(uTransmittanceLut, ATMO_R_EARTH_KM + altKm, muSun);
                float msVis = smoothstep(-0.22, 0.28, muSun);

                vec3 sigmaS = ATMO_BETA_R * dR + vec3(ATMO_BETA_MS * dM);
                vec3 sigmaE = max(vec3(1e-6), ATMO_BETA_R * dR + vec3(ATMO_BETA_ME * dM) + ATMO_BETA_O * dO);
                vec3 stepT = exp(-sigmaE * dsPhys);

                vec3 singleS = (ATMO_BETA_R * dR * pR + vec3(ATMO_BETA_MS * dM * pM)) * tSun * sunTint;
                vec3 multiS = sigmaS * (0.024 * msVis) * ATMO_MS_TINT;
                vec3 source = (singleS + multiS) * ATMO_SUN_RADIANCE;

                // Exact analytic segment integration
                lum += throughput * ((source - source * stepT) / sigmaE);
                throughput *= stepT;
              }

              // Soft marine albedo fallback strictly beneath steep sub-horizon rays at low altitude
              if (hitPlanet && lowAltBlend > 0.01) {
                float sunLit = smoothstep(-0.18, 0.35, dot(camUp, L));
                vec3 marineBounce = vec3(0.010, 0.036, 0.075) * (0.2 + 0.8 * sunLit);
                lum += throughput * marineBounce * (1.0 - horizContinuity);
              }
            }
          }

          // Subtle non-glaring solar disc + delicate aureole attenuated by atmospheric transmittance
          float sunDisc = smoothstep(0.99945, 0.99985, cosTheta);
          float sunHalo = pow(max(cosTheta, 0.0001), 42.0) * 0.06;
          vec3 camSunTrans = (rCam <= visualTopR)
            ? sampleTransmittanceLut(
                uTransmittanceLut,
                ATMO_R_EARTH_KM + clamp((rCam - safePlanetR) * hScale, 0.0, ATMO_HEIGHT_KM),
                dot(camUp, L)
              )
            : vec3(1.0);
          float notBlockedByPlanet = (tPlanet.x > 0.0 && muView < muHoriz) ? 0.0 : 1.0;
          vec3 sunEmission = (vec3(3.2, 3.0, 2.7) * sunDisc + vec3(1.0, 0.92, 0.78) * sunHalo)
            * camSunTrans
            * throughput
            * notBlockedByPlanet;

          vec3 color = spaceBg * throughput + lum + sunEmission;
          gl_FragColor = vec4(max(color, vec3(0.0)), 1.0);

          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    });

    this.skyMesh = new THREE.Mesh(this.geometry, this.material);
    this.skyMesh.renderOrder = -10;
    this.skyMesh.frustumCulled = false;
  }

  public update(
    altitudeKm: number,
    sunDir: THREE.Vector3,
    earthCenterYKm: number,
    planetRadiusKm = R_EARTH_TRUE_KM
  ): void {
    this.material.uniforms.uAltitudeKm.value = Math.max(0.0, altitudeKm);
    this.material.uniforms.uSunDir.value.copy(sunDir).normalize();
    this.material.uniforms.uEarthCenterYKm.value = earthCenterYKm;
    this.material.uniforms.uPlanetRadiusKm.value = Math.max(100.0, planetRadiusKm);
  }

  public dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
    this.transmittanceTexture.dispose();
  }
}
