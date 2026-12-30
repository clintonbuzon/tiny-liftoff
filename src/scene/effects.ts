import * as THREE from 'three';
import type { FlightPhase } from '../core/stateMachine';
import type { RocketSpec } from '../rockets/types';

interface PooledParticle {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  age: number;
  maxAge: number;
  startScale: number;
  endScale: number;
  color: THREE.Color;
}

/**
 * Pooled GPU-friendly particle & shader effects system (zero per-frame allocations).
 * Covers: cryo-vapor wisps, pad deluge steam, supersonic-to-vacuum exhaust plumes,
 * retro RCS puffs, incandescent re-entry heat shield plasma + sparks, and splashdown spray.
 */
export class FlightEffects {
  public readonly root = new THREE.Group();

  // Volumetric exhaust plume meshes attached directly beneath active engines
  public readonly plumeGroup = new THREE.Group();
  private plumeOuterMesh: THREE.Mesh;
  private plumeCoreMesh: THREE.Mesh;
  private plumeOuterMat: THREE.ShaderMaterial;
  private plumeCoreMat: THREE.ShaderMaterial;

  // Glowing golden-orange re-entry plasma cone wrapping the capsule heat shield
  public readonly reentryGroup = new THREE.Group();
  private reentryMat: THREE.ShaderMaterial;

  // Expanding ocean splashdown water rings
  private splashRingGroup = new THREE.Group();
  private splashRings: Array<{ mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; phase: number }> = [];
  private splashBurstActive = false;

  // Pooled instanced smoke / steam / vapor / splash particles (220 soft spheres)
  private readonly smokeCount = 220;
  private smokeParticles: PooledParticle[] = [];
  private smokeInstanced: THREE.InstancedMesh;
  private smokeCursor = 0;

  // Pooled instanced additive flame / re-entry sparks (140 glowing streaks)
  private readonly sparkCount = 140;
  private sparkParticles: PooledParticle[] = [];
  private sparkInstanced: THREE.InstancedMesh;
  private sparkCursor = 0;

  // Reusable scratch objects (zero per-frame heap allocations!)
  private readonly dummy = new THREE.Object3D();
  private readonly tmpColor = new THREE.Color();
  private readonly colorSteam = new THREE.Color(0xf1f5f9);
  private readonly colorCryo = new THREE.Color(0xdbeafe);
  private readonly colorFlameHot = new THREE.Color(0xfff1b8);
  private readonly colorFlameMid = new THREE.Color(0xff7b1c);
  private readonly colorVacPlume = new THREE.Color(0xc084fc);
  private readonly colorPlasmaSpark = new THREE.Color(0xffa63d);
  private readonly colorSplash = new THREE.Color(0xe0f2fe);

  private emitAccumSmoke = 0;
  private emitAccumSpark = 0;
  private emitAccumCryo = 0;

  constructor() {
    // =========================================================================
    // 1. SUPERSONIC-TO-VACUUM VOLUMETRIC EXHAUST PLUME SHADER
    // =========================================================================
    this.plumeOuterMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: {
        uTime: { value: 0 },
        uIntensity: { value: 0 },
        uVacuum: { value: 0 },
        uColorInner: { value: new THREE.Color(0xfff4cc) },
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
          // Cone apex is at y = 0, expanding downward to y = -1
          float distDown = clamp(-p.y, 0.0, 1.0);
          float expand = 1.0 + distDown * (0.45 + uVacuum * 2.4);
          float flicker = 1.0 + 0.06 * sin(uTime * 48.0 + distDown * 18.0);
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
          float distDown = 1.0 - vUv.y; // 0 at nozzle -> 1 at tail
          float edgeFade = pow(abs(dot(normalize(vNormal), normalize(vViewDir))), 0.85);
          float lengthFade = smoothstep(1.0, 0.08, distDown) * smoothstep(0.0, 0.06, distDown);
          // Subtle mach-diamond pulses along jet
          float diamonds = 0.82 + 0.18 * sin(distDown * 28.0 - uTime * 38.0);
          vec3 col = mix(uColorInner, uColorOuter, smoothstep(0.05, 0.65, distDown));
          float alpha = edgeFade * lengthFade * diamonds * uIntensity * (0.92 - uVacuum * 0.25);
          gl_FragColor = vec4(col * 1.45, alpha);
        }
      `,
    });

    // Open-ended tapered plume cylinder extending from y = 0 down to y = -1
    const outerGeo = new THREE.CylinderGeometry(0.85, 1.55, 1.0, 20, 12, true);
    outerGeo.translate(0, -0.5, 0);
    this.plumeOuterMesh = new THREE.Mesh(outerGeo, this.plumeOuterMat);
    this.plumeGroup.add(this.plumeOuterMesh);

    this.plumeCoreMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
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
          float pulse = 0.88 + 0.12 * sin(distDown * 36.0 - uTime * 52.0);
          float alpha = smoothstep(1.0, 0.0, distDown) * uIntensity * pulse;
          gl_FragColor = vec4(vec3(1.0, 0.97, 0.88) * 1.8, alpha);
        }
      `,
    });
    const coreGeo = new THREE.CylinderGeometry(0.42, 0.18, 0.72, 16, 1, true);
    coreGeo.translate(0, -0.36, 0);
    this.plumeCoreMesh = new THREE.Mesh(coreGeo, this.plumeCoreMat);
    this.plumeGroup.add(this.plumeCoreMesh);
    this.plumeGroup.visible = false;
    this.root.add(this.plumeGroup);

    // =========================================================================
    // 2. INCANDESCENT RE-ENTRY PLASMA BOW-SHOCK SHELL
    // =========================================================================
    this.reentryMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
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
          // vUv.y = 0 at heat shield base -> 1 at upper wake edge
          float shieldHot = smoothstep(0.95, 0.08, vUv.y);
          float rim = pow(1.0 - abs(dot(normalize(vNormal), normalize(vViewDir))), 1.35);
          float shimmer = 0.8 + 0.2 * sin(vUv.x * 26.0 + uTime * 22.0) * cos(vUv.y * 14.0 - uTime * 18.0);
          vec3 hotCore = vec3(1.0, 0.92, 0.55);
          vec3 plasmaOrange = vec3(1.0, 0.36, 0.06);
          vec3 col = mix(plasmaOrange, hotCore, smoothstep(0.55, 0.0, vUv.y));
          float alpha = shieldHot * (0.35 + 0.75 * rim) * shimmer * uHeat;
          gl_FragColor = vec4(col * 1.6, alpha);
        }
      `,
    });

    // Parabolic plasma shock shell wrapping around bottom heat shield and sweeping upward
    const shockPts = [
      new THREE.Vector2(0.01, -0.35),
      new THREE.Vector2(0.95, -0.25),
      new THREE.Vector2(1.75, 0.25),
      new THREE.Vector2(2.05, 1.55),
      new THREE.Vector2(2.25, 3.6),
      new THREE.Vector2(2.45, 5.4),
    ];
    const shockGeo = new THREE.LatheGeometry(shockPts, 28);
    const shockMesh = new THREE.Mesh(shockGeo, this.reentryMat);
    this.reentryGroup.add(shockMesh);
    this.reentryGroup.visible = false;
    this.root.add(this.reentryGroup);

    // =========================================================================
    // 3. SPLASHDOWN WATER-SPRAY RINGS (3 expanding concentric foam rings)
    // =========================================================================
    const ringGeo = new THREE.RingGeometry(0.85, 1.15, 32);
    ringGeo.rotateX(-Math.PI / 2);
    for (let i = 0; i < 3; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xe0f2fe,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(ringGeo, mat);
      mesh.position.y = -0.28;
      this.splashRingGroup.add(mesh);
      this.splashRings.push({ mesh, mat, phase: i / 3 });
    }
    this.splashRingGroup.visible = false;
    this.root.add(this.splashRingGroup);

    // =========================================================================
    // 4. POOLED INSTANCED SMOKE / STEAM / SPLASH PARTICLES
    // =========================================================================
    const smokeGeo = new THREE.IcosahedronGeometry(1, 1);
    const smokeMat = new THREE.MeshLambertMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    });
    this.smokeInstanced = new THREE.InstancedMesh(smokeGeo, smokeMat, this.smokeCount);
    this.smokeInstanced.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.smokeInstanced.frustumCulled = false;

    for (let i = 0; i < this.smokeCount; i++) {
      this.smokeParticles.push({
        active: false,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        age: 0,
        maxAge: 1,
        startScale: 1,
        endScale: 2,
        color: new THREE.Color(0xffffff),
      });
      this.dummy.scale.setScalar(0);
      this.dummy.updateMatrix();
      this.smokeInstanced.setMatrixAt(i, this.dummy.matrix);
      this.smokeInstanced.setColorAt(i, this.colorSteam);
    }
    this.root.add(this.smokeInstanced);

    // =========================================================================
    // 5. POOLED INSTANCED GLOWING EXHAUST / RE-ENTRY SPARKS
    // =========================================================================
    const sparkGeo = new THREE.OctahedronGeometry(0.45, 0);
    const sparkMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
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
    startScale: number,
    endScale: number,
    color: THREE.Color
  ): void {
    const p = this.smokeParticles[this.smokeCursor];
    this.smokeCursor = (this.smokeCursor + 1) % this.smokeCount;
    p.active = true;
    p.pos.copy(pos);
    p.vel.copy(vel);
    p.age = 0;
    p.maxAge = maxAge;
    p.startScale = startScale;
    p.endScale = endScale;
    p.color.copy(color);
  }

  private spawnSpark(
    pos: THREE.Vector3,
    vel: THREE.Vector3,
    maxAge: number,
    startScale: number,
    endScale: number,
    color: THREE.Color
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
    p.color.copy(color);
  }

  public triggerStageSepFlash(yPos: number): void {
    const pos = new THREE.Vector3();
    const vel = new THREE.Vector3();
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      const spd = 4 + Math.random() * 5;
      pos.set(Math.cos(a) * 1.5, yPos, Math.sin(a) * 1.5);
      vel.set(Math.cos(a) * spd, (Math.random() - 0.5) * 3, Math.sin(a) * spd);
      this.spawnSmoke(pos, vel, 0.75 + Math.random() * 0.45, 0.45, 1.85, this.colorCryo);
    }
    for (let i = 0; i < 16; i++) {
      const a = Math.random() * Math.PI * 2;
      pos.set(Math.cos(a) * 1.5, yPos, Math.sin(a) * 1.5);
      vel.set(Math.cos(a) * 9, (Math.random() - 0.5) * 4, Math.sin(a) * 9);
      this.spawnSpark(pos, vel, 0.35 + Math.random() * 0.25, 0.55, 0.05, this.colorFlameHot);
    }
  }

  public triggerSplashdownBurst(): void {
    this.splashBurstActive = true;
    const pos = new THREE.Vector3();
    const vel = new THREE.Vector3();
    for (let i = 0; i < 36; i++) {
      const a = (i / 36) * Math.PI * 2 + Math.random() * 0.2;
      const spd = 3.5 + Math.random() * 5.5;
      pos.set(Math.cos(a) * 1.4, -0.2, Math.sin(a) * 1.4);
      vel.set(Math.cos(a) * spd, 4.5 + Math.random() * 5.5, Math.sin(a) * spd);
      this.spawnSmoke(pos, vel, 0.9 + Math.random() * 0.6, 0.45, 1.4, this.colorSplash);
    }
  }

  public reset(): void {
    this.splashBurstActive = false;
    this.splashRingGroup.visible = false;
    this.plumeGroup.visible = false;
    this.reentryGroup.visible = false;
    for (let i = 0; i < this.smokeCount; i++) {
      this.smokeParticles[i].active = false;
      this.dummy.scale.setScalar(0);
      this.dummy.updateMatrix();
      this.smokeInstanced.setMatrixAt(i, this.dummy.matrix);
    }
    this.smokeInstanced.instanceMatrix.needsUpdate = true;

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
      spec: RocketSpec;
    }
  ): void {
    const { phase, throttle, altitudeMeters, reentryHeat, retroBurstActive, activePlumeY, isStage2 } = params;
    const vacuumFactor = THREE.MathUtils.clamp((altitudeMeters - 16_000) / 52_000, 0, 1);

    // 1. Update volumetric supersonic -> vacuum exhaust plume
    const showPlume = throttle > 0.02 && (phase === 'COUNTDOWN' || phase === 'STAGE1_ASCENT' || phase === 'STAGE2_ASCENT');
    this.plumeGroup.visible = showPlume;
    if (showPlume) {
      this.plumeGroup.position.set(0, activePlumeY, 0);
      const length = isStage2
        ? THREE.MathUtils.lerp(9.5, 17.0, vacuumFactor) * throttle
        : THREE.MathUtils.lerp(13.5, 22.0, vacuumFactor) * throttle;
      const width = isStage2 ? 1.15 : 1.55;
      this.plumeGroup.scale.set(width, length, width);

      this.plumeOuterMat.uniforms.uTime.value = timeSec;
      this.plumeOuterMat.uniforms.uIntensity.value = throttle;
      this.plumeOuterMat.uniforms.uVacuum.value = vacuumFactor;

      // Stage 1 kerolox gold-orange vs Stage 2 hydrolox violet-amber vacuum glow!
      if (isStage2) {
        this.plumeOuterMat.uniforms.uColorInner.value.setHex(0xffe6cc);
        this.plumeOuterMat.uniforms.uColorOuter.value.setHex(0xa855f7);
      } else {
        this.plumeOuterMat.uniforms.uColorInner.value.setHex(0xfff4c2);
        this.plumeOuterMat.uniforms.uColorOuter.value.setHex(0xff6b1a);
      }

      this.plumeCoreMat.uniforms.uTime.value = timeSec;
      this.plumeCoreMat.uniforms.uIntensity.value = throttle * (isStage2 ? 0.8 : 1.0);
    }

    // 2. Update glowing golden-orange re-entry plasma cone
    this.reentryGroup.visible = reentryHeat > 0.02;
    if (this.reentryGroup.visible) {
      this.reentryGroup.position.set(0, 0, 0);
      this.reentryMat.uniforms.uTime.value = timeSec;
      this.reentryMat.uniforms.uHeat.value = reentryHeat;
    }

    // 3. Emit pad cryo-vapor wisps on PAD_IDLE & early COUNTDOWN
    const pos = new THREE.Vector3();
    const vel = new THREE.Vector3();
    if (phase === 'PAD_IDLE' || phase === 'COUNTDOWN') {
      this.emitAccumCryo += dt * 7;
      while (this.emitAccumCryo >= 1) {
        this.emitAccumCryo -= 1;
        pos.set(1.75, 11 + Math.random() * 6, (Math.random() - 0.5) * 0.6);
        vel.set(1.4 + Math.random() * 1.1, 0.5 + Math.random() * 0.6, (Math.random() - 0.5) * 0.8);
        this.spawnSmoke(pos, vel, 1.8 + Math.random() * 0.9, 0.35, 1.85, this.colorCryo);
      }
    }

    // 4. Emit billowing deluge steam & fiery exhaust particles!
    if (showPlume) {
      // Intense white pad deluge steam billowing sideways out of flame trench below 75m!
      if (altitudeMeters < 75) {
        const padFactor = 1 - altitudeMeters / 75;
        this.emitAccumSmoke += dt * (75 * throttle * padFactor);
        while (this.emitAccumSmoke >= 1) {
          this.emitAccumSmoke -= 1;
          const a = Math.random() * Math.PI * 2;
          const outSpeed = 7 + Math.random() * 14;
          pos.set(Math.cos(a) * 1.5, -altitudeMeters + 0.2, Math.sin(a) * 1.5);
          vel.set(Math.cos(a) * outSpeed, 1.8 + Math.random() * 4.5, Math.sin(a) * outSpeed);
          this.spawnSmoke(pos, vel, 1.3 + Math.random() * 0.9, 1.1, 4.4, this.colorSteam);
        }
      } else if (!isStage2 && altitudeMeters < 22_000) {
        // High-altitude contrail/exhaust smoke puff behind Stage 1
        this.emitAccumSmoke += dt * (36 * throttle);
        while (this.emitAccumSmoke >= 1) {
          this.emitAccumSmoke -= 1;
          pos.set((Math.random() - 0.5) * 1.6, activePlumeY - 3.5, (Math.random() - 0.5) * 1.6);
          vel.set((Math.random() - 0.5) * 4, -26 - Math.random() * 16, (Math.random() - 0.5) * 4);
          this.spawnSmoke(pos, vel, 0.8 + Math.random() * 0.5, 0.9, 3.2, this.colorSteam);
        }
      }

      // Bright glowing exhaust sparks streaking downward
      this.emitAccumSpark += dt * (isStage2 ? 32 : 55) * throttle;
      while (this.emitAccumSpark >= 1) {
        this.emitAccumSpark -= 1;
        const spread = isStage2 ? 1.4 : 1.15;
        pos.set((Math.random() - 0.5) * spread, activePlumeY - 0.5, (Math.random() - 0.5) * spread);
        vel.set((Math.random() - 0.5) * 5, -24 - Math.random() * 20, (Math.random() - 0.5) * 5);
        this.spawnSpark(
          pos,
          vel,
          0.32 + Math.random() * 0.22,
          isStage2 ? 0.65 : 0.85,
          0.08,
          isStage2 ? this.colorVacPlume : Math.random() > 0.4 ? this.colorFlameHot : this.colorFlameMid
        );
      }
    }

    // 5. Emit crisp white RCS retro-thruster puffs on LAND tap
    if (retroBurstActive) {
      this.emitAccumSmoke += dt * 32;
      while (this.emitAccumSmoke >= 1) {
        this.emitAccumSmoke -= 1;
        const a = Math.floor(Math.random() * 4) * (Math.PI / 2);
        pos.set(Math.cos(a) * 1.5, 1.2, Math.sin(a) * 1.5);
        vel.set(Math.cos(a) * 6.5, 2.5, Math.sin(a) * 6.5);
        this.spawnSmoke(pos, vel, 0.55, 0.22, 0.95, this.colorCryo);
      }
    }

    // 6. Emit trailing glowing orange re-entry plasma sparks streaking UP past the capsule!
    if (reentryHeat > 0.08) {
      this.emitAccumSpark += dt * (75 * reentryHeat);
      while (this.emitAccumSpark >= 1) {
        this.emitAccumSpark -= 1;
        const a = Math.random() * Math.PI * 2;
        const r = 1.4 + Math.random() * 0.6;
        pos.set(Math.cos(a) * r, 0.1 + Math.random() * 0.5, Math.sin(a) * r);
        vel.set(Math.cos(a) * (1.8 + Math.random() * 2.4), 16 + Math.random() * 14, Math.sin(a) * (1.8 + Math.random() * 2.4));
        this.spawnSpark(
          pos,
          vel,
          0.42 + Math.random() * 0.35,
          0.52,
          0.06,
          Math.random() > 0.3 ? this.colorPlasmaSpark : this.colorFlameHot
        );
      }
    }

    // 7. Animate expanding splashdown water rings while bobbing in ocean
    if (phase === 'LANDED' && this.splashBurstActive) {
      this.splashRingGroup.visible = true;
      for (const ring of this.splashRings) {
        ring.phase = (ring.phase + dt * 0.42) % 1;
        const s = 1.5 + ring.phase * 7.8;
        ring.mesh.scale.set(s, 1, s);
        ring.mat.opacity = Math.sin(ring.phase * Math.PI) * 0.62;
      }
    } else {
      this.splashRingGroup.visible = false;
    }

    // 8. Integrate pooled smoke instances
    for (let i = 0; i < this.smokeCount; i++) {
      const p = this.smokeParticles[i];
      if (!p.active) continue;
      p.age += dt;
      if (p.age >= p.maxAge) {
        p.active = false;
        this.dummy.scale.setScalar(0);
        this.dummy.updateMatrix();
        this.smokeInstanced.setMatrixAt(i, this.dummy.matrix);
        continue;
      }
      p.pos.addScaledVector(p.vel, dt);
      // Gentle buoyancy/drag damping
      p.vel.multiplyScalar(Math.max(0, 1 - dt * 1.15));
      if (phase === 'LANDED') {
        p.vel.y -= 9.8 * dt; // splash droplets arc nicely back into ocean
      }

      const t = p.age / p.maxAge;
      const fadeScale = t < 0.7 ? THREE.MathUtils.lerp(p.startScale, p.endScale, t / 0.7) : THREE.MathUtils.lerp(p.endScale, 0.01, (t - 0.7) / 0.3);
      this.dummy.position.copy(p.pos);
      this.dummy.rotation.set(t * 2, t * 1.5, 0);
      this.dummy.scale.setScalar(Math.max(0.001, fadeScale));
      this.dummy.updateMatrix();
      this.smokeInstanced.setMatrixAt(i, this.dummy.matrix);
      this.smokeInstanced.setColorAt(i, p.color);
    }
    this.smokeInstanced.instanceMatrix.needsUpdate = true;
    if (this.smokeInstanced.instanceColor) {
      this.smokeInstanced.instanceColor.needsUpdate = true;
    }

    // 9. Integrate pooled spark instances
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
      const t = p.age / p.maxAge;
      const s = THREE.MathUtils.lerp(p.startScale, p.endScale, t);
      this.dummy.position.copy(p.pos);
      this.dummy.rotation.set(0, 0, 0);
      this.dummy.scale.set(s * 0.55, s * 2.2, s * 0.55); // elongated streaking spark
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
