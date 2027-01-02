import * as THREE from 'three';
import type { FlightPhase } from '../core/stateMachine';
import type { RocketSpec } from '../rockets/types';

interface PooledSmokeSprite {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  age: number;
  maxAge: number;
  startSize: number;
  endSize: number;
  peakOpacity: number;
  rotation: number;
  rotSpeed: number;
  gravity: number;
  floorY: number;
  color: THREE.Color;
}

interface PooledSpark {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  age: number;
  maxAge: number;
  startScale: number;
  endScale: number;
  gravity: number;
  floorY: number;
  color: THREE.Color;
}

function createWispySmokeTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  const puffs = [
    { x: 128, y: 128, r: 84, a: 0.4 },
    { x: 96, y: 112, r: 58, a: 0.3 },
    { x: 158, y: 118, r: 62, a: 0.28 },
    { x: 118, y: 156, r: 56, a: 0.27 },
    { x: 148, y: 152, r: 48, a: 0.24 },
    { x: 128, y: 92, r: 46, a: 0.24 },
  ];

  for (const p of puffs) {
    const grad = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r);
    grad.addColorStop(0, `rgba(255, 255, 255, ${p.a})`);
    grad.addColorStop(0.45, `rgba(246, 242, 236, ${p.a * 0.54})`);
    grad.addColorStop(1, 'rgba(235, 230, 224, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createEngineGlowSpriteTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  const grad = ctx.createRadialGradient(128, 128, 4, 128, 128, 124);
  grad.addColorStop(0, 'rgba(255, 252, 235, 1.0)');
  grad.addColorStop(0.22, 'rgba(255, 214, 130, 0.85)');
  grad.addColorStop(0.55, 'rgba(255, 124, 34, 0.38)');
  grad.addColorStop(1, 'rgba(255, 90, 10, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Generates a soft, radially blurred 3-lobe triple-canopy + central capsule shadow texture
 * that fades cleanly to zero alpha well before the plane edges.
 */
function createChuteShadowTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  const cx = size * 0.5;
  const cy = size * 0.5;

  // Soft wide ambient penumbra
  const penumbra = ctx.createRadialGradient(cx, cy, 8, cx, cy, 114);
  penumbra.addColorStop(0, 'rgba(8, 14, 24, 0.24)');
  penumbra.addColorStop(0.65, 'rgba(8, 14, 24, 0.12)');
  penumbra.addColorStop(1, 'rgba(8, 14, 24, 0.0)');
  ctx.fillStyle = penumbra;
  ctx.fillRect(0, 0, size, size);

  // 3 soft radial canopy lobes matching the triple parachute azimuths
  for (let i = 0; i < 3; i++) {
    const az = (i * Math.PI * 2) / 3 + Math.PI / 6;
    const lx = cx + Math.cos(az) * 36;
    const ly = cy + Math.sin(az) * 36;
    const lobe = ctx.createRadialGradient(lx, ly, 4, lx, ly, 62);
    lobe.addColorStop(0, 'rgba(6, 12, 22, 0.56)');
    lobe.addColorStop(0.5, 'rgba(6, 12, 22, 0.28)');
    lobe.addColorStop(1, 'rgba(6, 12, 22, 0.0)');
    ctx.fillStyle = lobe;
    ctx.beginPath();
    ctx.arc(lx, ly, 62, 0, Math.PI * 2);
    ctx.fill();
  }

  // Soft central capsule core shadow
  const cap = ctx.createRadialGradient(cx, cy, 2, cx, cy, 42);
  cap.addColorStop(0, 'rgba(5, 10, 18, 0.42)');
  cap.addColorStop(0.55, 'rgba(5, 10, 18, 0.18)');
  cap.addColorStop(1, 'rgba(5, 10, 18, 0.0)');
  ctx.fillStyle = cap;
  ctx.beginPath();
  ctx.arc(cx, cy, 42, 0, Math.PI * 2);
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Pooled GPU-friendly VFX system supporting tilted parabolic rocket trajectories:
 * - plumeGroup & reentryGroup can be mounted directly on activeRocketGroup so fire & plasma tilt seamlessly!
 * - Exhaust smoke & sparks stream out along the tilted rocket thrust axis (-Y rotated by rocketQuat).
 */
export class FlightEffects {
  public readonly root = new THREE.Group();

  // Mounted onto activeRocketGroup by main.ts so fire & re-entry plasma follow parabolic pitch!
  public readonly plumeGroup = new THREE.Group();
  public readonly reentryGroup = new THREE.Group();

  private plumeOuterMesh: THREE.Mesh;
  private plumeMidMesh: THREE.Mesh;
  private plumeCoreMesh: THREE.Mesh;
  private plumeOuterMat: THREE.ShaderMaterial;
  private plumeMidMat: THREE.ShaderMaterial;
  private plumeCoreMat: THREE.ShaderMaterial;
  private nozzleFlareSprite: THREE.Sprite;
  private nozzleFlareMat: THREE.SpriteMaterial;

  private reentryMat: THREE.ShaderMaterial;

  private splashRingGroup = new THREE.Group();
  private splashRings: Array<{ mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; phase: number }> = [];
  private splashBurstActive = false;
  private splashRingMode: 'none' | 'water' | 'land' = 'none';
  private landRingElapsed = 0;

  private readonly smokeCount = 380;
  private smokeParticles: PooledSmokeSprite[] = [];
  private smokePositions: Float32Array;
  private smokeSizes: Float32Array;
  private smokeOpacities: Float32Array;
  private smokeRotations: Float32Array;
  private smokeColors: Float32Array;
  private smokeGeometry: THREE.BufferGeometry;
  private smokePoints: THREE.Points;
  private smokeCursor = 0;

  private readonly sparkCount = 220;
  private sparkParticles: PooledSpark[] = [];
  private sparkInstanced: THREE.InstancedMesh;
  private sparkCursor = 0;

  // Dynamic 3D Trajectory Tracing Ribbon (ring-buffered, zero per-frame heap allocations)
  private readonly trailSegments = 96;
  private readonly trailSampleDt = 1 / 48; // ~2.0 s of trail history across 96 cross-sections
  private trailSpineX: Float32Array;
  private trailSpineY: Float32Array;
  private trailSpineZ: Float32Array;
  private trailSpineHeadW: Float32Array;
  private trailSpineTailW: Float32Array;
  private trailSpineAlpha: Float32Array;
  private trailHead = 0;
  private trailCount = 0;
  private trailSampleAccum = 0;
  private trailFade = 0;
  private trailPositions: Float32Array;
  private trailUvs: Float32Array;
  private trailAlphas: Float32Array;
  private trailGeometry: THREE.BufferGeometry;
  private trailMat: THREE.ShaderMaterial;
  private trailMesh: THREE.Mesh;
  private wasTrailEmitting = false;
  private readonly trailTargetColorHead = new THREE.Color(0xfff1d4);
  private readonly trailTargetColorTail = new THREE.Color(0xe8dfd2);

  // Soft final-approach parachute shadow disc & canopy apex-vent air-wisp anchors (zero per-frame alloc)
  private chuteShadowMat: THREE.MeshBasicMaterial;
  private chuteShadowMesh: THREE.Mesh;
  private readonly chuteApexOffsets: readonly THREE.Vector3[];
  private chuteApexIndex = 0;
  private emitAccumChuteWisp = 0;
  private landedShadowAge = 0;
  private readonly defaultSunDir = new THREE.Vector3(90, 95, 45).normalize();
  private readonly tmpSunDir = new THREE.Vector3();

  // Cached active rocket dimensions (from RocketSpec, never hardcoded)
  private stage1HalfHeight = 8.0;
  private stage1Radius = 1.65;
  private rcsToggleIndex = 0;

  private readonly dummy = new THREE.Object3D();
  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpVel = new THREE.Vector3();
  private readonly tmpColor = new THREE.Color();
  private readonly tmpAxis = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpTrailPos = new THREE.Vector3();
  private readonly tmpTrailDir = new THREE.Vector3();
  private readonly upVec = new THREE.Vector3(0, 1, 0);

  private readonly colorCryoGolden = new THREE.Color(0xf2e9dc);
  private readonly colorDelugeSteam = new THREE.Color(0xf2e8da);
  private readonly colorFlameHot = new THREE.Color(0xfff4cc);
  private readonly colorFlameMid = new THREE.Color(0xff7b24);
  private readonly colorVacPlume = new THREE.Color(0xc48ff2);
  private readonly colorHydroloxSpark = new THREE.Color(0xb8c8ff);
  private readonly colorHydroloxAmber = new THREE.Color(0xe6b47a);
  private readonly colorMethaloxSpark = new THREE.Color(0xa682ff);
  private readonly colorSolidSpark = new THREE.Color(0xffffff);
  private readonly colorPlasmaSpark = new THREE.Color(0xff9e3b);
  private readonly colorSplashMist = new THREE.Color(0xdce6ec);
  private readonly colorSplashWhite = new THREE.Color(0xf4f9fc);
  private readonly colorLandDustWarm = new THREE.Color(0xc9a87c);
  private readonly colorLandDustDark = new THREE.Color(0xa6845c);
  private readonly colorRetroDust = new THREE.Color(0xe8d4b2);
  private readonly colorColdGas = new THREE.Color(0xdcf2ff);
  private readonly colorColdGasBright = new THREE.Color(0xf2faff);
  private readonly colorPyroSpark = new THREE.Color(0xffe4a8);
  private readonly colorTeaTebGreen = new THREE.Color(0x7ef7a0);
  private readonly colorTeaTebGold = new THREE.Color(0xfff0a8);
  private readonly colorTeaTebSmoke = new THREE.Color(0xc4f7d4);
  private readonly colorAirWisp = new THREE.Color(0xeef5fb);

  private emitAccumSmoke = 0;
  private emitAccumSpark = 0;
  private emitAccumCryo = 0;

  constructor() {
    // =========================================================================
    // 1. MULTI-LAYER SUPERSONIC-TO-VACUUM ROCKET FIRE (follows tilted rocket!)
    // =========================================================================
    this.plumeOuterMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      fog: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: {
        uTime: { value: 0 },
        uIntensity: { value: 0 },
        uVacuum: { value: 0 },
        uOpacityScale: { value: 1.0 },
        uColorInner: { value: new THREE.Color(0xfff2c6) },
        uColorOuter: { value: new THREE.Color(0xff6b1a) },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        varying vec3 vNormal;
        varying vec3 vViewDir;
        uniform float uTime;
        uniform float uVacuum;
        void main() {
          vUv = uv;
          vec3 p = position;
          float distDown = clamp(-p.y, 0.0, 1.0);
          float expand = 1.0 + distDown * (0.42 + uVacuum * 2.1);
          float flicker = 1.0 + 0.045 * sin(uTime * 46.0 + distDown * 16.0);
          p.x *= expand * flicker;
          p.z *= expand * flicker;

          vec4 mvPos = modelViewMatrix * vec4(p, 1.0);
          vNormal = normalize(normalMatrix * normal);
          vViewDir = normalize(-mvPos.xyz);
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec2 vUv;
        varying vec3 vNormal;
        varying vec3 vViewDir;
        uniform float uTime;
        uniform float uIntensity;
        uniform float uVacuum;
        uniform float uOpacityScale;
        uniform vec3 uColorInner;
        uniform vec3 uColorOuter;
        void main() {
          float distDown = 1.0 - vUv.y;
          float viewFactor = mix(0.48, 1.0, pow(abs(dot(normalize(vNormal), normalize(vViewDir))), 0.65));
          float lengthFade = smoothstep(1.0, 0.06, distDown) * smoothstep(0.0, 0.03, distDown);
          float diamonds = 0.86 + 0.14 * sin(distDown * 26.0 - uTime * 36.0);
          vec3 col = mix(uColorInner, uColorOuter, smoothstep(0.04, 0.62, distDown));
          float alpha = clamp(viewFactor * lengthFade * diamonds * uIntensity * (0.94 - uVacuum * 0.16) * uOpacityScale, 0.0, 1.0);
          gl_FragColor = vec4(col * 1.55, alpha);
        }
      `,
    });

    const outerGeo = new THREE.CylinderGeometry(1.05, 1.5, 1.0, 22, 12, true);
    outerGeo.translate(0, -0.5, 0);
    this.plumeOuterMesh = new THREE.Mesh(outerGeo, this.plumeOuterMat);
    this.plumeGroup.add(this.plumeOuterMesh);

    this.plumeMidMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      fog: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: {
        uTime: { value: 0 },
        uIntensity: { value: 0 },
        uOpacityScale: { value: 1.0 },
        uColorCore: { value: new THREE.Color(1.0, 0.96, 0.82) },
        uColorMid: { value: new THREE.Color(0xff9d3b) },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        uniform float uTime;
        void main() {
          vUv = uv;
          vec3 p = position;
          float distDown = clamp(-p.y, 0.0, 1.0);
          float pulse = 1.0 + 0.04 * sin(uTime * 54.0 - distDown * 20.0);
          p.xz *= pulse;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec2 vUv;
        uniform float uTime;
        uniform float uIntensity;
        uniform float uOpacityScale;
        uniform vec3 uColorCore;
        uniform vec3 uColorMid;
        void main() {
          float distDown = 1.0 - vUv.y;
          float mach = 0.88 + 0.12 * sin(distDown * 32.0 - uTime * 48.0);
          float fade = smoothstep(1.0, 0.08, distDown);
          vec3 col = mix(uColorCore, uColorMid, smoothstep(0.08, 0.72, distDown));
          float alpha = clamp(fade * mach * uIntensity * 0.95 * uOpacityScale, 0.0, 1.0);
          gl_FragColor = vec4(col * 1.75, alpha);
        }
      `,
    });
    const midGeo = new THREE.ConeGeometry(0.82, 0.86, 20, 1, false);
    midGeo.rotateX(Math.PI);
    midGeo.translate(0, -0.43, 0);
    this.plumeMidMesh = new THREE.Mesh(midGeo, this.plumeMidMat);
    this.plumeGroup.add(this.plumeMidMesh);

    this.plumeCoreMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      fog: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: {
        uTime: { value: 0 },
        uIntensity: { value: 0 },
        uColor: { value: new THREE.Color(1.0, 0.98, 0.9) },
        uIntensityBoost: { value: 2.0 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec2 vUv;
        uniform float uTime;
        uniform float uIntensity;
        uniform vec3 uColor;
        uniform float uIntensityBoost;
        void main() {
          float distDown = 1.0 - vUv.y;
          float pulse = 0.9 + 0.1 * sin(distDown * 34.0 - uTime * 54.0);
          float alpha = smoothstep(1.0, 0.0, distDown) * uIntensity * pulse;
          gl_FragColor = vec4(uColor * uIntensityBoost, alpha);
        }
      `,
    });
    const coreGeo = new THREE.ConeGeometry(0.48, 0.56, 16, 1, false);
    coreGeo.rotateX(Math.PI);
    coreGeo.translate(0, -0.28, 0);
    this.plumeCoreMesh = new THREE.Mesh(coreGeo, this.plumeCoreMat);
    this.plumeGroup.add(this.plumeCoreMesh);

    this.nozzleFlareMat = new THREE.SpriteMaterial({
      map: createEngineGlowSpriteTexture(),
      color: 0xffd28a,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    });
    this.nozzleFlareSprite = new THREE.Sprite(this.nozzleFlareMat);
    this.nozzleFlareSprite.position.set(0, -0.08, 0);
    this.plumeGroup.add(this.nozzleFlareSprite);
    this.plumeGroup.visible = false;

    // =========================================================================
    // 2. INCANDESCENT RE-ENTRY PLASMA BOW-SHOCK SHELL (follows tilted capsule!)
    // =========================================================================
    this.reentryMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      fog: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: {
        uTime: { value: 0 },
        uHeat: { value: 0 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        varying vec3 vNormal;
        varying vec3 vViewDir;
        uniform float uTime;
        void main() {
          vUv = uv;
          vec3 p = position;
          float wave = 1.0 + 0.045 * sin(uTime * 28.0 + p.y * 6.0 + p.x * 4.0);
          p.xz *= wave;
          vec4 mvPos = modelViewMatrix * vec4(p, 1.0);
          vNormal = normalize(normalMatrix * normal);
          vViewDir = normalize(-mvPos.xyz);
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec2 vUv;
        varying vec3 vNormal;
        varying vec3 vViewDir;
        uniform float uTime;
        uniform float uHeat;
        void main() {
          float shieldHot = smoothstep(0.95, 0.08, vUv.y);
          float rim = pow(1.0 - abs(dot(normalize(vNormal), normalize(vViewDir))), 1.35);
          float shimmer = 0.8 + 0.2 * sin(vUv.x * 26.0 + uTime * 22.0) * cos(vUv.y * 14.0 - uTime * 18.0);
          vec3 hotCore = vec3(1.0, 0.92, 0.58);
          vec3 plasmaOrange = vec3(0.98, 0.36, 0.08);
          vec3 col = mix(plasmaOrange, hotCore, smoothstep(0.55, 0.0, vUv.y));
          float alpha = shieldHot * (0.4 + 0.7 * rim) * shimmer * uHeat;
          gl_FragColor = vec4(col * 1.6, alpha);
        }
      `,
    });

    const shockPts = [
      new THREE.Vector2(0.01, -0.35),
      new THREE.Vector2(0.95, -0.25),
      new THREE.Vector2(1.75, 0.25),
      new THREE.Vector2(2.05, 1.55),
      new THREE.Vector2(2.25, 3.6),
      new THREE.Vector2(2.45, 5.4),
    ];
    const shockMesh = new THREE.Mesh(new THREE.LatheGeometry(shockPts, 28), this.reentryMat);
    this.reentryGroup.add(shockMesh);
    this.reentryGroup.visible = false;

    // =========================================================================
    // 3. SPLASHDOWN WATER-SPRAY FOAM RINGS & LAND DUST SHOCKWAVE RINGS (4 staggered)
    // =========================================================================
    const ringGeo = new THREE.RingGeometry(0.82, 1.18, 64);
    ringGeo.rotateX(-Math.PI / 2);
    for (let i = 0; i < 4; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xe6f3fa,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(ringGeo, mat);
      mesh.position.y = 0;
      this.splashRingGroup.add(mesh);
      this.splashRings.push({ mesh, mat, phase: i / 4 });
    }
    this.splashRingGroup.position.y = -0.32;
    this.splashRingGroup.visible = false;
    this.root.add(this.splashRingGroup);

    // =========================================================================
    // 4. POOLED SOFT WISPY SMOKE / CRYO VAPOR / DELUGE STEAM SPRITES
    // =========================================================================
    const smokeTex = createWispySmokeTexture();
    this.smokePositions = new Float32Array(this.smokeCount * 3);
    this.smokeSizes = new Float32Array(this.smokeCount);
    this.smokeOpacities = new Float32Array(this.smokeCount);
    this.smokeRotations = new Float32Array(this.smokeCount);
    this.smokeColors = new Float32Array(this.smokeCount * 3);

    for (let i = 0; i < this.smokeCount; i++) {
      this.smokeParticles.push({
        active: false,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        age: 0,
        maxAge: 1,
        startSize: 2,
        endSize: 6,
        peakOpacity: 0.48,
        rotation: 0,
        rotSpeed: 0,
        gravity: 0,
        floorY: -1e9,
        color: new THREE.Color(0xffffff),
      });
      this.smokeOpacities[i] = 0;
      this.smokeSizes[i] = 0;
    }

    this.smokeGeometry = new THREE.BufferGeometry();
    this.smokeGeometry.setAttribute('position', new THREE.BufferAttribute(this.smokePositions, 3));
    this.smokeGeometry.setAttribute('aSize', new THREE.BufferAttribute(this.smokeSizes, 1));
    this.smokeGeometry.setAttribute('aOpacity', new THREE.BufferAttribute(this.smokeOpacities, 1));
    this.smokeGeometry.setAttribute('aRotation', new THREE.BufferAttribute(this.smokeRotations, 1));
    this.smokeGeometry.setAttribute('aColor', new THREE.BufferAttribute(this.smokeColors, 3));

    const smokeShaderMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        uMap: { value: smokeTex },
        uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
      },
      vertexShader: /* glsl */ `
        attribute float aSize;
        attribute float aOpacity;
        attribute float aRotation;
        attribute vec3 aColor;
        varying float vOpacity;
        varying float vRotation;
        varying vec3 vColor;
        uniform float uPixelRatio;

        void main() {
          vOpacity = aOpacity;
          vRotation = aRotation;
          vColor = aColor;
          vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
          float dist = max(1.0, -mvPosition.z);
          gl_PointSize = clamp((aSize * 540.0 * uPixelRatio) / dist, 0.0, 320.0);
          gl_Position = projectionMatrix * mvPosition;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D uMap;
        varying float vOpacity;
        varying float vRotation;
        varying vec3 vColor;

        void main() {
          if (vOpacity <= 0.002) discard;
          vec2 centered = gl_PointCoord - vec2(0.5);
          float c = cos(vRotation);
          float s = sin(vRotation);
          vec2 rotated = vec2(c * centered.x - s * centered.y, s * centered.x + c * centered.y) + vec2(0.5);
          vec4 tex = texture2D(uMap, rotated);
          float alpha = tex.a * vOpacity;
          if (alpha <= 0.004) discard;
          gl_FragColor = vec4(tex.rgb * vColor, alpha);
        }
      `,
    });

    this.smokePoints = new THREE.Points(this.smokeGeometry, smokeShaderMat);
    this.smokePoints.frustumCulled = false;
    this.root.add(this.smokePoints);

    // =========================================================================
    // 5. POOLED INSTANCED GLOWING EXHAUST / RE-ENTRY SPARKS
    // =========================================================================
    const sparkGeo = new THREE.OctahedronGeometry(0.45, 0);
    const sparkMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    });
    this.sparkInstanced = new THREE.InstancedMesh(sparkGeo, sparkMat, this.sparkCount);
    this.sparkInstanced.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.sparkInstanced.frustumCulled = false;

    for (let i = 0; i < this.sparkCount; i++) {
      this.sparkParticles.push({
        active: false,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        age: 0,
        maxAge: 0.5,
        startScale: 0.5,
        endScale: 0.05,
        gravity: 0,
        floorY: -1e9,
        color: new THREE.Color(0xffaa33),
      });
      this.dummy.scale.setScalar(0);
      this.dummy.updateMatrix();
      this.sparkInstanced.setMatrixAt(i, this.dummy.matrix);
      this.sparkInstanced.setColorAt(i, this.colorFlameMid);
    }
    this.root.add(this.sparkInstanced);

    // =========================================================================
    // 6. DYNAMIC 3D TRAJECTORY TRACING RIBBON (ring-buffered, zero per-frame alloc)
    // =========================================================================
    const segs = this.trailSegments;
    this.trailSpineX = new Float32Array(segs);
    this.trailSpineY = new Float32Array(segs);
    this.trailSpineZ = new Float32Array(segs);
    this.trailSpineHeadW = new Float32Array(segs);
    this.trailSpineTailW = new Float32Array(segs);
    this.trailSpineAlpha = new Float32Array(segs);

    // Two orthogonal crossed strips (4 vertices per cross-section) for clean 360° orbit visibility
    const totalTrailVerts = segs * 4;
    this.trailPositions = new Float32Array(totalTrailVerts * 3);
    this.trailUvs = new Float32Array(totalTrailVerts * 2);
    this.trailAlphas = new Float32Array(totalTrailVerts);

    for (let i = 0; i < segs; i++) {
      const u = i / (segs - 1);
      // Strip A (in-plane normal)
      const a0 = i * 2;
      this.trailUvs[a0 * 2] = u;
      this.trailUvs[a0 * 2 + 1] = 0;
      this.trailUvs[(a0 + 1) * 2] = u;
      this.trailUvs[(a0 + 1) * 2 + 1] = 1;
      // Strip B (orthogonal Z-normal)
      const b0 = (segs + i) * 2;
      this.trailUvs[b0 * 2] = u;
      this.trailUvs[b0 * 2 + 1] = 0;
      this.trailUvs[(b0 + 1) * 2] = u;
      this.trailUvs[(b0 + 1) * 2 + 1] = 1;
    }

    const trailIndices = new Uint16Array((segs - 1) * 12);
    let idxPtr = 0;
    for (let i = 0; i < segs - 1; i++) {
      const a = i * 2;
      trailIndices[idxPtr++] = a;
      trailIndices[idxPtr++] = a + 1;
      trailIndices[idxPtr++] = a + 2;
      trailIndices[idxPtr++] = a + 1;
      trailIndices[idxPtr++] = a + 3;
      trailIndices[idxPtr++] = a + 2;

      const b = (segs + i) * 2;
      trailIndices[idxPtr++] = b;
      trailIndices[idxPtr++] = b + 1;
      trailIndices[idxPtr++] = b + 2;
      trailIndices[idxPtr++] = b + 1;
      trailIndices[idxPtr++] = b + 3;
      trailIndices[idxPtr++] = b + 2;
    }

    this.trailGeometry = new THREE.BufferGeometry();
    const trailPosAttr = new THREE.BufferAttribute(this.trailPositions, 3);
    trailPosAttr.setUsage(THREE.DynamicDrawUsage);
    const trailAlphaAttr = new THREE.BufferAttribute(this.trailAlphas, 1);
    trailAlphaAttr.setUsage(THREE.DynamicDrawUsage);
    this.trailGeometry.setAttribute('position', trailPosAttr);
    this.trailGeometry.setAttribute('uv', new THREE.BufferAttribute(this.trailUvs, 2));
    this.trailGeometry.setAttribute('aAlpha', trailAlphaAttr);
    this.trailGeometry.setIndex(new THREE.BufferAttribute(trailIndices, 1));

    this.trailMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      fog: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: {
        uTime: { value: 0 },
        uColorHead: { value: new THREE.Color(0xfff1d4) },
        uColorTail: { value: new THREE.Color(0xe8dfd2) },
        uOpacity: { value: 0.48 },
        uPulseStrength: { value: 0.1 },
        uPulseFreq: { value: 18.0 },
        uPulseSpeed: { value: 6.5 },
        uDashMode: { value: 0.0 },
        uAdditiveBoost: { value: 1.1 },
      },
      vertexShader: /* glsl */ `
        attribute float aAlpha;
        varying vec2 vUv;
        varying float vAlpha;

        void main() {
          vUv = uv;
          vAlpha = aAlpha;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec2 vUv;
        varying float vAlpha;
        uniform float uTime;
        uniform vec3 uColorHead;
        uniform vec3 uColorTail;
        uniform float uOpacity;
        uniform float uPulseStrength;
        uniform float uPulseFreq;
        uniform float uPulseSpeed;
        uniform float uDashMode;
        uniform float uAdditiveBoost;

        void main() {
          if (vAlpha <= 0.002) discard;
          // Soft feathered edge across ribbon width
          float distFromCenter = abs(vUv.y - 0.5) * 2.0;
          float edgeFeather = pow(max(0.0, 1.0 - distFromCenter), mix(2.35, 2.5, uDashMode));

          // Smooth head taper & long graceful tail fade
          float headFade = smoothstep(0.0, 0.08, vUv.x);
          float tailFade = pow(max(0.0, 1.0 - vUv.x), mix(1.85, 1.6, uDashMode));

          // Animated flow wave / orbital moving light dashes (flowing backward as uv.x increases)
          float wave = sin(vUv.x * uPulseFreq - uTime * uPulseSpeed);
          float softPulse = 1.0 + wave * uPulseStrength;
          float orbitDash = 0.48 + 0.52 * smoothstep(0.18, 0.92, wave);
          float motionMod = mix(softPulse, mix(1.0, orbitDash, uPulseStrength), uDashMode);

          // Subtle centerline glint for contrail, crisp core for orbital dashed trace
          float coreLine = pow(max(0.0, 1.0 - distFromCenter), 4.6) * mix(0.08, 0.56, uDashMode);

          vec3 col = mix(uColorHead, uColorTail, smoothstep(0.0, 0.74, vUv.x));
          col += vec3(0.22, 0.25, 0.3) * coreLine;

          float alpha = edgeFeather * headFade * tailFade * vAlpha * uOpacity * motionMod;
          if (alpha <= 0.002) discard;
          gl_FragColor = vec4(col * uAdditiveBoost, alpha);
        }
      `,
    });

    this.trailMesh = new THREE.Mesh(this.trailGeometry, this.trailMat);
    this.trailMesh.frustumCulled = false;
    this.trailMesh.visible = false;
    this.root.add(this.trailMesh);

    // =========================================================================
    // 7. SOFT FINAL-APPROACH PARACHUTE SHADOW & CANOPY APEX-VENT ANCHORS
    // =========================================================================
    const shadowGeo = new THREE.PlaneGeometry(24, 24);
    shadowGeo.rotateX(-Math.PI / 2);
    this.chuteShadowMat = new THREE.MeshBasicMaterial({
      map: createChuteShadowTexture(),
      transparent: true,
      opacity: 0,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    this.chuteShadowMesh = new THREE.Mesh(shadowGeo, this.chuteShadowMat);
    this.chuteShadowMesh.renderOrder = 5;
    this.chuteShadowMesh.visible = false;
    this.root.add(this.chuteShadowMesh);

    // Canopy apex-vent offsets relative to chuteMountY (aurora3 defaults to chuteMountY=4.35, lineLength=9.5, radius=3.15*0.82, spread~0.35)
    const apexDist = 9.5 + 3.15 * 0.82 * Math.cos(0.08);
    const spreadAngle = 0.35;
    const apexRadial = apexDist * Math.sin(spreadAngle);
    const apexRelY = apexDist * Math.cos(spreadAngle);
    this.chuteApexOffsets = [0, 1, 2].map((i) => {
      const az = (i * Math.PI * 2) / 3 + Math.PI / 6;
      return new THREE.Vector3(Math.cos(az) * apexRadial, apexRelY, -Math.sin(az) * apexRadial);
    });
  }

  private spawnSmoke(
    pos: THREE.Vector3,
    vel: THREE.Vector3,
    maxAge: number,
    startSize: number,
    endSize: number,
    peakOpacity: number,
    color: THREE.Color,
    gravity = 0,
    floorY = -1e9
  ): void {
    const p = this.smokeParticles[this.smokeCursor];
    this.smokeCursor = (this.smokeCursor + 1) % this.smokeCount;
    p.active = true;
    p.pos.copy(pos);
    p.vel.copy(vel);
    p.age = 0;
    p.maxAge = maxAge;
    p.startSize = startSize;
    p.endSize = endSize;
    p.peakOpacity = peakOpacity;
    p.rotation = Math.random() * Math.PI * 2;
    p.rotSpeed = (Math.random() - 0.5) * 0.7;
    p.gravity = gravity;
    p.floorY = floorY;
    p.color.copy(color);
  }

  private spawnSpark(
    pos: THREE.Vector3,
    vel: THREE.Vector3,
    maxAge: number,
    startScale: number,
    endScale: number,
    color: THREE.Color,
    gravity = 0,
    floorY = -1e9
  ): void {
    const p = this.sparkParticles[this.sparkCursor];
    this.sparkCursor = (this.sparkCursor + 1) % this.sparkCount;
    p.active = true;
    p.pos.copy(pos);
    p.vel.copy(vel);
    p.age = 0;
    p.maxAge = maxAge;
    p.startScale = startScale;
    p.endScale = endScale;
    p.gravity = gravity;
    p.floorY = floorY;
    p.color.copy(color);
  }

  public triggerStageSepFlash(rocketWorldPos: THREE.Vector3, rocketQuat?: THREE.Quaternion): void {
    for (let i = 0; i < 22; i++) {
      const a = (i / 22) * Math.PI * 2;
      const spd = 4 + Math.random() * 5;
      this.tmpPos.set(Math.cos(a) * 1.5, 0.2, Math.sin(a) * 1.5);
      this.tmpVel.set(Math.cos(a) * spd, (Math.random() - 0.5) * 3, Math.sin(a) * spd);
      if (rocketQuat) {
        this.tmpPos.applyQuaternion(rocketQuat);
        this.tmpVel.applyQuaternion(rocketQuat);
      }
      this.tmpPos.add(rocketWorldPos);
      this.spawnSmoke(this.tmpPos, this.tmpVel, 0.85 + Math.random() * 0.4, 2.2, 7.5, 0.58, this.colorCryoGolden);
    }
    for (let i = 0; i < 16; i++) {
      const a = Math.random() * Math.PI * 2;
      this.tmpPos.set(Math.cos(a) * 1.5, 0.2, Math.sin(a) * 1.5);
      this.tmpVel.set(Math.cos(a) * 9, (Math.random() - 0.5) * 4, Math.sin(a) * 9);
      if (rocketQuat) {
        this.tmpPos.applyQuaternion(rocketQuat);
        this.tmpVel.applyQuaternion(rocketQuat);
      }
      this.tmpPos.add(rocketWorldPos);
      this.spawnSpark(this.tmpPos, this.tmpVel, 0.35 + Math.random() * 0.25, 0.55, 0.05, this.colorFlameHot);
    }
  }

  /**
   * Dramatic stage separation burst:
   * - 8 radial cold-gas nitrogen jets (32 wispy bright white-blue vapor sprites)
   * - 28 glowing amber-white pyro-bolt sparks
   * - Expanding interstage ring cloud
   */
  public triggerStageSepBurst(
    rocketWorldPos: THREE.Vector3,
    rocketQuat?: THREE.Quaternion,
    isOrbit = false
  ): void {
    const ringRadius = this.stage1Radius * 0.96;
    const speedScale = isOrbit ? 1.28 : 1.0;

    // 1. 8 radial cold-gas nitrogen separation jets (4 staggered sprites per jet = 32 sprites)
    for (let jet = 0; jet < 8; jet++) {
      const a = (jet / 8) * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      for (let k = 0; k < 4; k++) {
        const frac = k / 3;
        const r = ringRadius + frac * 0.75;
        const jetSpeed = (9.5 + frac * 14.5 + Math.random() * 3.0) * speedScale;
        const spreadA = a + (Math.random() - 0.5) * 0.1;
        this.tmpPos.set(ca * r, 0.12 + (Math.random() - 0.5) * 0.22, sa * r);
        this.tmpVel.set(
          Math.cos(spreadA) * jetSpeed,
          (Math.random() - 0.5) * 2.2 - 1.2 * frac,
          Math.sin(spreadA) * jetSpeed
        );
        if (rocketQuat) {
          this.tmpPos.applyQuaternion(rocketQuat);
          this.tmpVel.applyQuaternion(rocketQuat);
        }
        this.tmpPos.add(rocketWorldPos);
        this.spawnSmoke(
          this.tmpPos,
          this.tmpVel,
          (isOrbit ? 0.95 : 0.78) + Math.random() * 0.38,
          1.4 + frac * 0.9,
          (isOrbit ? 7.6 : 6.2) + frac * 3.4,
          0.66 - frac * 0.12,
          k % 2 === 0 ? this.colorColdGasBright : this.colorColdGas
        );
      }
    }

    // 2. Dramatic expanding interstage ring cloud (18 sprites)
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * Math.PI * 2 + (Math.random() - 0.5) * 0.12;
      const spd = (3.8 + Math.random() * 4.5) * speedScale;
      this.tmpPos.set(Math.cos(a) * ringRadius, 0.08, Math.sin(a) * ringRadius);
      this.tmpVel.set(Math.cos(a) * spd, -1.8 + (Math.random() - 0.5) * 2.6, Math.sin(a) * spd);
      if (rocketQuat) {
        this.tmpPos.applyQuaternion(rocketQuat);
        this.tmpVel.applyQuaternion(rocketQuat);
      }
      this.tmpPos.add(rocketWorldPos);
      this.spawnSmoke(
        this.tmpPos,
        this.tmpVel,
        1.05 + Math.random() * 0.48,
        2.4,
        isOrbit ? 10.5 : 8.6,
        0.54,
        i % 3 === 0 ? this.colorCryoGolden : this.colorColdGas
      );
    }

    // 3. 28 glowing amber-white pyro-bolt sparks bursting crisply from the separation ring
    for (let i = 0; i < 28; i++) {
      const a = (i / 28) * Math.PI * 2 + (Math.random() - 0.5) * 0.22;
      const spd = (10.0 + Math.random() * 14.0) * speedScale;
      this.tmpPos.set(
        Math.cos(a) * (ringRadius + 0.05),
        0.1 + (Math.random() - 0.5) * 0.25,
        Math.sin(a) * (ringRadius + 0.05)
      );
      this.tmpVel.set(Math.cos(a) * spd, (Math.random() - 0.5) * 7.5 - 1.5, Math.sin(a) * spd);
      if (rocketQuat) {
        this.tmpPos.applyQuaternion(rocketQuat);
        this.tmpVel.applyQuaternion(rocketQuat);
      }
      this.tmpPos.add(rocketWorldPos);
      this.spawnSpark(
        this.tmpPos,
        this.tmpVel,
        0.34 + Math.random() * 0.34,
        0.58 + Math.random() * 0.28,
        0.05,
        i % 3 === 0 ? this.colorFlameHot : i % 3 === 1 ? this.colorPyroSpark : this.colorFlameMid
      );
    }
  }

  /**
   * Authentic emerald-gold TEA-TEB hypergolic igniter flash directly inside/below Stage 2's vacuum bell.
   */
  public triggerStage2IgniterFlash(rocketWorldPos: THREE.Vector3, rocketQuat?: THREE.Quaternion): void {
    // 1. 24 luminous emerald-gold (#7ef7a0 / #fff0a8) hypergolic sparks shooting out of the vacuum bell
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2 + (Math.random() - 0.5) * 0.28;
      const r = 0.15 + Math.random() * 0.72;
      const outSpd = 2.8 + Math.random() * 7.2;
      const downSpd = -(16.0 + Math.random() * 20.0);
      this.tmpPos.set(Math.cos(a) * r, -0.35 - Math.random() * 0.9, Math.sin(a) * r);
      this.tmpVel.set(Math.cos(a) * outSpd, downSpd, Math.sin(a) * outSpd);
      if (rocketQuat) {
        this.tmpPos.applyQuaternion(rocketQuat);
        this.tmpVel.applyQuaternion(rocketQuat);
      }
      this.tmpPos.add(rocketWorldPos);
      this.spawnSpark(
        this.tmpPos,
        this.tmpVel,
        0.3 + Math.random() * 0.28,
        0.72 + Math.random() * 0.34,
        0.08,
        i % 2 === 0 ? this.colorTeaTebGreen : this.colorTeaTebGold
      );
    }

    // 2. Wispy emerald-gold ignition smoke burst billowing below the vacuum nozzle
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2 + (Math.random() - 0.5) * 0.22;
      const r = 0.2 + Math.random() * 0.75;
      const outSpd = 3.5 + Math.random() * 6.5;
      const downSpd = -(10.0 + Math.random() * 14.0);
      this.tmpPos.set(Math.cos(a) * r, -0.55 - Math.random() * 1.1, Math.sin(a) * r);
      this.tmpVel.set(Math.cos(a) * outSpd, downSpd, Math.sin(a) * outSpd);
      if (rocketQuat) {
        this.tmpPos.applyQuaternion(rocketQuat);
        this.tmpVel.applyQuaternion(rocketQuat);
      }
      this.tmpPos.add(rocketWorldPos);
      this.spawnSmoke(
        this.tmpPos,
        this.tmpVel,
        0.62 + Math.random() * 0.36,
        2.0,
        7.8,
        0.64,
        i % 3 === 0 ? this.colorTeaTebGold : i % 3 === 1 ? this.colorTeaTebGreen : this.colorTeaTebSmoke
      );
    }
  }

  /**
   * Emits crisp white cold-gas nitrogen RCS thruster puffs from the upper rim of the tumbling detached Stage 1 booster.
   */
  public emitDetachedBoosterRcs(worldPos: THREE.Vector3, worldQuat: THREE.Quaternion): void {
    const rimY = this.stage1HalfHeight * 0.9;
    const rimR = this.stage1Radius * 1.04;
    // Alternate between two orthogonal opposing pairs on the upper interstage rim
    const baseAngle = (this.rcsToggleIndex++ % 2) * (Math.PI * 0.5);

    for (let port = 0; port < 2; port++) {
      const a = baseAngle + port * Math.PI;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      for (let k = 0; k < 2; k++) {
        const speed = 11.5 + k * 6.5 + Math.random() * 3.0;
        this.tmpPos.set(ca * (rimR + k * 0.28), rimY + (Math.random() - 0.5) * 0.2, sa * (rimR + k * 0.28));
        this.tmpVel.set(
          ca * speed + (Math.random() - 0.5) * 1.2,
          (Math.random() - 0.5) * 1.6,
          sa * speed + (Math.random() - 0.5) * 1.2
        );
        this.tmpPos.applyQuaternion(worldQuat).add(worldPos);
        this.tmpVel.applyQuaternion(worldQuat);
        this.spawnSmoke(
          this.tmpPos,
          this.tmpVel,
          0.42 + Math.random() * 0.24,
          0.95 + k * 0.45,
          3.4 + k * 1.4,
          0.62 - k * 0.14,
          k === 0 ? this.colorColdGasBright : this.colorColdGas
        );
      }
    }
  }

  public triggerSplashdownBurst(): void {
    this.splashBurstActive = true;
    this.splashRingMode = 'water';
    this.splashRingGroup.position.y = -0.32;
    for (let i = 0; i < this.splashRings.length; i++) {
      const ring = this.splashRings[i];
      ring.mat.color.setHex(0xe8f5fc);
      ring.mat.opacity = 0;
      ring.phase = -i * 0.22;
      ring.mesh.scale.set(1.2, 1, 1.2);
    }

    // 1. Tall vertical white water crown column shooting upward on plunge
    for (let i = 0; i < 22; i++) {
      const a = (i / 22) * Math.PI * 2 + Math.random() * 0.25;
      const r = 0.65 + Math.random() * 0.85;
      const outSpd = 1.1 + Math.random() * 2.5;
      this.tmpPos.set(Math.cos(a) * r, -0.1, Math.sin(a) * r);
      this.tmpVel.set(Math.cos(a) * outSpd, 9.2 + Math.random() * 7.2, Math.sin(a) * outSpd);
      this.spawnSmoke(
        this.tmpPos,
        this.tmpVel,
        1.15 + Math.random() * 0.6,
        2.1,
        5.8,
        0.72,
        this.colorSplashWhite,
        10.5,
        -0.35
      );
    }

    // 2. Wider outward crown spray & billowing ocean mist
    for (let i = 0; i < 36; i++) {
      const a = (i / 36) * Math.PI * 2 + Math.random() * 0.18;
      const r = 1.25 + Math.random() * 0.75;
      const outSpd = 4.2 + Math.random() * 5.6;
      this.tmpPos.set(Math.cos(a) * r, -0.18, Math.sin(a) * r);
      this.tmpVel.set(Math.cos(a) * outSpd, 3.4 + Math.random() * 4.8, Math.sin(a) * outSpd);
      this.spawnSmoke(
        this.tmpPos,
        this.tmpVel,
        1.25 + Math.random() * 0.75,
        2.5,
        7.8,
        0.62,
        i % 3 === 0 ? this.colorSplashWhite : this.colorSplashMist,
        7.6,
        -0.35
      );
    }

    // 3. Crisp glistening splash droplets arcing through the air
    for (let i = 0; i < 18; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = 1.0 + Math.random() * 0.8;
      const outSpd = 4.5 + Math.random() * 5.5;
      this.tmpPos.set(Math.cos(a) * r, 0.05, Math.sin(a) * r);
      this.tmpVel.set(Math.cos(a) * outSpd, 7.5 + Math.random() * 7.0, Math.sin(a) * outSpd);
      this.spawnSpark(
        this.tmpPos,
        this.tmpVel,
        0.75 + Math.random() * 0.45,
        0.42,
        0.1,
        this.colorSplashWhite,
        14.0,
        -0.35
      );
    }
  }

  public triggerLandRetroPuff(rocketWorldPos: THREE.Vector3, rocketQuat?: THREE.Quaternion): void {
    // Soyuz-style soft-landing retro-cushion flame sparks firing downward from heat shield
    for (let i = 0; i < 20; i++) {
      const a = (i / 20) * Math.PI * 2 + Math.random() * 0.2;
      const r = 0.25 + Math.random() * 0.65;
      const outSpd = 4.5 + Math.random() * 5.5;
      this.tmpPos.set(Math.cos(a) * r, -0.15, Math.sin(a) * r);
      this.tmpVel.set(Math.cos(a) * outSpd, -7.0 - Math.random() * 5.5, Math.sin(a) * outSpd);
      if (rocketQuat) {
        this.tmpPos.applyQuaternion(rocketQuat);
        this.tmpVel.applyQuaternion(rocketQuat);
      }
      this.tmpPos.add(rocketWorldPos);
      this.spawnSpark(
        this.tmpPos,
        this.tmpVel,
        0.24 + Math.random() * 0.16,
        0.75 + Math.random() * 0.3,
        0.08,
        i % 2 === 0 ? this.colorFlameHot : this.colorFlameMid,
        0,
        -1e9
      );
    }

    // Warm kicked-up retro exhaust & ground cushion dust puff
    for (let i = 0; i < 22; i++) {
      const a = (i / 22) * Math.PI * 2 + Math.random() * 0.22;
      const r = 0.45 + Math.random() * 0.85;
      const outSpd = 5.5 + Math.random() * 5.5;
      this.tmpPos.set(Math.cos(a) * r, -0.25, Math.sin(a) * r);
      this.tmpVel.set(Math.cos(a) * outSpd, -3.2 + Math.random() * 4.5, Math.sin(a) * outSpd);
      if (rocketQuat) {
        this.tmpPos.applyQuaternion(rocketQuat);
        this.tmpVel.applyQuaternion(rocketQuat);
      }
      this.tmpPos.add(rocketWorldPos);
      this.spawnSmoke(
        this.tmpPos,
        this.tmpVel,
        0.7 + Math.random() * 0.45,
        1.8,
        6.8,
        0.6,
        this.colorRetroDust,
        1.2,
        0.15
      );
    }
  }

  public triggerLandTouchdownBurst(): void {
    this.splashBurstActive = true;
    this.splashRingMode = 'land';
    this.landRingElapsed = 0;
    this.splashRingGroup.position.y = 0.08;
    for (let i = 0; i < this.splashRings.length; i++) {
      const ring = this.splashRings[i];
      ring.mat.color.setHex(0xcfb28a);
      ring.mat.opacity = 0;
      ring.phase = 0;
      ring.mesh.scale.set(1.2, 1, 1.2);
    }

    // 44 warm sandy-brown / tan wispy dust sprites billowing radially across coastal ground
    for (let i = 0; i < 44; i++) {
      const a = (i / 44) * Math.PI * 2 + (Math.random() - 0.5) * 0.16;
      const r = 1.05 + Math.random() * 0.85;
      const outSpd = 4.2 + Math.random() * 6.0;
      this.tmpPos.set(Math.cos(a) * r, 0.18 + Math.random() * 0.35, Math.sin(a) * r);
      this.tmpVel.set(Math.cos(a) * outSpd, 1.2 + Math.random() * 2.9, Math.sin(a) * outSpd);
      this.spawnSmoke(
        this.tmpPos,
        this.tmpVel,
        1.55 + Math.random() * 0.95,
        2.3 + Math.random() * 0.9,
        9.2 + Math.random() * 4.5,
        0.64,
        i % 3 === 0 ? this.colorLandDustDark : i % 3 === 1 ? this.colorLandDustWarm : this.colorRetroDust,
        0.85,
        0.18
      );
    }

    // Small flying gravel & kicked-up soil sparks arcing outward on touchdown
    for (let i = 0; i < 28; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = 1.0 + Math.random() * 0.7;
      const outSpd = 4.5 + Math.random() * 6.8;
      this.tmpPos.set(Math.cos(a) * r, 0.15 + Math.random() * 0.25, Math.sin(a) * r);
      this.tmpVel.set(Math.cos(a) * outSpd, 3.8 + Math.random() * 5.2, Math.sin(a) * outSpd);
      this.spawnSpark(
        this.tmpPos,
        this.tmpVel,
        0.65 + Math.random() * 0.55,
        0.28 + Math.random() * 0.18,
        0.08,
        i % 2 === 0 ? this.colorLandDustDark : this.colorLandDustWarm,
        13.5,
        0.05
      );
    }
  }

  public reset(): void {
    this.splashBurstActive = false;
    this.splashRingMode = 'none';
    this.landRingElapsed = 0;
    this.splashRingGroup.visible = false;
    this.plumeGroup.visible = false;
    this.reentryGroup.visible = false;

    for (let i = 0; i < this.smokeCount; i++) {
      this.smokeParticles[i].active = false;
      this.smokeOpacities[i] = 0;
      this.smokeSizes[i] = 0;
    }
    this.smokeGeometry.attributes.aOpacity.needsUpdate = true;
    this.smokeGeometry.attributes.aSize.needsUpdate = true;

    for (let i = 0; i < this.sparkCount; i++) {
      this.sparkParticles[i].active = false;
      this.dummy.scale.setScalar(0);
      this.dummy.updateMatrix();
      this.sparkInstanced.setMatrixAt(i, this.dummy.matrix);
    }
    this.sparkInstanced.instanceMatrix.needsUpdate = true;
    this.resetTrajectoryRibbon();
    this.chuteShadowMesh.visible = false;
    this.chuteShadowMat.opacity = 0;
    this.landedShadowAge = 0;
    this.chuteApexIndex = 0;
    this.emitAccumSmoke = 0;
    this.emitAccumSpark = 0;
    this.emitAccumCryo = 0;
    this.emitAccumChuteWisp = 0;
  }

  private resetTrajectoryRibbon(): void {
    this.trailHead = 0;
    this.trailCount = 0;
    this.trailSampleAccum = 0;
    this.trailFade = 0;
    this.wasTrailEmitting = false;
    this.trailMat.uniforms.uOpacity.value = 0;
    this.trailMesh.visible = false;
    this.trailAlphas.fill(0);
    this.trailGeometry.attributes.aAlpha.needsUpdate = true;
  }

  public update(
    dt: number,
    timeSec: number,
    params: {
      phase: FlightPhase;
      throttle: number;
      altitudeMeters: number;
      reentryHeat: number;
      retroBurstActive: boolean;
      activePlumeY: number;
      isStage2: boolean;
      rocketWorldPos: THREE.Vector3;
      rocketQuat: THREE.Quaternion;
      verticalSpeedMps?: number;
      horizontalSpeedMps?: number;
      pitchRad?: number;
      sunDir?: THREE.Vector3;
      chuteReefFactor?: number;
      chuteMountY?: number;
      spec: RocketSpec;
    }
  ): void {
    const {
      phase,
      throttle,
      altitudeMeters,
      reentryHeat,
      retroBurstActive,
      activePlumeY,
      isStage2,
      rocketWorldPos,
      rocketQuat,
      verticalSpeedMps,
      horizontalSpeedMps,
      pitchRad,
      sunDir,
      chuteReefFactor,
      chuteMountY,
      spec,
    } = params;
    const safeDt = Math.min(Math.max(dt, 0), 0.05);
    this.stage1HalfHeight = spec.stages[0].heightM * 0.5;
    this.stage1Radius = spec.stages[0].radiusM;
    const vacuumFactor = THREE.MathUtils.clamp((altitudeMeters - 22_000) / 55_000, 0, 1);

    // 0. Dynamic 3D trajectory tracing ribbon, final-approach chute shadow & apex-vent air wisps
    this.updateTrajectoryRibbon(
      safeDt,
      timeSec,
      phase,
      throttle,
      altitudeMeters,
      reentryHeat,
      activePlumeY,
      rocketWorldPos,
      rocketQuat,
      verticalSpeedMps,
      horizontalSpeedMps,
      pitchRad,
      spec
    );
    this.updateChuteShadowAndWisps(
      safeDt,
      phase,
      altitudeMeters,
      rocketWorldPos,
      rocketQuat,
      verticalSpeedMps,
      sunDir,
      chuteReefFactor,
      chuteMountY
    );

    // 1. Multi-layer volumetric rocket fire (attached in rocket local frame so it tilts sideways seamlessly!)
    const activePlumeStyle = spec?.stages?.[isStage2 ? 1 : 0]?.plumeStyle;
    const showPlume =
      throttle > 0.02 && (phase === 'COUNTDOWN' || phase === 'STAGE1_ASCENT' || phase === 'STAGE2_ASCENT');
    this.plumeGroup.visible = showPlume;
    if (showPlume) {
      this.plumeGroup.position.set(0, activePlumeY, 0);
      const length = isStage2
        ? THREE.MathUtils.lerp(14.0, 26.0, vacuumFactor) * (0.35 + 0.65 * throttle)
        : THREE.MathUtils.lerp(19.0, 32.0, vacuumFactor) * (0.35 + 0.65 * throttle);
      const width = isStage2 ? 1.4 : 1.8;
      this.plumeGroup.scale.set(width, length, width);

      this.plumeOuterMat.uniforms.uTime.value = timeSec;
      this.plumeOuterMat.uniforms.uIntensity.value = throttle;
      this.plumeOuterMat.uniforms.uVacuum.value = vacuumFactor;

      this.plumeMidMat.uniforms.uTime.value = timeSec;
      this.plumeMidMat.uniforms.uIntensity.value = throttle;

      let flareOpacity = 0.94;
      if (activePlumeStyle === 'kerolox') {
        this.plumeOuterMat.uniforms.uColorInner.value.setHex(0xfff4cc);
        this.plumeOuterMat.uniforms.uColorOuter.value.setHex(0xff6b1a);
        this.plumeOuterMat.uniforms.uOpacityScale.value = 1.0;
        this.plumeMidMat.uniforms.uColorCore.value.setHex(0xfff4a8);
        this.plumeMidMat.uniforms.uColorMid.value.setHex(0xff9b36);
        this.plumeMidMat.uniforms.uOpacityScale.value = 1.0;
        this.plumeCoreMat.uniforms.uColor.value.setHex(0xfff2a6);
        this.plumeCoreMat.uniforms.uIntensityBoost.value = 2.05;
        this.nozzleFlareMat.color.setHex(0xffd088);
        flareOpacity = 0.94;
      } else if (activePlumeStyle === 'hydrolox') {
        this.plumeOuterMat.uniforms.uColorInner.value.setHex(0xd6e2ff);
        this.plumeOuterMat.uniforms.uColorOuter.value.setHex(0xdca066);
        this.plumeOuterMat.uniforms.uOpacityScale.value = 0.62;
        this.plumeMidMat.uniforms.uColorCore.value.setHex(0xebe6ff);
        this.plumeMidMat.uniforms.uColorMid.value.setHex(0xa3b3ff);
        this.plumeMidMat.uniforms.uOpacityScale.value = 0.56;
        this.plumeCoreMat.uniforms.uColor.value.setHex(0xeef0ff);
        this.plumeCoreMat.uniforms.uIntensityBoost.value = 1.45;
        this.nozzleFlareMat.color.setHex(0xc8c4ff);
        flareOpacity = 0.72;
      } else if (activePlumeStyle === 'methalox') {
        this.plumeOuterMat.uniforms.uColorInner.value.setHex(0xeadcff);
        this.plumeOuterMat.uniforms.uColorOuter.value.setHex(0x6e4aff);
        this.plumeOuterMat.uniforms.uOpacityScale.value = 0.96;
        this.plumeMidMat.uniforms.uColorCore.value.setHex(0xf3ebff);
        this.plumeMidMat.uniforms.uColorMid.value.setHex(0xa682ff);
        this.plumeMidMat.uniforms.uOpacityScale.value = 1.0;
        this.plumeCoreMat.uniforms.uColor.value.setHex(0xdfd0ff);
        this.plumeCoreMat.uniforms.uIntensityBoost.value = 2.1;
        this.nozzleFlareMat.color.setHex(0xc1a8ff);
        flareOpacity = 0.92;
      } else if (activePlumeStyle === 'solid') {
        this.plumeOuterMat.uniforms.uColorInner.value.setHex(0xffffff);
        this.plumeOuterMat.uniforms.uColorOuter.value.setHex(0xffcb66);
        this.plumeOuterMat.uniforms.uOpacityScale.value = 1.15;
        this.plumeMidMat.uniforms.uColorCore.value.setHex(0xffffff);
        this.plumeMidMat.uniforms.uColorMid.value.setHex(0xffe49e);
        this.plumeMidMat.uniforms.uOpacityScale.value = 1.12;
        this.plumeCoreMat.uniforms.uColor.value.setHex(0xffffff);
        this.plumeCoreMat.uniforms.uIntensityBoost.value = 2.5;
        this.nozzleFlareMat.color.setHex(0xfff2c6);
        flareOpacity = 1.0;
      } else if (isStage2) {
        this.plumeOuterMat.uniforms.uColorInner.value.setHex(0xfff0dc);
        this.plumeOuterMat.uniforms.uColorOuter.value.setHex(0xb27af0);
        this.plumeOuterMat.uniforms.uOpacityScale.value = 1.0;
        this.plumeMidMat.uniforms.uColorCore.value.setRGB(1.0, 0.96, 0.82);
        this.plumeMidMat.uniforms.uColorMid.value.setHex(0xd8a8ff);
        this.plumeMidMat.uniforms.uOpacityScale.value = 1.0;
        this.plumeCoreMat.uniforms.uColor.value.setRGB(1.0, 0.98, 0.9);
        this.plumeCoreMat.uniforms.uIntensityBoost.value = 2.0;
        this.nozzleFlareMat.color.setHex(0xf3d4ff);
        flareOpacity = 0.94;
      } else {
        this.plumeOuterMat.uniforms.uColorInner.value.setHex(0xfff4cc);
        this.plumeOuterMat.uniforms.uColorOuter.value.setHex(0xff6b1a);
        this.plumeOuterMat.uniforms.uOpacityScale.value = 1.0;
        this.plumeMidMat.uniforms.uColorCore.value.setRGB(1.0, 0.96, 0.82);
        this.plumeMidMat.uniforms.uColorMid.value.setHex(0xff9b36);
        this.plumeMidMat.uniforms.uOpacityScale.value = 1.0;
        this.plumeCoreMat.uniforms.uColor.value.setRGB(1.0, 0.98, 0.9);
        this.plumeCoreMat.uniforms.uIntensityBoost.value = 2.0;
        this.nozzleFlareMat.color.setHex(0xffd088);
        flareOpacity = 0.94;
      }

      this.plumeCoreMat.uniforms.uTime.value = timeSec;
      this.plumeCoreMat.uniforms.uIntensity.value = throttle;

      const flareScale = (isStage2 ? 5.2 : 6.8) * (0.94 + 0.06 * Math.sin(timeSec * 52));
      this.nozzleFlareSprite.scale.set(flareScale / width, flareScale / Math.max(1, length), 1);
      this.nozzleFlareMat.opacity = flareOpacity * throttle;
    }

    // 2. Incandescent re-entry plasma bow shock (attached in capsule local frame!)
    this.reentryGroup.visible = reentryHeat > 0.02;
    if (this.reentryGroup.visible) {
      this.reentryGroup.position.set(0, 0, 0);
      this.reentryMat.uniforms.uTime.value = timeSec;
      this.reentryMat.uniforms.uHeat.value = reentryHeat;
    }

    // 3. Pad cryo-vapor wisps on PAD_IDLE & COUNTDOWN
    if (phase === 'PAD_IDLE' || phase === 'COUNTDOWN') {
      const ventX = spec?.cryoVentPos?.x ?? 1.68;
      const ventY = spec?.cryoVentPos?.y ?? 13.5;
      const ventZ = spec?.cryoVentPos?.z ?? 0;
      this.emitAccumCryo += dt * 18;
      while (this.emitAccumCryo >= 1) {
        this.emitAccumCryo -= 1;
        this.tmpPos.set(
          ventX,
          ventY + (Math.random() - 0.5) * 1.4,
          ventZ + (Math.random() - 0.5) * 0.45
        );
        this.tmpVel.set(2.4 + Math.random() * 1.5, -0.35 + Math.random() * 0.65, (Math.random() - 0.5) * 0.7);
        this.spawnSmoke(
          this.tmpPos,
          this.tmpVel,
          2.2 + Math.random() * 1.1,
          2.4,
          9.2,
          0.5,
          this.colorCryoGolden
        );
      }
    }

    // 4. Exhaust deluge steam & razor-aligned tilted exhaust trail particles
    if (showPlume) {
      if (altitudeMeters < 140) {
        const padFactor = 1 - altitudeMeters / 140;
        this.emitAccumSmoke += dt * (90 * throttle * padFactor);
        while (this.emitAccumSmoke >= 1) {
          this.emitAccumSmoke -= 1;
          const a = Math.random() * Math.PI * 2;
          const outSpeed = 8.5 + Math.random() * 16;
          this.tmpPos.set(Math.cos(a) * 1.7, -altitudeMeters + 0.35, Math.sin(a) * 1.7);
          this.tmpVel.set(Math.cos(a) * outSpeed, 2.2 + Math.random() * 4.8, Math.sin(a) * outSpeed);
          this.spawnSmoke(
            this.tmpPos,
            this.tmpVel,
            1.9 + Math.random() * 1.2,
            5.0,
            21.0,
            0.55,
            this.colorDelugeSteam
          );
        }
      } else if (!isStage2 && altitudeMeters < 32_000) {
        this.emitAccumSmoke += dt * (46 * throttle);
        while (this.emitAccumSmoke >= 1) {
          this.emitAccumSmoke -= 1;
          // Tight ±0.65m lateral spread right behind nozzle, rotated & translated to true world nozzle pos
          this.tmpPos.set((Math.random() - 0.5) * 1.3, activePlumeY - 3.0, (Math.random() - 0.5) * 1.3);
          this.tmpVel.set((Math.random() - 0.5) * 2.4, -32 - Math.random() * 20, (Math.random() - 0.5) * 2.4);
          this.tmpPos.applyQuaternion(rocketQuat).add(rocketWorldPos);
          this.tmpVel.applyQuaternion(rocketQuat);
          this.spawnSmoke(
            this.tmpPos,
            this.tmpVel,
            1.0 + Math.random() * 0.6,
            4.8,
            16.5,
            0.42,
            this.colorDelugeSteam
          );
        }
      }

      // Consistent exhaust fire sparks streaming razor-aligned out of the tilted nozzle core
      this.emitAccumSpark += dt * (isStage2 ? 38 : 60) * throttle;
      while (this.emitAccumSpark >= 1) {
        this.emitAccumSpark -= 1;
        const spread = isStage2 ? 1.1 : 1.3; // ±0.55m / ±0.65m lateral spread
        this.tmpPos.set((Math.random() - 0.5) * spread, activePlumeY - 1.5, (Math.random() - 0.5) * spread);
        this.tmpVel.set((Math.random() - 0.5) * 3.2, -30 - Math.random() * 24, (Math.random() - 0.5) * 3.2);
        this.tmpPos.applyQuaternion(rocketQuat).add(rocketWorldPos);
        this.tmpVel.applyQuaternion(rocketQuat);
        let sparkColor: THREE.Color;
        if (activePlumeStyle === 'kerolox') {
          sparkColor = Math.random() > 0.35 ? this.colorFlameHot : this.colorFlameMid;
        } else if (activePlumeStyle === 'hydrolox') {
          sparkColor = Math.random() > 0.28 ? this.colorHydroloxSpark : this.colorHydroloxAmber;
        } else if (activePlumeStyle === 'methalox') {
          sparkColor = Math.random() > 0.35 ? this.colorMethaloxSpark : this.colorVacPlume;
        } else if (activePlumeStyle === 'solid') {
          sparkColor = Math.random() > 0.35 ? this.colorSolidSpark : this.colorFlameHot;
        } else {
          sparkColor = isStage2
            ? this.colorVacPlume
            : Math.random() > 0.35
              ? this.colorFlameHot
              : this.colorFlameMid;
        }
        this.spawnSpark(
          this.tmpPos,
          this.tmpVel,
          0.36 + Math.random() * 0.24,
          isStage2 ? 0.72 : 0.92,
          0.08,
          sparkColor
        );
      }
    }

    // 5. Crisp RCS retro-burn jets firing forward/outward on LAND tap
    if (retroBurstActive) {
      this.emitAccumSmoke += dt * 42;
      while (this.emitAccumSmoke >= 1) {
        this.emitAccumSmoke -= 1;
        const a = Math.floor(Math.random() * 4) * (Math.PI / 2);
        this.tmpPos
          .set(Math.cos(a) * 1.5, 1.2, Math.sin(a) * 1.5)
          .applyQuaternion(rocketQuat)
          .add(rocketWorldPos);
        this.tmpVel.set(Math.cos(a) * 7.5, -5.0, Math.sin(a) * 7.5).applyQuaternion(rocketQuat);
        this.spawnSmoke(this.tmpPos, this.tmpVel, 0.6, 1.2, 4.5, 0.52, this.colorCryoGolden);
      }
      this.emitAccumSpark += dt * 32;
      while (this.emitAccumSpark >= 1) {
        this.emitAccumSpark -= 1;
        const a = Math.floor(Math.random() * 4) * (Math.PI / 2);
        this.tmpPos
          .set(Math.cos(a) * 1.55, 1.2, Math.sin(a) * 1.55)
          .applyQuaternion(rocketQuat)
          .add(rocketWorldPos);
        this.tmpVel.set(Math.cos(a) * 11, -8.0, Math.sin(a) * 11).applyQuaternion(rocketQuat);
        this.spawnSpark(this.tmpPos, this.tmpVel, 0.24, 0.48, 0.05, this.colorFlameHot);
      }
    }

    // 6. Glowing re-entry plasma embers streaking backward along the tilted capsule wake!
    if (reentryHeat > 0.08) {
      this.emitAccumSpark += dt * (78 * reentryHeat);
      while (this.emitAccumSpark >= 1) {
        this.emitAccumSpark -= 1;
        const a = Math.random() * Math.PI * 2;
        const r = 1.4 + Math.random() * 0.6;
        this.tmpPos
          .set(Math.cos(a) * r, 0.1 + Math.random() * 0.5, Math.sin(a) * r)
          .applyQuaternion(rocketQuat)
          .add(rocketWorldPos);
        this.tmpVel
          .set(Math.cos(a) * (1.8 + Math.random() * 2.4), 18 + Math.random() * 16, Math.sin(a) * (1.8 + Math.random() * 2.4))
          .applyQuaternion(rocketQuat);
        this.spawnSpark(
          this.tmpPos,
          this.tmpVel,
          0.42 + Math.random() * 0.35,
          0.54,
          0.06,
          Math.random() > 0.3 ? this.colorPlasmaSpark : this.colorFlameHot
        );
      }
    }

    // 7. Concentric splashdown water-foam rings (4 staggered) OR expanding land dust shockwave ring
    if (phase === 'LANDED' && this.splashBurstActive) {
      if (this.splashRingMode === 'water') {
        this.splashRingGroup.visible = true;
        for (const ring of this.splashRings) {
          ring.phase += dt * 0.44;
          if (ring.phase < 0) {
            ring.mat.opacity = 0;
            continue;
          }
          if (ring.phase >= 1) {
            ring.phase %= 1;
          }
          const s = 1.35 + ring.phase * 10.2;
          ring.mesh.scale.set(s, 1, s);
          ring.mat.opacity = Math.sin(ring.phase * Math.PI) * (0.64 - 0.14 * ring.phase);
        }
      } else if (this.splashRingMode === 'land') {
        this.landRingElapsed += dt;
        const duration = 2.1;
        this.splashRingGroup.visible = this.landRingElapsed < duration + 0.35;
        for (let i = 0; i < this.splashRings.length; i++) {
          const ring = this.splashRings[i];
          if (i >= 2) {
            ring.mat.opacity = 0;
            continue;
          }
          const localT = (this.landRingElapsed - i * 0.24) / duration;
          if (localT <= 0 || localT >= 1) {
            ring.mat.opacity = 0;
            continue;
          }
          const easeOut = 1 - Math.pow(1 - localT, 2.2);
          const s = 1.4 + easeOut * (i === 0 ? 13.5 : 10.2);
          ring.mesh.scale.set(s, 1, s);
          ring.mat.opacity = Math.pow(1 - localT, 1.45) * (i === 0 ? 0.52 : 0.36);
        }
      } else {
        this.splashRingGroup.visible = false;
      }
    } else {
      this.splashRingGroup.visible = false;
    }

    // 8. Integrate wispy smoke sprites
    for (let i = 0; i < this.smokeCount; i++) {
      const p = this.smokeParticles[i];
      if (!p.active) {
        this.smokeOpacities[i] = 0;
        continue;
      }
      p.age += dt;
      if (p.age >= p.maxAge) {
        p.active = false;
        this.smokeOpacities[i] = 0;
        this.smokeSizes[i] = 0;
        continue;
      }

      p.pos.addScaledVector(p.vel, dt);
      p.vel.multiplyScalar(Math.max(0, 1 - dt * 0.95));
      if (p.gravity !== 0) {
        p.vel.y -= p.gravity * dt;
      }
      if (p.pos.y < p.floorY) {
        p.pos.y = p.floorY;
        if (p.vel.y < 0) {
          p.vel.y *= -0.12;
        }
      }
      p.rotation += p.rotSpeed * dt;

      const t = p.age / p.maxAge;
      const size = THREE.MathUtils.lerp(p.startSize, p.endSize, Math.pow(t, 0.72));
      const fadeIn = Math.min(1, t / 0.14);
      const fadeOut = Math.pow(1 - t, 1.3);

      this.smokePositions[i * 3] = p.pos.x;
      this.smokePositions[i * 3 + 1] = p.pos.y;
      this.smokePositions[i * 3 + 2] = p.pos.z;
      this.smokeSizes[i] = size;
      this.smokeOpacities[i] = p.peakOpacity * fadeIn * fadeOut;
      this.smokeRotations[i] = p.rotation;
      this.smokeColors[i * 3] = p.color.r;
      this.smokeColors[i * 3 + 1] = p.color.g;
      this.smokeColors[i * 3 + 2] = p.color.b;
    }

    this.smokeGeometry.attributes.position.needsUpdate = true;
    this.smokeGeometry.attributes.aSize.needsUpdate = true;
    this.smokeGeometry.attributes.aOpacity.needsUpdate = true;
    this.smokeGeometry.attributes.aRotation.needsUpdate = true;
    this.smokeGeometry.attributes.aColor.needsUpdate = true;

    // 9. Integrate glowing sparks aligned with their flight velocity vector!
    for (let i = 0; i < this.sparkCount; i++) {
      const p = this.sparkParticles[i];
      if (!p.active) continue;
      p.age += dt;
      if (p.age >= p.maxAge) {
        p.active = false;
        this.dummy.scale.setScalar(0);
        this.dummy.updateMatrix();
        this.sparkInstanced.setMatrixAt(i, this.dummy.matrix);
        continue;
      }
      p.pos.addScaledVector(p.vel, dt);
      if (p.gravity !== 0) {
        p.vel.y -= p.gravity * dt;
      }
      if (p.pos.y < p.floorY) {
        p.pos.y = p.floorY;
        if (p.vel.y < 0) {
          p.vel.y *= -0.25;
          p.vel.x *= 0.6;
          p.vel.z *= 0.6;
        }
      }
      const t = p.age / p.maxAge;
      const s = THREE.MathUtils.lerp(p.startScale, p.endScale, t);
      this.dummy.position.copy(p.pos);
      if (p.vel.lengthSq() > 0.01) {
        this.tmpAxis.copy(p.vel).normalize();
        this.tmpQuat.setFromUnitVectors(this.upVec, this.tmpAxis);
        this.dummy.quaternion.copy(this.tmpQuat);
      } else {
        this.dummy.quaternion.identity();
      }
      this.dummy.scale.set(s * 0.55, s * 2.2, s * 0.55);
      this.dummy.updateMatrix();
      this.sparkInstanced.setMatrixAt(i, this.dummy.matrix);
      this.tmpColor.copy(p.color).multiplyScalar(1 - t * 0.5);
      this.sparkInstanced.setColorAt(i, this.tmpColor);
    }
    this.sparkInstanced.instanceMatrix.needsUpdate = true;
    if (this.sparkInstanced.instanceColor) {
      this.sparkInstanced.instanceColor.needsUpdate = true;
    }
  }

  private updateTrajectoryRibbon(
    dt: number,
    timeSec: number,
    phase: FlightPhase,
    throttle: number,
    altitudeMeters: number,
    reentryHeat: number,
    activePlumeY: number,
    rocketWorldPos: THREE.Vector3,
    rocketQuat: THREE.Quaternion,
    verticalSpeedMps: number | undefined,
    horizontalSpeedMps: number | undefined,
    pitchRad: number | undefined,
    spec: RocketSpec
  ): void {
    if (phase === 'PAD_IDLE' || phase === 'COUNTDOWN') {
      if (this.trailCount > 0 || this.trailMesh.visible) {
        this.resetTrajectoryRibbon();
      }
      return;
    }

    if (phase === 'CHUTE_DESCENT' || phase === 'LANDED') {
      if (!this.trailMesh.visible) return;
      this.trailFade = Math.max(0, this.trailFade - dt * 3.6);
      this.trailMat.uniforms.uTime.value = timeSec;
      this.trailMat.uniforms.uOpacity.value *= Math.max(0, 1 - dt * 4.5);
      if (this.trailFade <= 0.004 || this.trailMat.uniforms.uOpacity.value <= 0.003) {
        this.resetTrajectoryRibbon();
      }
      return;
    }

    // Active ribbon phases: STAGE1_ASCENT, STAGE2_ASCENT, ORBIT, REENTRY_DESCENT
    const isAscent = phase === 'STAGE1_ASCENT' || phase === 'STAGE2_ASCENT';
    const isOrbit = phase === 'ORBIT';
    const isReentry = phase === 'REENTRY_DESCENT';

    const hasVel = verticalSpeedMps !== undefined || horizontalSpeedMps !== undefined;
    const rawVx = horizontalSpeedMps ?? 0;
    const rawVy = verticalSpeedMps ?? 0;
    const rawSpeed = Math.hypot(rawVx, rawVy);

    // 1. Velocity direction (dirX, dirY) & clamped visual advection speed
    let dirX = 0;
    let dirY = 1;
    let visSpeed = 160;

    if (isAscent) {
      if (hasVel && rawSpeed > 1.0) {
        dirX = rawVx / rawSpeed;
        dirY = rawVy / rawSpeed;
      } else if (pitchRad !== undefined) {
        dirX = Math.sin(pitchRad);
        dirY = Math.cos(pitchRad);
      } else {
        this.tmpTrailDir.set(0, 1, 0).applyQuaternion(rocketQuat);
        const len2 = Math.hypot(this.tmpTrailDir.x, this.tmpTrailDir.y);
        if (len2 > 1e-4) {
          dirX = this.tmpTrailDir.x / len2;
          dirY = this.tmpTrailDir.y / len2;
        }
      }

      if (hasVel) {
        // Match real speed right off the pad, then smoothly compress to 150..235 m/s (~300..470 m ribbon)
        if (rawSpeed < 150) {
          visSpeed = rawSpeed;
        } else {
          visSpeed = 150 + 85 * THREE.MathUtils.clamp((rawSpeed - 150) / 4_500, 0, 1);
        }
      } else {
        visSpeed =
          altitudeMeters < 100
            ? Math.max(12, altitudeMeters * 1.8)
            : THREE.MathUtils.lerp(155, 235, THREE.MathUtils.clamp(altitudeMeters / 80_000, 0, 1));
      }
    } else if (isOrbit) {
      if (hasVel && rawSpeed > 1.0) {
        dirX = rawVx / rawSpeed;
        dirY = rawVy / rawSpeed;
      } else {
        dirX = 1;
        dirY = 0;
      }
      // ~70 m/s * 2.0 s history = ~140 m minimal sleek orbital trace behind capsule
      visSpeed = 70;
    } else if (isReentry) {
      if (hasVel && rawSpeed > 1.0) {
        dirX = rawVx / rawSpeed;
        dirY = rawVy / rawSpeed;
      } else {
        // Capsule heat shield (-Y local) faces directly into the entry velocity vector
        this.tmpTrailDir.set(0, -1, 0).applyQuaternion(rocketQuat);
        const len2 = Math.hypot(this.tmpTrailDir.x, this.tmpTrailDir.y);
        if (len2 > 1e-4) {
          dirX = this.tmpTrailDir.x / len2;
          dirY = this.tmpTrailDir.y / len2;
        } else {
          dirX = 0.5;
          dirY = -0.866;
        }
      }
      visSpeed = 135 + 45 * reentryHeat;
    }

    // 2. Gate emission during ascent MECO / staging coast so a ribbon never skewers the detached booster
    const segs = this.trailSegments;
    const advX = dirX * visSpeed * dt;
    const advY = dirY * visSpeed * dt;
    const clampPadFloor = altitudeMeters < 600;
    const floorY = -altitudeMeters + 0.5;
    const shouldEmit = !isAscent || throttle >= 0.05;

    if (!shouldEmit) {
      this.wasTrailEmitting = false;
      if (this.trailCount < 2 || !this.trailMesh.visible) {
        return;
      }
      this.trailFade = Math.max(0, this.trailFade - dt * 3.4);
      this.trailMat.uniforms.uTime.value = timeSec;
      this.trailMat.uniforms.uOpacity.value =
        (this.trailMat.uniforms.uOpacity.value as number) * Math.max(0, 1 - dt * 4.2);
      if (this.trailFade <= 0.004 || (this.trailMat.uniforms.uOpacity.value as number) <= 0.003) {
        this.resetTrajectoryRibbon();
        return;
      }
      // Advect detached Stage 1 trail backward away from the upper stage while it fades cleanly out
      for (let i = 0; i < this.trailCount; i++) {
        const idx = (this.trailHead + i) % segs;
        this.trailSpineX[idx] -= advX;
        let ny = this.trailSpineY[idx] - advY;
        if (clampPadFloor && ny < floorY) {
          ny = floorY;
        }
        this.trailSpineY[idx] = ny;
      }
    } else {
      if (!this.wasTrailEmitting) {
        // Hard break before resuming emission so no ribbon triangle bridges across a detached Stage 1 booster
        this.resetTrajectoryRibbon();
        this.wasTrailEmitting = true;
      }

      // Emitter world position, cross-section width profile, and phase shader targets
      let headW = 2.1;
      let tailW = 11.5;
      let emitAlpha = 1.0;
      let targetOpacity = 0.28;
      let targetPulseStrength = 0.14;
      let targetPulseFreq = 18.0;
      let targetPulseSpeed = 6.5;
      let targetDashMode = 0.0;
      let targetBoost = 0.92;

      if (isAscent) {
        this.tmpTrailPos.set(0, activePlumeY - 2.2, 0).applyQuaternion(rocketQuat).add(rocketWorldPos);

        // Smoothly transition from soft sunlit atmospheric contrail (<40 km) to wispy pearlescent space trace (>=40 km)
        const spaceBlend = THREE.MathUtils.smoothstep(altitudeMeters, 32_000, 48_000);
        headW = THREE.MathUtils.lerp(2.1, 1.75, spaceBlend);
        tailW = THREE.MathUtils.lerp(11.5, 6.2, spaceBlend);
        targetOpacity = THREE.MathUtils.lerp(0.28, 0.24, spaceBlend);

        // Warm sunlit white-amber (#fff1d4 -> #e8dfd2) blending to luminous pearlescent silver-gold (#ffedc2 -> #cde0ff)
        this.trailTargetColorHead.setRGB(
          THREE.MathUtils.lerp(1.0, 1.0, spaceBlend),
          THREE.MathUtils.lerp(0.945, 0.93, spaceBlend),
          THREE.MathUtils.lerp(0.83, 0.76, spaceBlend)
        );
        this.trailTargetColorTail.setRGB(
          THREE.MathUtils.lerp(0.91, 0.8, spaceBlend),
          THREE.MathUtils.lerp(0.875, 0.88, spaceBlend),
          THREE.MathUtils.lerp(0.825, 1.0, spaceBlend)
        );

        targetPulseStrength = THREE.MathUtils.lerp(0.14, 0.26, spaceBlend);
        targetPulseFreq = 18.0;
        targetPulseSpeed = 7.0;
        targetDashMode = 0.0;
        targetBoost = THREE.MathUtils.lerp(0.92, 1.08, spaceBlend);

        // Ramp smoothly during engine spool-up and right above the pad
        emitAlpha *= THREE.MathUtils.clamp((throttle - 0.05) / 0.35, 0, 1);
        if (altitudeMeters < 22) {
          emitAlpha *= THREE.MathUtils.clamp((altitudeMeters - 2) / 20, 0, 1);
        }
      } else if (isOrbit) {
        // Anchor behind capsule COM along -velDir so slow capsule roll never wobbles the orbital trace
        const capsuleHalfH = spec.stages[2].heightM * 0.48;
        this.tmpTrailPos.set(0, capsuleHalfH, 0).applyQuaternion(rocketQuat).add(rocketWorldPos);
        this.tmpTrailPos.x -= dirX * 2.1;
        this.tmpTrailPos.y -= dirY * 2.1;

        headW = 0.55;
        tailW = 1.1;
        emitAlpha = 1.0;
        targetOpacity = 0.28;
        this.trailTargetColorHead.setHex(0xd8eeff);
        this.trailTargetColorTail.setHex(0xa8d4ff);
        targetPulseStrength = 0.64;
        targetPulseFreq = 26.0;
        targetPulseSpeed = 7.5;
        targetDashMode = 1.0;
        targetBoost = 1.32;
      } else if (isReentry) {
        const capsuleHalfH = spec.stages[2].heightM * 0.48;
        this.tmpTrailPos.set(0, capsuleHalfH, 0).applyQuaternion(rocketQuat).add(rocketWorldPos);
        this.tmpTrailPos.x -= dirX * 1.9;
        this.tmpTrailPos.y -= dirY * 1.9;

        headW = THREE.MathUtils.lerp(1.1, 2.5, reentryHeat);
        tailW = THREE.MathUtils.lerp(2.8, 6.4, reentryHeat);
        emitAlpha = THREE.MathUtils.lerp(0.38, 1.0, Math.max(0.12, reentryHeat));
        targetOpacity = THREE.MathUtils.lerp(0.2, 0.58, reentryHeat);
        this.trailTargetColorHead.setHex(0xffe8a6);
        this.trailTargetColorTail.setHex(0xff6a18);
        targetPulseStrength = 0.34;
        targetPulseFreq = 20.0;
        targetPulseSpeed = 16.0;
        targetDashMode = 0.0;
        targetBoost = 1.55;
      }

      // 3. Smoothly blend shader uniforms for seamless transitions across flight phases
      const uBlend = Math.min(1, dt * 4.8);
      this.trailFade = Math.min(1, this.trailFade + dt * 3.0);
      this.trailMat.uniforms.uTime.value = timeSec;
      (this.trailMat.uniforms.uColorHead.value as THREE.Color).lerp(this.trailTargetColorHead, uBlend);
      (this.trailMat.uniforms.uColorTail.value as THREE.Color).lerp(this.trailTargetColorTail, uBlend);
      this.trailMat.uniforms.uOpacity.value = THREE.MathUtils.lerp(
        this.trailMat.uniforms.uOpacity.value as number,
        targetOpacity * this.trailFade,
        uBlend
      );
      this.trailMat.uniforms.uPulseStrength.value = THREE.MathUtils.lerp(
        this.trailMat.uniforms.uPulseStrength.value as number,
        targetPulseStrength,
        uBlend
      );
      this.trailMat.uniforms.uPulseFreq.value = THREE.MathUtils.lerp(
        this.trailMat.uniforms.uPulseFreq.value as number,
        targetPulseFreq,
        uBlend
      );
      this.trailMat.uniforms.uPulseSpeed.value = THREE.MathUtils.lerp(
        this.trailMat.uniforms.uPulseSpeed.value as number,
        targetPulseSpeed,
        uBlend
      );
      this.trailMat.uniforms.uDashMode.value = THREE.MathUtils.lerp(
        this.trailMat.uniforms.uDashMode.value as number,
        targetDashMode,
        uBlend
      );
      this.trailMat.uniforms.uAdditiveBoost.value = THREE.MathUtils.lerp(
        this.trailMat.uniforms.uAdditiveBoost.value as number,
        targetBoost,
        uBlend
      );

      // 4. Advect all active ring-buffered spine points backward by (-vx_vis * dt, -vy_vis * dt, 0)
      for (let i = 0; i < this.trailCount; i++) {
        const idx = (this.trailHead + i) % segs;
        this.trailSpineX[idx] -= advX;
        let ny = this.trailSpineY[idx] - advY;
        if (clampPadFloor && ny < floorY) {
          ny = floorY;
        }
        this.trailSpineY[idx] = ny;
      }

      // 5. Fixed-interval sampling into the ring buffer + live head lock (frame-rate independent length!)
      if (this.trailCount === 0) {
        this.trailHead = 0;
        this.trailCount = 1;
        this.trailSampleAccum = 0;
        this.trailSpineX[0] = this.tmpTrailPos.x;
        this.trailSpineY[0] = this.tmpTrailPos.y;
        this.trailSpineZ[0] = this.tmpTrailPos.z;
        this.trailSpineHeadW[0] = headW;
        this.trailSpineTailW[0] = tailW;
        this.trailSpineAlpha[0] = emitAlpha;
      } else {
        this.trailSampleAccum += dt;
        let steps = 0;
        while (this.trailSampleAccum >= this.trailSampleDt && steps < 4) {
          this.trailSampleAccum -= this.trailSampleDt;
          steps++;
          this.trailHead = (this.trailHead - 1 + segs) % segs;
          this.trailSpineX[this.trailHead] = this.tmpTrailPos.x;
          this.trailSpineY[this.trailHead] = this.tmpTrailPos.y;
          this.trailSpineZ[this.trailHead] = this.tmpTrailPos.z;
          this.trailSpineHeadW[this.trailHead] = headW;
          this.trailSpineTailW[this.trailHead] = tailW;
          this.trailSpineAlpha[this.trailHead] = emitAlpha;
          if (this.trailCount < segs) {
            this.trailCount++;
          }
        }
        // Keep newest head vertex glued smoothly to emitter every single frame
        this.trailSpineX[this.trailHead] = this.tmpTrailPos.x;
        this.trailSpineY[this.trailHead] = this.tmpTrailPos.y;
        this.trailSpineZ[this.trailHead] = this.tmpTrailPos.z;
        this.trailSpineHeadW[this.trailHead] = headW;
        this.trailSpineTailW[this.trailHead] = tailW;
        this.trailSpineAlpha[this.trailHead] = emitAlpha;
      }
    }

    if (this.trailCount < 2) {
      this.trailMesh.visible = false;
      return;
    }

    this.trailMesh.visible = true;

    // 6. Rebuild crossed-strip ribbon geometry in-place (zero allocations)
    const lastValid = this.trailCount - 1;
    for (let i = 0; i < segs; i++) {
      const clampedI = i <= lastValid ? i : lastValid;
      const idx = (this.trailHead + clampedI) % segs;
      const px = this.trailSpineX[idx];
      const py = this.trailSpineY[idx];
      const pz = this.trailSpineZ[idx];

      // Spine tangent pointing toward tail
      let tx = -dirX;
      let ty = -dirY;
      let tz = 0;
      if (clampedI < lastValid) {
        const nextIdx = (this.trailHead + clampedI + 1) % segs;
        tx = this.trailSpineX[nextIdx] - px;
        ty = this.trailSpineY[nextIdx] - py;
        tz = this.trailSpineZ[nextIdx] - pz;
      } else if (clampedI > 0) {
        const prevIdx = (this.trailHead + clampedI - 1) % segs;
        tx = px - this.trailSpineX[prevIdx];
        ty = py - this.trailSpineY[prevIdx];
        tz = pz - this.trailSpineZ[prevIdx];
      }
      const tLen = Math.hypot(tx, ty, tz);
      if (tLen > 1e-5) {
        tx /= tLen;
        ty /= tLen;
        tz /= tLen;
      } else {
        tx = -dirX;
        ty = -dirY;
        tz = 0;
      }

      // Basis vector U in XY plane perpendicular to tangent
      let ux = -ty;
      let uy = tx;
      const uLen = Math.hypot(ux, uy);
      if (uLen > 1e-5) {
        ux /= uLen;
        uy /= uLen;
      } else {
        ux = 1;
        uy = 0;
      }

      // Orthogonal basis vector V = T x U (spans Z depth for 360° camera orbit visibility)
      let vx = -tz * uy;
      let vy = tz * ux;
      let vz = tx * uy - ty * ux;
      const vLen = Math.hypot(vx, vy, vz);
      if (vLen > 1e-5) {
        vx /= vLen;
        vy /= vLen;
        vz /= vLen;
      } else {
        vx = 0;
        vy = 0;
        vz = 1;
      }

      const ageFrac = i / (segs - 1);
      const width = THREE.MathUtils.lerp(
        this.trailSpineHeadW[idx],
        this.trailSpineTailW[idx],
        Math.pow(ageFrac, 0.72)
      );
      const hw = width * 0.5;
      const alpha = i <= lastValid ? this.trailSpineAlpha[idx] : 0;

      // Strip A vertices
      const a0 = i * 2;
      const a0p = a0 * 3;
      this.trailPositions[a0p] = px - ux * hw;
      this.trailPositions[a0p + 1] = py - uy * hw;
      this.trailPositions[a0p + 2] = pz;
      this.trailPositions[a0p + 3] = px + ux * hw;
      this.trailPositions[a0p + 4] = py + uy * hw;
      this.trailPositions[a0p + 5] = pz;
      this.trailAlphas[a0] = alpha;
      this.trailAlphas[a0 + 1] = alpha;

      // Strip B vertices
      const b0 = (segs + i) * 2;
      const b0p = b0 * 3;
      this.trailPositions[b0p] = px - vx * hw;
      this.trailPositions[b0p + 1] = py - vy * hw;
      this.trailPositions[b0p + 2] = pz - vz * hw;
      this.trailPositions[b0p + 3] = px + vx * hw;
      this.trailPositions[b0p + 4] = py + vy * hw;
      this.trailPositions[b0p + 5] = pz + vz * hw;
      this.trailAlphas[b0] = alpha;
      this.trailAlphas[b0 + 1] = alpha;
    }

    this.trailGeometry.attributes.position.needsUpdate = true;
    this.trailGeometry.attributes.aAlpha.needsUpdate = true;
  }

  private updateChuteShadowAndWisps(
    dt: number,
    phase: FlightPhase,
    altitudeMeters: number,
    rocketWorldPos: THREE.Vector3,
    rocketQuat: THREE.Quaternion,
    verticalSpeedMps: number | undefined,
    sunDir: THREE.Vector3 | undefined,
    chuteReefFactor: number | undefined,
    chuteMountY: number | undefined
  ): void {
    const reef = THREE.MathUtils.clamp(chuteReefFactor ?? 1, 0, 1);

    // 1. Soft final-approach triple-canopy shadow on ground/water (< 180 m in CHUTE_DESCENT, fading out in LANDED)
    if (phase === 'CHUTE_DESCENT' && altitudeMeters < 180) {
      this.landedShadowAge = 0;
      const altT = THREE.MathUtils.clamp(altitudeMeters / 180, 0, 1);
      const sun =
        sunDir && sunDir.lengthSq() > 1e-6 ? this.tmpSunDir.copy(sunDir).normalize() : this.defaultSunDir;
      const sunHorizLen = Math.hypot(sun.x, sun.z);
      const offsetDist = THREE.MathUtils.clamp(altitudeMeters * 0.048, 0, 7.2);
      const offX = sunHorizLen > 1e-4 ? (-sun.x / sunHorizLen) * offsetDist : 0;
      const offZ = sunHorizLen > 1e-4 ? (-sun.z / sunHorizLen) * offsetDist : 0;

      const scale = THREE.MathUtils.lerp(0.95, 2.1, altT) * THREE.MathUtils.lerp(0.72, 1.0, reef);
      const opacity = 0.58 * Math.pow(1 - altT, 1.35) * THREE.MathUtils.lerp(0.65, 1.0, reef);

      this.tmpTrailDir.set(1, 0, 0).applyQuaternion(rocketQuat);
      this.chuteShadowMesh.rotation.y = Math.atan2(-this.tmpTrailDir.z, this.tmpTrailDir.x) + Math.PI;
      this.chuteShadowMesh.position.set(rocketWorldPos.x + offX, -altitudeMeters + 0.18, rocketWorldPos.z + offZ);
      this.chuteShadowMesh.scale.setScalar(scale);
      this.chuteShadowMat.opacity = opacity;
      this.chuteShadowMesh.visible = opacity > 0.004;
    } else if (phase === 'LANDED') {
      this.landedShadowAge += dt;
      const landedFade = 1 - THREE.MathUtils.smoothstep(this.landedShadowAge, 0.25, 3.6);
      const opacity = 0.58 * landedFade;
      if (opacity > 0.004) {
        const scale = THREE.MathUtils.lerp(0.95, 0.76, 1 - landedFade);
        this.chuteShadowMesh.position.set(rocketWorldPos.x, -altitudeMeters + 0.18, rocketWorldPos.z);
        this.chuteShadowMesh.scale.setScalar(scale);
        this.chuteShadowMat.opacity = opacity;
        this.chuteShadowMesh.visible = true;
      } else {
        this.chuteShadowMesh.visible = false;
        this.chuteShadowMat.opacity = 0;
      }
    } else {
      this.landedShadowAge = 0;
      this.chuteShadowMesh.visible = false;
      this.chuteShadowMat.opacity = 0;
    }

    // 2. Whisper-subtle canopy apex-vent air wisps strictly anchored to the 3 vents (no lines, no cage)
    if (phase === 'CHUTE_DESCENT' && altitudeMeters > 8) {
      const mountY = chuteMountY ?? 4.35;
      const openScale = THREE.MathUtils.lerp(0.56, 1.0, reef);
      const altFade = THREE.MathUtils.clamp((altitudeMeters - 8) / 24, 0, 1);
      const absVy = Math.abs(verticalSpeedMps ?? 20);
      const wispRate = (8.5 + 3.0 * reef) * altFade;
      this.emitAccumChuteWisp += dt * wispRate;
      while (this.emitAccumChuteWisp >= 1) {
        this.emitAccumChuteWisp -= 1;
        const offset = this.chuteApexOffsets[this.chuteApexIndex++ % 3];
        this.tmpPos.set(
          offset.x * openScale + (Math.random() - 0.5) * 0.26,
          mountY + offset.y + (Math.random() - 0.5) * 0.18,
          offset.z * openScale + (Math.random() - 0.5) * 0.26
        );
        this.tmpPos.applyQuaternion(rocketQuat).add(rocketWorldPos);

        const upSpeed = THREE.MathUtils.clamp(absVy * 0.22, 2.8, 7.8) + Math.random() * 1.4;
        this.tmpVel.set(
          (Math.random() - 0.5) * 1.15,
          upSpeed,
          (Math.random() - 0.5) * 1.15
        );
        this.tmpVel.applyQuaternion(rocketQuat);

        this.spawnSmoke(
          this.tmpPos,
          this.tmpVel,
          0.56 + Math.random() * 0.18,
          0.85 + Math.random() * 0.35,
          2.9 + Math.random() * 1.1,
          (0.08 + Math.random() * 0.06) * altFade,
          this.colorAirWisp
        );
      }
    }
  }
}
