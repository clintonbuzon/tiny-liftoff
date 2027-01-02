import * as THREE from 'three';
import { ATMOSPHERE_GLSL_INCLUDE } from './atmosphere';

const OCEAN_RADIUS_M = 40_000;
const ANGULAR_SEGMENTS = 72;
const RADIAL_RINGS = 56;
const R_EARTH_CURVE_M = 6_371_000;
const TWO_PI = Math.PI * 2;

// 4 directional Gerstner swells matched identically between CPU float64 phase prep and GPU vertex shader
interface GerstnerWaveDef {
  dirX: number;
  dirZ: number;
  wavelength: number;
  amplitude: number;
  steepness: number;
  k: number;
  omega: number;
}

function makeWave(
  rawX: number,
  rawZ: number,
  wavelength: number,
  amplitude: number,
  steepness: number
): GerstnerWaveDef {
  const len = Math.hypot(rawX, rawZ);
  const k = TWO_PI / wavelength;
  const omega = Math.sqrt(9.81 * k);
  return {
    dirX: rawX / len,
    dirZ: rawZ / len,
    wavelength,
    amplitude,
    steepness,
    k,
    omega,
  };
}

const GERSTNER_WAVES: readonly [GerstnerWaveDef, GerstnerWaveDef, GerstnerWaveDef, GerstnerWaveDef] = [
  makeWave(0.86, 0.51, 58.0, 0.28, 0.22),
  makeWave(-0.42, 0.91, 31.0, 0.16, 0.18),
  makeWave(0.35, -0.94, 15.5, 0.085, 0.14),
  makeWave(-0.88, -0.47, 8.4, 0.045, 0.12),
];

function wrapMod(value: number, period: number): number {
  return ((value % period) + period) % period;
}

/**
 * Builds a lean polar radial disc (72 angular x 56 cubic-spaced radial rings = 7,920 tris)
 * with dense vertices near 0-1.5 km around the peninsula and splashdown zone, stretching
 * smoothly to the 40 km curved horizon. FrontSide faces +Y.
 */
function buildPolarOceanGeometry(): THREE.BufferGeometry {
  const cols = ANGULAR_SEGMENTS + 1;
  const rows = RADIAL_RINGS;
  const vertexCount = cols * rows;

  const positions = new Float32Array(vertexCount * 3);
  const uvs = new Float32Array(vertexCount * 2);
  const indices: number[] = [];

  for (let ir = 0; ir < rows; ir++) {
    const t = ir / (rows - 1);
    const r = OCEAN_RADIUS_M * t * t * t;
    const dropY = -(r * r) / (2.0 * R_EARTH_CURVE_M);

    for (let ia = 0; ia < cols; ia++) {
      const aFrac = ia / ANGULAR_SEGMENTS;
      const theta = aFrac * TWO_PI;
      const x = Math.cos(theta) * r;
      const z = Math.sin(theta) * r;

      const idx = ir * cols + ia;
      positions[idx * 3] = x;
      positions[idx * 3 + 1] = dropY;
      positions[idx * 3 + 2] = z;

      uvs[idx * 2] = aFrac;
      uvs[idx * 2 + 1] = t;
    }
  }

  for (let ir = 0; ir < rows - 1; ir++) {
    for (let ia = 0; ia < ANGULAR_SEGMENTS; ia++) {
      const a = ir * cols + ia;
      const b = (ir + 1) * cols + ia;
      const c = (ir + 1) * cols + (ia + 1);
      const d = ir * cols + (ia + 1);
      // Right-handed CCW winding facing +Y
      indices.push(a, d, c);
      indices.push(a, c, b);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeBoundingSphere();
  if (geo.boundingSphere) {
    geo.boundingSphere.radius += 250;
  }
  return geo;
}

/**
 * Coastal Gerstner/Fresnel ocean mesh for Pass 2 (1:1 meter local space).
 * Features 4 directional Gerstner swells, 3-octave distance-attenuated procedural normals,
 * Beer-Lambert coastal turquoise shoals, animated peninsula surf foam, Schlick Fresnel sky
 * reflection, restrained golden-hour GGX sun glint, and unified aerial perspective blending
 * seamlessly into the 40 km horizon and Pass 1 Earth ocean.
 */
export class CoastalOcean {
  public readonly mesh: THREE.Mesh;

  private readonly geometry: THREE.BufferGeometry;
  private readonly material: THREE.ShaderMaterial;

  constructor(sunDir: THREE.Vector3, transmittanceTexture: THREE.DataTexture) {
    this.geometry = buildPolarOceanGeometry();

    this.material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: true,
      side: THREE.FrontSide,
      polygonOffset: true,
      polygonOffsetFactor: 2,
      polygonOffsetUnits: 2,
      fog: false,
      uniforms: {
        uTransmittanceLut: { value: transmittanceTexture },
        uSunDir: { value: sunDir.clone().normalize() },
        uTime: { value: 0.0 },
        uAltitudeMeters: { value: 0.0 },
        uDownrangeMeters: { value: 0.0 },
        uFadeAlpha: { value: 1.0 },
        uPeninsulaMask: { value: 1.0 },
        uWavePhases: { value: new THREE.Vector4() },
        uNormalScroll: { value: new THREE.Vector2() },
        uDeepColor: { value: new THREE.Color(0x0a2844) },
        uCoastalColor: { value: new THREE.Color(0x135068) },
        uShoalColor: { value: new THREE.Color(0x1f7b84) },
      },
      vertexShader: /* glsl */ `
        precision highp float;

        uniform float uAltitudeMeters;
        uniform float uDownrangeMeters;
        uniform float uPeninsulaMask;
        uniform vec4 uWavePhases;

        varying vec3 vWorldPos;
        varying vec2 vLocalXZ;
        varying vec3 vWaveNormal;
        varying float vCrest;
        varying float vRadialDist;

        vec3 evalGerstnerWave(
          vec2 posXZ,
          vec2 dir,
          float wavelength,
          float amp,
          float steepness,
          float phase,
          float scale,
          inout vec3 dPdx,
          inout vec3 dPdz,
          inout float crestAccum
        ) {
          float k = 6.28318530718 / wavelength;
          float a = amp * scale;
          // Calm horizontal displacement bounded well below cusp folding
          float h = a * (1.2 + steepness * 1.4);
          float f = k * dot(dir, posXZ) + phase;
          float sinF = sin(f);
          float cosF = cos(f);

          float khSin = k * h * sinF;
          float kaCos = k * a * cosF;

          dPdx.x += -dir.x * dir.x * khSin;
          dPdx.y += dir.x * kaCos;
          dPdx.z += -dir.x * dir.y * khSin;

          dPdz.x += -dir.x * dir.y * khSin;
          dPdz.y += dir.y * kaCos;
          dPdz.z += -dir.y * dir.y * khSin;

          crestAccum += max(0.0, sinF) * scale * (amp / 0.28);

          return vec3(
            dir.x * h * cosF,
            a * sinF,
            dir.y * h * cosF
          );
        }

        void main() {
          vec3 p = position;
          vec2 localXZ = p.xz;
          float radialDist = length(localXZ);

          // Attenuate Gerstner swells cleanly to 0 above 1200 m so high-altitude ocean never shimmers
          float altAtten = 1.0 - smoothstep(150.0, 1200.0, uAltitudeMeters);
          float distAtten = 1.0 - smoothstep(750.0, 5200.0, radialDist);

          // Softly dampen waves directly beneath the launchpad concrete/beach core
          float penAtten = 1.0;
          if (uPeninsulaMask > 0.001) {
            vec2 dPen = vec2(localXZ.x + uDownrangeMeters - 6.0, localXZ.y + 4.0);
            float rPen = length(dPen);
            penAtten = mix(1.0, smoothstep(82.0, 128.0, rPen), uPeninsulaMask);
          }

          float waveScale = altAtten * distAtten * penAtten;

          vec3 dPdx = vec3(1.0, 0.0, 0.0);
          vec3 dPdz = vec3(0.0, 0.0, 1.0);
          vec3 disp = vec3(0.0);
          float crest = 0.0;

          if (waveScale > 0.001) {
            disp += evalGerstnerWave(localXZ, normalize(vec2(0.86, 0.51)), 58.0, 0.28, 0.22, uWavePhases.x, waveScale, dPdx, dPdz, crest);
            disp += evalGerstnerWave(localXZ, normalize(vec2(-0.42, 0.91)), 31.0, 0.16, 0.18, uWavePhases.y, waveScale, dPdx, dPdz, crest);
            disp += evalGerstnerWave(localXZ, normalize(vec2(0.35, -0.94)), 15.5, 0.085, 0.14, uWavePhases.z, waveScale, dPdx, dPdz, crest);
            disp += evalGerstnerWave(localXZ, normalize(vec2(-0.88, -0.47)), 8.4, 0.045, 0.12, uWavePhases.w, waveScale, dPdx, dPdz, crest);
          }

          vec3 displaced = p + disp;
          vec4 worldPos = modelMatrix * vec4(displaced, 1.0);

          vWorldPos = worldPos.xyz;
          vLocalXZ = localXZ;
          vWaveNormal = normalize(cross(dPdz, dPdx));
          vCrest = crest;
          vRadialDist = radialDist;

          gl_Position = projectionMatrix * viewMatrix * worldPos;
        }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;

        uniform sampler2D uTransmittanceLut;
        uniform vec3 uSunDir;
        uniform float uTime;
        uniform float uAltitudeMeters;
        uniform float uDownrangeMeters;
        uniform float uFadeAlpha;
        uniform float uPeninsulaMask;
        uniform vec2 uNormalScroll;
        uniform vec3 uDeepColor;
        uniform vec3 uCoastalColor;
        uniform vec3 uShoalColor;

        varying vec3 vWorldPos;
        varying vec2 vLocalXZ;
        varying vec3 vWaveNormal;
        varying float vCrest;
        varying float vRadialDist;

        ${ATMOSPHERE_GLSL_INCLUDE}

        float oceanHash21(vec2 p) {
          p = fract(p * vec2(123.34, 456.21));
          p += dot(p, p + 45.32);
          return fract(p.x * p.y);
        }

        float oceanNoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          float a = oceanHash21(i);
          float b = oceanHash21(i + vec2(1.0, 0.0));
          float c = oceanHash21(i + vec2(0.0, 1.0));
          float d = oceanHash21(i + vec2(1.0, 1.0));
          return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
        }

        // 3-octave animated wave height derivative for crisp, sparkle-free procedural detail normals
        vec2 oceanDetailSlope(vec2 worldXZ, float viewDist, float timeSec) {
          float lod1 = 1.0 - smoothstep(260.0, 3200.0, viewDist);
          float lod2 = 1.0 - smoothstep(140.0, 1400.0, viewDist);
          float lod3 = 1.0 - smoothstep(70.0, 620.0, viewDist);

          float altFade = 1.0 - smoothstep(600.0, 4200.0, uAltitudeMeters);
          lod1 *= altFade;
          lod2 *= altFade;
          lod3 *= altFade;

          vec2 slope = vec2(0.0);
          float eps = 0.25;

          if (lod1 > 0.005) {
            vec2 p1 = worldXZ * 0.055 + vec2(timeSec * 0.075, timeSec * 0.045);
            float h0 = oceanNoise(p1);
            float hx = oceanNoise(p1 + vec2(eps, 0.0));
            float hz = oceanNoise(p1 + vec2(0.0, eps));
            slope += vec2(hx - h0, hz - h0) * (0.14 * lod1 / eps);
          }
          if (lod2 > 0.005) {
            vec2 p2 = mat2(0.8, -0.6, 0.6, 0.8) * (worldXZ * 0.145) + vec2(-timeSec * 0.11, timeSec * 0.085);
            float h0 = oceanNoise(p2);
            float hx = oceanNoise(p2 + vec2(eps, 0.0));
            float hz = oceanNoise(p2 + vec2(0.0, eps));
            slope += mat2(0.8, 0.6, -0.6, 0.8) * vec2(hx - h0, hz - h0) * (0.105 * lod2 / eps);
          }
          if (lod3 > 0.005) {
            vec2 p3 = mat2(0.54, 0.84, -0.84, 0.54) * (worldXZ * 0.34) + vec2(timeSec * 0.16, -timeSec * 0.14);
            float h0 = oceanNoise(p3);
            float hx = oceanNoise(p3 + vec2(eps, 0.0));
            float hz = oceanNoise(p3 + vec2(0.0, eps));
            slope += mat2(0.54, -0.84, 0.84, 0.54) * vec2(hx - h0, hz - h0) * (0.065 * lod3 / eps);
          }

          return slope;
        }

        // Analytic coastal sky reflection matching AtmosphereSystem golden-hour palette
        vec3 sampleAnalyticSky(vec3 dir, vec3 sunDir) {
          float y = clamp(dir.y, 0.0, 1.0);
          float cosTheta = clamp(dot(dir, sunDir), 0.0, 1.0);

          vec3 zenith = vec3(0.086, 0.185, 0.405);
          vec3 mid = vec3(0.165, 0.305, 0.535);
          vec3 horizon = vec3(0.49, 0.60, 0.69);
          vec3 warmHorizon = vec3(0.68, 0.62, 0.52);

          vec3 sky = mix(horizon, mid, smoothstep(0.0, 0.28, y));
          sky = mix(sky, zenith, pow(max(y, 0.0001), 0.65));

          float sunGlow = pow(max(cosTheta, 0.0001), 6.0) * (1.0 - smoothstep(0.0, 0.55, y));
          sky = mix(sky, warmHorizon, sunGlow * 0.42);
          sky += vec3(0.95, 0.85, 0.68) * pow(max(cosTheta, 0.0001), 28.0) * 0.16;

          // Fade reflected daylight sky gracefully into orbital blue-black above stratosphere
          float spaceFade = smoothstep(14000.0, 42000.0, uAltitudeMeters);
          return mix(sky, vec3(0.015, 0.035, 0.085), spaceFade);
        }

        float distributionGGX(float NdotH, float alpha) {
          float a2 = alpha * alpha;
          float denom = NdotH * NdotH * (a2 - 1.0) + 1.0;
          return a2 / max(ATMO_PI * denom * denom, 0.0001);
        }

        float geometrySmithSchlick(float NdotV, float NdotL, float alpha) {
          float k = (alpha + 1.0);
          k = (k * k) * 0.125;
          float gv = NdotV / max(NdotV * (1.0 - k) + k, 0.0001);
          float gl = NdotL / max(NdotL * (1.0 - k) + k, 0.0001);
          return gv * gl;
        }

        void main() {
          vec3 toCam = cameraPosition - vWorldPos;
          float viewDist = length(toCam);
          vec3 V = toCam / max(viewDist, 0.0001);
          vec3 L = normalize(uSunDir);

          // Distance-wrapped wave XZ avoids float32 jitter even after thousands of km downrange
          vec2 waveXZ = vLocalXZ + uNormalScroll;
          vec2 detailSlope = oceanDetailSlope(waveXZ, viewDist, uTime);

          vec3 N = normalize(vWaveNormal + vec3(-detailSlope.x, 0.0, -detailSlope.y));
          // Ensure normal stays oriented above the horizon relative to the viewer
          if (N.y < 0.05) {
            N = normalize(vec3(N.x, 0.05, N.z));
          }

          float NdotV = max(dot(N, V), 0.001);
          float NdotL = max(dot(N, L), 0.0);

          // Broad Manila Bay coastal gradient -> deep Pacific water
          float bayGrad = 1.0 - smoothstep(1200.0, 9500.0, vRadialDist);
          vec3 waterBody = mix(uDeepColor, uCoastalColor, bayGrad * 0.65);

          float surfFoam = 0.0;

          // Beer-Lambert shallow turquoise shoals & crisp animated breaking surf around launch peninsula
          if (uPeninsulaMask > 0.001) {
            vec2 dPen = vec2(vLocalXZ.x + uDownrangeMeters - 6.0, vLocalXZ.y + 4.0);
            float rPen = length(dPen);

            if (rPen < 260.0) {
              float ang = rPen > 0.001 ? atan(dPen.y, dPen.x) : 0.0;
              // Organic irregular peninsula contour (~82-122 m shoreline, ~135 m outer surf zone)
              float penOutline = 100.0
                + 10.5 * sin(ang * 2.0 + 0.5)
                + 6.5 * cos(ang * 3.0 - 0.9)
                + 4.0 * sin(ang * 5.0 + 1.1);

              float distFromShore = rPen - penOutline;
              float depthM = max(0.0, distFromShore * 0.34);

              // Beer-Lambert absorption over sandy shallow shelf (red absorbs fastest -> turquoise)
              vec3 beerTrans = exp(-depthM * vec3(0.32, 0.095, 0.055));
              vec3 sandBed = vec3(0.24, 0.27, 0.22);
              vec3 shallowCol = mix(uShoalColor, sandBed * vec3(0.95, 1.05, 0.96), smoothstep(12.0, -4.0, distFromShore) * 0.42);
              vec3 beerWater = mix(waterBody, shallowCol, clamp(beerTrans.g * 0.92, 0.0, 1.0));
              waterBody = mix(waterBody, beerWater, uPeninsulaMask);

              // Crisp multi-frequency coastal surf foam hugging r ~ 82-128 m (never blurry blobs)
              float foamNoise1 = oceanNoise(dPen * 0.16 + vec2(uTime * 0.16, -uTime * 0.11));
              float foamNoise2 = oceanNoise(dPen * 0.52 - vec2(uTime * 0.26, uTime * 0.20));
              float foamFine = oceanNoise(dPen * 1.15 + vec2(-uTime * 0.18, uTime * 0.24));
              float surfBand = smoothstep(-4.0, 3.0, distFromShore) * (1.0 - smoothstep(8.0, 26.0, distFromShore));
              float waveRing = 0.5 + 0.5 * sin(distFromShore * 0.52 + uTime * 1.85 + foamNoise1 * 3.4);
              float innerLap = (1.0 - smoothstep(-1.5, 6.5, distFromShore)) * smoothstep(-8.0, -1.0, distFromShore);

              float lacyFoam = foamNoise2 * 0.55 + foamFine * 0.45;
              float foamShape = smoothstep(0.58, 0.88, waveRing * 0.56 + lacyFoam * 0.58);
              surfFoam = clamp((surfBand * foamShape * 0.72 + innerLap * smoothstep(0.35, 0.82, lacyFoam) * 0.65) * uPeninsulaMask, 0.0, 1.0);
            }
          }

          // Subtle daylight diffuse tinting of subsurface water body
          float sunLit = 0.32 + 0.68 * NdotL;
          waterBody *= sunLit;

          // Restrained Schlick Fresnel reflection of analytic sky zenith/horizon color
          float F0 = 0.02;
          float fresnel = min(0.84, F0 + (1.0 - F0) * pow(clamp(1.0 - NdotV, 0.0, 1.0), 5.0));
          vec3 reflDir = reflect(-V, N);
          vec3 skyRefl = sampleAnalyticSky(reflDir, L);
          vec3 waterCol = mix(waterBody, skyRefl, fresnel);

          // Keep open Pacific / Manila Bay water silky without grid-stippled whitecap artifacts;
          // preserve crisp breaking surf foam strictly along the launch peninsula shoreline.
          float foamTotal = clamp(surfFoam, 0.0, 1.0);
          vec3 foamLitColor = vec3(0.76, 0.82, 0.86) * (0.38 + 0.62 * sunLit);
          waterCol = mix(waterCol, foamLitColor, foamTotal);

          // Restrained golden-hour GGX sun glint (roughness grows with distance to eliminate sparkle aliasing)
          if (NdotL > 0.0) {
            vec3 H = normalize(V + L);
            float NdotH = max(dot(N, H), 0.0);
            float VdotH = max(dot(V, H), 0.0);
            float distRough = smoothstep(60.0, 3800.0, viewDist);
            float alpha = mix(0.11, 0.34, distRough);
            // Slightly roughen foam patches
            alpha = mix(alpha, 0.68, foamTotal);

            float D = distributionGGX(NdotH, alpha);
            float G = geometrySmithSchlick(NdotV, NdotL, alpha);
            float F = F0 + (1.0 - F0) * pow(clamp(1.0 - VdotH, 0.0, 1.0), 5.0);
            float spec = (D * G * F) / max(4.0 * NdotV * NdotL, 0.001);
            spec = min(spec, 1.65) * NdotL * (1.0 - foamTotal * 0.8);

            waterCol += vec3(1.0, 0.90, 0.74) * spec * 0.85;
          }

          // Unified aerial perspective melts the coastal ocean seamlessly into the sky horizon
          vec3 rayDir = -V;
          float distKm = viewDist * 0.001;
          float camAltKm = max(0.0, (cameraPosition.y - vWorldPos.y) * 0.001);
          waterCol = applyAerialPerspective(waterCol, rayDir, distKm, camAltKm, L, uTransmittanceLut);

          // Smooth radial feather well inside mainCamera.far (30 km) so Pass 2 ocean never hits the far clip plane
          float edgeFade = 1.0 - smoothstep(9000.0, 22000.0, vRadialDist);
          float alpha = clamp(edgeFade * uFadeAlpha, 0.0, 1.0);

          gl_FragColor = vec4(max(waterCol, vec3(0.0)), alpha);

          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    });

    this.mesh = new THREE.Mesh(this.geometry, this.material);
  }

  public update(
    timeSec: number,
    altitudeMeters: number,
    downrangeMeters: number,
    waterY: number,
    fadeAlpha: number,
    sunDir: THREE.Vector3
  ): void {
    const clampedAlpha = THREE.MathUtils.clamp(fadeAlpha, 0.0, 1.0);
    this.mesh.visible = clampedAlpha > 0.002;
    if (!this.mesh.visible) {
      return;
    }

    this.mesh.position.set(0, waterY - altitudeMeters, 0);
    // Keep depthWrite on near pad/splashdown and release it while fading out at high altitude
    this.material.depthWrite = clampedAlpha > 0.85;

    const u = this.material.uniforms;
    u.uTime.value = timeSec;
    u.uAltitudeMeters.value = Math.max(0.0, altitudeMeters);
    u.uDownrangeMeters.value = downrangeMeters;
    u.uFadeAlpha.value = clampedAlpha;
    u.uSunDir.value.copy(sunDir).normalize();

    // Smoothly hide launch-peninsula surf/shoals once far downrange (e.g. ocean splashdown)
    u.uPeninsulaMask.value = 1.0 - THREE.MathUtils.smoothstep(Math.abs(downrangeMeters), 18_000, 35_000);

    // Precompute Gerstner phases in JS float64 mod 2π to eliminate float32 jitter at large downrange
    const phases = u.uWavePhases.value as THREE.Vector4;
    phases.set(
      wrapMod(GERSTNER_WAVES[0].k * GERSTNER_WAVES[0].dirX * downrangeMeters - GERSTNER_WAVES[0].omega * timeSec, TWO_PI),
      wrapMod(GERSTNER_WAVES[1].k * GERSTNER_WAVES[1].dirX * downrangeMeters - GERSTNER_WAVES[1].omega * timeSec, TWO_PI),
      wrapMod(GERSTNER_WAVES[2].k * GERSTNER_WAVES[2].dirX * downrangeMeters - GERSTNER_WAVES[2].omega * timeSec, TWO_PI),
      wrapMod(GERSTNER_WAVES[3].k * GERSTNER_WAVES[3].dirX * downrangeMeters - GERSTNER_WAVES[3].omega * timeSec, TWO_PI)
    );

    const scroll = u.uNormalScroll.value as THREE.Vector2;
    scroll.set(wrapMod(downrangeMeters, 16384.0), 0.0);
  }

  public dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}
