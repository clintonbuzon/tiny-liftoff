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

  private readonly smokeCount = 280;
  private smokeParticles: PooledSmokeSprite[] = [];
  private smokePositions: Float32Array;
  private smokeSizes: Float32Array;
  private smokeOpacities: Float32Array;
  private smokeRotations: Float32Array;
  private smokeColors: Float32Array;
  private smokeGeometry: THREE.BufferGeometry;
  private smokePoints: THREE.Points;
  private smokeCursor = 0;

  private readonly sparkCount = 140;
  private sparkParticles: PooledSpark[] = [];
  private sparkInstanced: THREE.InstancedMesh;
  private sparkCursor = 0;

  private readonly dummy = new THREE.Object3D();
  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpVel = new THREE.Vector3();
  private readonly tmpColor = new THREE.Color();
  private readonly tmpAxis = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly upVec = new THREE.Vector3(0, 1, 0);

  private readonly colorCryoGolden = new THREE.Color(0xf2e9dc);
  private readonly colorDelugeSteam = new THREE.Color(0xf2e8da);
  private readonly colorFlameHot = new THREE.Color(0xfff4cc);
  private readonly colorFlameMid = new THREE.Color(0xff7b24);
  private readonly colorVacPlume = new THREE.Color(0xc48ff2);
  private readonly colorPlasmaSpark = new THREE.Color(0xff9e3b);
  private readonly colorSplashMist = new THREE.Color(0xdce6ec);
  private readonly colorSplashWhite = new THREE.Color(0xf4f9fc);
  private readonly colorLandDustWarm = new THREE.Color(0xc9a87c);
  private readonly colorLandDustDark = new THREE.Color(0xa6845c);
  private readonly colorRetroDust = new THREE.Color(0xe8d4b2);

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
        uniform vec3 uColorInner;
        uniform vec3 uColorOuter;
        void main() {
          float distDown = 1.0 - vUv.y;
          float viewFactor = mix(0.48, 1.0, pow(abs(dot(normalize(vNormal), normalize(vViewDir))), 0.65));
          float lengthFade = smoothstep(1.0, 0.06, distDown) * smoothstep(0.0, 0.03, distDown);
          float diamonds = 0.86 + 0.14 * sin(distDown * 26.0 - uTime * 36.0);
          vec3 col = mix(uColorInner, uColorOuter, smoothstep(0.04, 0.62, distDown));
          float alpha = viewFactor * lengthFade * diamonds * uIntensity * (0.94 - uVacuum * 0.16);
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
        uniform vec3 uColorMid;
        void main() {
          float distDown = 1.0 - vUv.y;
          float mach = 0.88 + 0.12 * sin(distDown * 32.0 - uTime * 48.0);
          float fade = smoothstep(1.0, 0.08, distDown);
          vec3 col = mix(vec3(1.0, 0.96, 0.82), uColorMid, smoothstep(0.08, 0.72, distDown));
          gl_FragColor = vec4(col * 1.75, fade * mach * uIntensity * 0.95);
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
        void main() {
          float distDown = 1.0 - vUv.y;
          float pulse = 0.9 + 0.1 * sin(distDown * 34.0 - uTime * 54.0);
          float alpha = smoothstep(1.0, 0.0, distDown) * uIntensity * pulse;
          gl_FragColor = vec4(vec3(1.0, 0.98, 0.9) * 2.0, alpha);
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
    const ringGeo = new THREE.RingGeometry(0.82, 1.18, 40);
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
    } = params;
    const vacuumFactor = THREE.MathUtils.clamp((altitudeMeters - 22_000) / 55_000, 0, 1);

    // 1. Multi-layer volumetric rocket fire (attached in rocket local frame so it tilts sideways seamlessly!)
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

      if (isStage2) {
        this.plumeOuterMat.uniforms.uColorInner.value.setHex(0xfff0dc);
        this.plumeOuterMat.uniforms.uColorOuter.value.setHex(0xb27af0);
        this.plumeMidMat.uniforms.uColorMid.value.setHex(0xd8a8ff);
        this.nozzleFlareMat.color.setHex(0xf3d4ff);
      } else {
        this.plumeOuterMat.uniforms.uColorInner.value.setHex(0xfff4cc);
        this.plumeOuterMat.uniforms.uColorOuter.value.setHex(0xff6b1a);
        this.plumeMidMat.uniforms.uColorMid.value.setHex(0xff9b36);
        this.nozzleFlareMat.color.setHex(0xffd088);
      }

      this.plumeCoreMat.uniforms.uTime.value = timeSec;
      this.plumeCoreMat.uniforms.uIntensity.value = throttle;

      const flareScale = (isStage2 ? 5.2 : 6.8) * (0.94 + 0.06 * Math.sin(timeSec * 52));
      this.nozzleFlareSprite.scale.set(flareScale / width, flareScale / Math.max(1, length), 1);
      this.nozzleFlareMat.opacity = 0.94 * throttle;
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
      this.emitAccumCryo += dt * 18;
      while (this.emitAccumCryo >= 1) {
        this.emitAccumCryo -= 1;
        this.tmpPos.set(1.68, 13.5 + (Math.random() - 0.5) * 1.4, (Math.random() - 0.5) * 0.45);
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
        this.spawnSpark(
          this.tmpPos,
          this.tmpVel,
          0.36 + Math.random() * 0.24,
          isStage2 ? 0.72 : 0.92,
          0.08,
          isStage2 ? this.colorVacPlume : Math.random() > 0.35 ? this.colorFlameHot : this.colorFlameMid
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
}
