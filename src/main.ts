import * as THREE from 'three';
import './styles.css';
import { ProceduralAudio } from './core/audio';
import { FlightPhysics } from './core/physics';
import { FlightStateMachine, type FlightSnapshot } from './core/stateMachine';
import { ROCKET_REGISTRY, getDefaultRocket, getRocketById } from './rockets/registry';
import type { RocketBuildResult, RocketSpec } from './rockets/types';
import { CameraRig } from './scene/cameraRig';
import { FlightEffects } from './scene/effects';
import { SpaceEnvironment } from './scene/environment';
import { SHARED_SUN_DIRECTION, Studio } from './scene/studio';
import { Hud } from './ui/hud';

declare global {
  interface Window {
    __TINY_LIFTOFF__?: {
      getSnapshot: () => FlightSnapshot;
      triggerPrimary: () => boolean;
      selectRocket: (id: string) => void;
      getCameraAngles: () => { azimuth: number; polar: number; distance: number };
      getRocketName: () => string;
    };
  }
}

class TinyLiftoffApp {
  private spec: RocketSpec;
  private studio: Studio;
  private cameraRig: CameraRig;
  private environment: SpaceEnvironment;
  private effects: FlightEffects;
  private fsm: FlightStateMachine;
  private physics: FlightPhysics;
  private audio: ProceduralAudio;
  private hud: Hud;

  private rocketBuild!: RocketBuildResult;
  private activeRocketGroup = new THREE.Group();
  private detachedWorldGroup = new THREE.Group();
  private detachedStage1Wrapper = new THREE.Group();
  private detachedStage2Wrapper = new THREE.Group();
  private detachedNoseWrapper = new THREE.Group();

  private clock = new THREE.Clock();
  private elapsedTotal = 0;
  private padTapBoopTimer = 0;

  // Dramatic staging clamp latch angles & detached booster RCS timer
  private stage1ClampOpen = 0;
  private stage2ClampOpen = 0;
  private stage1SepActive = false;
  private stage2SepActive = false;
  private boosterRcsTimer = 0;

  // Real damped-harmonic pendulum & gust physics for dynamic parachute descent
  private chuteSwayX = 0;
  private chuteSwayZ = 0;
  private chuteSwayVelX = 0;
  private chuteSwayVelZ = 0;
  private chuteSpinYaw = 0;
  private chuteDisreefRecoil = 0;

  // Landing surface & touchdown animation state
  private landingSurface: 'water' | 'land' = 'water';
  private landingSurfaceLocked = false;
  private impactElapsed = 0;
  private landingRetroFired = false;

  // Subtle recovery beacon LED mounted on Stage 3 parachute bay rim (visible once LANDED)
  private recoveryBeaconGroup = new THREE.Group();
  private recoveryBeaconMat!: THREE.MeshStandardMaterial;
  private recoveryBeaconHalo!: THREE.Mesh;
  private recoveryBeaconHaloMat!: THREE.MeshBasicMaterial;

  // Scratch vectors to avoid per-frame allocations
  private readonly tmpComOffset = new THREE.Vector3();

  // Tap-to-boop raycaster on pad
  private raycaster = new THREE.Raycaster();
  private pointerDownPos = new THREE.Vector2();
  private pointerDownTime = 0;

  constructor(canvas: HTMLCanvasElement, hudRoot: HTMLElement) {
    this.spec = getDefaultRocket();
    this.studio = new Studio(canvas);
    this.cameraRig = new CameraRig(this.studio.camera, canvas);
    this.environment = new SpaceEnvironment();
    // Apply GPU's max supported anisotropic filtering (up to 16x) to 8K Earth & pad textures
    this.environment.setMaxAnisotropy(this.studio.getMaxAnisotropy());
    this.effects = new FlightEffects();
    this.fsm = new FlightStateMachine(this.spec);
    this.physics = new FlightPhysics(this.spec);
    this.audio = new ProceduralAudio();

    this.studio.scene.add(this.environment.root);
    this.studio.scene.add(this.activeRocketGroup);
    this.studio.scene.add(this.detachedWorldGroup);
    this.studio.scene.add(this.effects.root);

    this.detachedWorldGroup.add(this.detachedStage1Wrapper);
    this.detachedWorldGroup.add(this.detachedStage2Wrapper);
    this.detachedWorldGroup.add(this.detachedNoseWrapper);

    this.buildAndMountRocket();

    this.hud = new Hud(hudRoot, {
      onPrimaryAction: () => {
        this.audio.unlock();
        this.fsm.triggerPrimaryAction();
      },
      onToggleMute: () => {
        this.audio.unlock();
        const muted = this.audio.toggleMute();
        this.hud.setMuted(muted);
      },
      onSelectRocket: (id: string) => {
        this.audio.unlock();
        this.selectRocket(id);
      },
    });
    this.hud.setRocketOptions(
      ROCKET_REGISTRY.map((r) => ({ id: r.id, name: r.name, icon: r.icon })),
      this.spec.id
    );

    canvas.addEventListener('pointerdown', (e) => {
      this.audio.unlock();
      this.pointerDownPos.set(e.clientX, e.clientY);
      this.pointerDownTime = performance.now();
    });

    canvas.addEventListener('pointerup', (e) => {
      if (this.fsm.getPhase() !== 'PAD_IDLE') return;
      const dtMs = performance.now() - this.pointerDownTime;
      const dist = Math.hypot(e.clientX - this.pointerDownPos.x, e.clientY - this.pointerDownPos.y);
      if (dtMs < 240 && dist < 12) {
        this.tryRocketTapBoop(e.clientX, e.clientY);
      }
    });

    window.__TINY_LIFTOFF__ = {
      getSnapshot: () => this.fsm.getSnapshot(),
      triggerPrimary: () => {
        this.audio.unlock();
        return this.fsm.triggerPrimaryAction();
      },
      selectRocket: (id: string) => {
        this.audio.unlock();
        this.selectRocket(id);
      },
      getCameraAngles: () => ({
        azimuth: this.cameraRig.controls.getAzimuthalAngle(),
        polar: this.cameraRig.controls.getPolarAngle(),
        distance: this.cameraRig.controls.getDistance(),
      }),
      getRocketName: () => this.spec.name,
    };
  }

  public selectRocket(id: string): void {
    if (this.fsm.getPhase() !== 'PAD_IDLE') return;
    const nextSpec = getRocketById(id);
    if (nextSpec.id === this.spec.id) return;

    this.spec = nextSpec;
    this.fsm.setSpec(nextSpec);
    this.physics.setSpec(nextSpec);
    this.physics.reset();
    this.effects.reset();
    this.buildAndMountRocket();
    this.hud.setActiveRocket(nextSpec.id);
    this.audio.playRocketTapBoop();
    this.padTapBoopTimer = 0.36;
  }

  private buildAndMountRocket(): void {
    this.rocketBuild = this.spec.buildMeshes();

    // Subtle aerospace recovery strobe LED mounted on Stage 3 parachute bay rim
    this.recoveryBeaconGroup.clear();
    this.recoveryBeaconMat = new THREE.MeshStandardMaterial({
      color: 0xff5a2a,
      emissive: new THREE.Color(0xff4214),
      emissiveIntensity: 0,
      roughness: 0.22,
      metalness: 0.12,
    });
    const ledSphere = new THREE.Mesh(new THREE.SphereGeometry(0.085, 16, 12), this.recoveryBeaconMat);
    this.recoveryBeaconGroup.add(ledSphere);

    this.recoveryBeaconHaloMat = new THREE.MeshBasicMaterial({
      color: 0xff6e38,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    });
    this.recoveryBeaconHalo = new THREE.Mesh(
      new THREE.SphereGeometry(0.19, 16, 12),
      this.recoveryBeaconHaloMat
    );
    this.recoveryBeaconGroup.add(this.recoveryBeaconHalo);
    const bp = this.rocketBuild.handles?.beaconPos;
    this.recoveryBeaconGroup.position.set(bp?.x ?? 0.54, bp?.y ?? 4.46, bp?.z ?? 0);
    this.recoveryBeaconGroup.visible = false;
    this.rocketBuild.stage3.add(this.recoveryBeaconGroup);

    this.stackFullRocketOnPad();
  }

  private stackFullRocketOnPad(): void {
    const [s1, s2] = this.spec.stages;

    this.detachedStage1Wrapper.clear();
    this.detachedStage2Wrapper.clear();
    this.detachedNoseWrapper.clear();
    this.detachedStage1Wrapper.visible = false;
    this.detachedStage2Wrapper.visible = false;
    this.detachedNoseWrapper.visible = false;

    this.activeRocketGroup.clear();
    this.activeRocketGroup.position.set(0, 0, 0);
    this.activeRocketGroup.rotation.set(0, 0, 0);

    this.rocketBuild.stage1.position.set(0, 0, 0);
    this.rocketBuild.stage1.rotation.set(0, 0, 0);
    this.rocketBuild.stage2.position.set(0, s1.heightM, 0);
    this.rocketBuild.stage2.rotation.set(0, 0, 0);
    this.rocketBuild.stage3.position.set(0, s1.heightM + s2.heightM, 0);
    this.rocketBuild.stage3.rotation.set(0, 0, 0);

    this.activeRocketGroup.add(this.rocketBuild.stage1);
    this.activeRocketGroup.add(this.rocketBuild.stage2);
    this.activeRocketGroup.add(this.rocketBuild.stage3);

    // Mount fire plume & re-entry plasma directly onto activeRocketGroup so they tilt seamlessly!
    this.activeRocketGroup.add(this.effects.plumeGroup);
    this.activeRocketGroup.add(this.effects.reentryGroup);

    // Reset articulated separation clamp latches to closed position
    this.stage1ClampOpen = 0;
    this.stage2ClampOpen = 0;
    this.stage1SepActive = false;
    this.stage2SepActive = false;
    this.boosterRcsTimer = 0;
    for (const clamp of this.rocketBuild.handles?.stage1Clamps ?? []) {
      clamp.rotation.z = 0;
    }
    for (const clamp of this.rocketBuild.handles?.stage2Clamps ?? []) {
      clamp.rotation.z = 0;
    }

    const noseCap = this.rocketBuild.handles?.noseCap;
    const noseCapY = this.rocketBuild.handles?.noseCapY ?? 4.3;
    if (noseCap) {
      noseCap.position.set(0, noseCapY, 0);
      noseCap.rotation.set(0, 0, 0);
      noseCap.visible = true;
      this.rocketBuild.stage3.add(noseCap);
    }

    const chuteMountY = this.rocketBuild.handles?.chuteMountY ?? 4.35;
    this.rocketBuild.parachutes.position.set(0, chuteMountY, 0);
    this.rocketBuild.parachutes.rotation.set(0, 0, 0);
    this.rocketBuild.parachutes.scale.setScalar(0.001);
    this.rocketBuild.parachutes.visible = false;
    this.rocketBuild.stage3.add(this.rocketBuild.parachutes);

    // Reset individual parachute canopies & pendulum state
    this.chuteSwayX = 0;
    this.chuteSwayZ = 0;
    this.chuteSwayVelX = 0;
    this.chuteSwayVelZ = 0;
    this.chuteSpinYaw = 0;
    this.chuteDisreefRecoil = 0;
    for (const canopy of this.rocketBuild.handles?.chuteCanopies ?? []) {
      canopy.scale.set(1, 1, 1);
      canopy.rotation.set(0, 0, -0.34);
    }

    this.recoveryBeaconGroup.visible = false;
    this.recoveryBeaconMat.emissiveIntensity = 0;
    this.recoveryBeaconHaloMat.opacity = 0;

    for (const mat of this.rocketBuild.handles?.stage1NozzleGlow ?? []) {
      mat.emissiveIntensity = 0;
    }
    for (const mat of this.rocketBuild.handles?.stage2NozzleGlow ?? []) {
      mat.emissiveIntensity = 0;
    }
  }

  private tryRocketTapBoop(clientX: number, clientY: number): void {
    const ndcX = (clientX / window.innerWidth) * 2 - 1;
    const ndcY = -(clientY / window.innerHeight) * 2 + 1;
    this.raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), this.studio.camera);
    const hits = this.raycaster.intersectObject(this.activeRocketGroup, true);
    if (hits.length > 0) {
      this.padTapBoopTimer = 0.45;
      this.audio.playRocketTapBoop();
    }
  }

  private determineLandingSurface(): void {
    if (this.landingSurfaceLocked) return;
    this.landingSurfaceLocked = true;
    this.landingSurface = this.environment.isLandBeneath(this.physics.getDownrangeMeters())
      ? 'land'
      : 'water';
    this.environment.setLandingSurface(this.landingSurface);
  }

  private handleFlightEvents(): void {
    const events = this.fsm.drainEvents();
    const [s1, s2, s3] = this.spec.stages;
    const currentQuat = this.activeRocketGroup.quaternion.clone();

    for (const ev of events) {
      switch (ev.type) {
        case 'COUNTDOWN_TICK':
          this.audio.playCountdownBeep(ev.countdownNumber ?? 3);
          break;

        case 'LIFTOFF':
          this.audio.playLiftoffHorn();
          break;

        case 'STAGE1_SEPARATED': {
          this.stage1SepActive = true;
          this.boosterRcsTimer = 0;
          this.audio.playStageSeparation();
          this.activeRocketGroup.remove(this.rocketBuild.stage1);
          this.rocketBuild.stage1.position.set(0, -s1.heightM / 2, 0);
          this.rocketBuild.stage1.rotation.set(0, 0, 0);
          this.detachedStage1Wrapper.clear();
          this.detachedStage1Wrapper.add(this.rocketBuild.stage1);
          this.detachedStage1Wrapper.visible = true;

          // Rebase Stage 2 + Stage 3 cleanly to y = 0 on activeRocketGroup
          this.rocketBuild.stage2.position.set(0, 0, 0);
          this.rocketBuild.stage3.position.set(0, s2.heightM, 0);

          // Align activeRocketGroup.position to new COM pivot so radial staging jets sit right on the seam
          const newCenterY = (s2.heightM + s3.heightM) * 0.5;
          this.tmpComOffset.set(0, newCenterY, 0).applyQuaternion(currentQuat);
          this.activeRocketGroup.position.set(
            -this.tmpComOffset.x,
            newCenterY - this.tmpComOffset.y,
            -this.tmpComOffset.z
          );

          this.physics.spawnDetachedStage(
            'stage1',
            -s1.heightM / 2,
            s1.heightM,
            s1.radiusM,
            false,
            currentQuat
          );
          this.effects.triggerStageSepBurst(this.activeRocketGroup.position, currentQuat, false);
          break;
        }

        case 'STAGE2_IGNITER_FLASH':
          this.audio.playStage2IgniterWhoosh();
          this.effects.triggerStage2IgniterFlash(this.activeRocketGroup.position, currentQuat);
          break;

        case 'STAGE2_SEPARATED': {
          this.stage2SepActive = true;
          this.audio.playStageSeparation();
          this.activeRocketGroup.remove(this.rocketBuild.stage2);
          this.rocketBuild.stage2.position.set(0, -s2.heightM / 2, 0);
          this.rocketBuild.stage2.rotation.set(0, 0, 0);
          this.detachedStage2Wrapper.clear();
          this.detachedStage2Wrapper.add(this.rocketBuild.stage2);
          this.detachedStage2Wrapper.visible = true;

          // Rebase Stage 3 capsule cleanly to y = 0
          this.rocketBuild.stage3.position.set(0, 0, 0);

          const newCenterY = s3.heightM * 0.48;
          this.tmpComOffset.set(0, newCenterY, 0).applyQuaternion(currentQuat);
          this.activeRocketGroup.position.set(
            -this.tmpComOffset.x,
            newCenterY - this.tmpComOffset.y,
            -this.tmpComOffset.z
          );

          this.physics.spawnDetachedStage(
            'stage2',
            -s2.heightM / 2,
            s2.heightM,
            s2.radiusM,
            true,
            currentQuat
          );
          this.effects.triggerStageSepBurst(this.activeRocketGroup.position, currentQuat, true);
          break;
        }

        case 'ORBIT_REACHED':
          this.audio.playOrbitChime();
          break;

        case 'RETRO_BURN':
          this.audio.playRetroBurst();
          break;

        case 'CHUTES_DEPLOYED': {
          this.determineLandingSurface();
          this.audio.playParachuteSnap();
          // Give initial wind-catch sway impulse when canopies pop out
          this.chuteSwayVelZ = 0.55;
          this.chuteSwayVelX = -0.35;
          const noseCap = this.rocketBuild.handles?.noseCap;
          if (noseCap) {
            this.rocketBuild.stage3.remove(noseCap);
            noseCap.position.set(0, -0.45, 0);
            this.detachedNoseWrapper.clear();
            this.detachedNoseWrapper.add(noseCap);
            this.detachedNoseWrapper.visible = true;
            this.physics.spawnDetachedStage('noseCap', 4.7, 0.9, 0.65, false, currentQuat);
          }
          this.rocketBuild.parachutes.visible = true;
          break;
        }

        case 'CHUTES_DISREEFED':
          this.audio.playChuteDisreefSnap();
          this.chuteDisreefRecoil = 1.0;
          this.chuteSwayVelZ += 0.45;
          this.chuteSwayVelX -= 0.25;
          break;

        case 'SPLASHDOWN':
          this.determineLandingSurface();
          this.impactElapsed = 0;
          this.audio.playSplashdownCelebration();
          if (this.landingSurface === 'land') {
            this.effects.triggerLandTouchdownBurst();
          } else {
            this.effects.triggerSplashdownBurst();
          }
          break;

        case 'RESET':
          this.landingSurface = 'water';
          this.landingSurfaceLocked = false;
          this.impactElapsed = 0;
          this.landingRetroFired = false;
          this.environment.setLandingSurface('water');
          this.physics.reset();
          this.effects.reset();
          this.stackFullRocketOnPad();
          this.cameraRig.resetForPad();
          break;
      }
    }
  }

  private getActiveCenterY(snapshot: FlightSnapshot): number {
    const [s1, s2, s3] = this.spec.stages;
    if (snapshot.stage1Attached) {
      return (s1.heightM + s2.heightM + s3.heightM) * 0.5;
    }
    if (snapshot.stage2Attached) {
      return (s2.heightM + s3.heightM) * 0.5;
    }
    if (snapshot.phase === 'CHUTE_DESCENT') {
      return this.spec.chuteCenterY ?? 6.6;
    }
    return s3.heightM * 0.48;
  }

  private animateRocketVisuals(dt: number, snapshot: FlightSnapshot, activeCenterY: number): void {
    const t = this.elapsedTotal;

    // 1. Engine bell inner & radiative vacuum nozzle glow (plus bright TEA-TEB igniter glow!)
    const s1Glow = snapshot.stage1Attached ? snapshot.throttle * 3.8 : 0;
    for (const mat of this.rocketBuild.handles?.stage1NozzleGlow ?? []) {
      mat.emissiveIntensity = s1Glow;
    }
    const s2Active = !snapshot.stage1Attached && snapshot.stage2Attached && snapshot.throttle > 0.01;
    const s2IgniterGlow = snapshot.stage2IgniterActive ? 3.5 : 0;
    const s2TargetGlow = Math.max(s2IgniterGlow, s2Active ? 2.8 * snapshot.throttle : 0);
    for (const mat of this.rocketBuild.handles?.stage2NozzleGlow ?? []) {
      mat.emissiveIntensity += (s2TargetGlow - mat.emissiveIntensity) * Math.min(1, dt * 4.5);
    }

    // 1B. Articulated separation clamp latches swinging dramatically outward during staging!
    if (this.stage1SepActive && this.stage1ClampOpen < 1) {
      this.stage1ClampOpen = Math.min(1, this.stage1ClampOpen + dt * 2.4);
      const ease = 1 - Math.pow(1 - this.stage1ClampOpen, 3);
      for (const clamp of this.rocketBuild.handles?.stage1Clamps ?? []) {
        clamp.rotation.z = -1.38 * ease;
      }
    }
    if (this.stage2SepActive && this.stage2ClampOpen < 1) {
      this.stage2ClampOpen = Math.min(1, this.stage2ClampOpen + dt * 2.2);
      const ease = 1 - Math.pow(1 - this.stage2ClampOpen, 3);
      for (const clamp of this.rocketBuild.handles?.stage2Clamps ?? []) {
        clamp.rotation.z = -1.38 * ease;
      }
    }

    // Recovery beacon LED stays hidden until LANDED
    if (snapshot.phase !== 'LANDED') {
      this.recoveryBeaconGroup.visible = false;
    }

    // 2. Orientation & COM-centered pivoting along parabolic pitch trajectory
    if (snapshot.phase === 'PAD_IDLE') {
      if (this.padTapBoopTimer > 0) {
        this.padTapBoopTimer = Math.max(0, this.padTapBoopTimer - dt);
        const w = Math.sin(this.padTapBoopTimer * 36) * 0.025 * (this.padTapBoopTimer / 0.45);
        this.activeRocketGroup.rotation.set(0, 0, w);
      } else {
        this.activeRocketGroup.rotation.set(0, 0, 0);
      }
      this.activeRocketGroup.position.set(0, 0, 0);
    } else if (snapshot.phase === 'COUNTDOWN') {
      const vib = snapshot.throttle * 0.012;
      this.activeRocketGroup.position.set(Math.sin(t * 70) * vib, 0, Math.cos(t * 64) * vib);
      this.activeRocketGroup.rotation.set(0, 0, 0);
    } else if (snapshot.phase === 'STAGE1_ASCENT' || snapshot.phase === 'STAGE2_ASCENT') {
      const wobbleZ = Math.cos(t * 3.8) * 0.004;
      const wobbleX = Math.sin(t * 4.5) * 0.004;
      this.activeRocketGroup.rotation.set(wobbleX, 0, -snapshot.pitchRad + wobbleZ);

      this.tmpComOffset.set(0, activeCenterY, 0).applyQuaternion(this.activeRocketGroup.quaternion);
      this.activeRocketGroup.position.set(
        -this.tmpComOffset.x,
        activeCenterY - this.tmpComOffset.y,
        -this.tmpComOffset.z
      );
    } else if (snapshot.phase === 'ORBIT') {
      const targetRotZ = -snapshot.pitchRad + Math.sin(t * 0.55) * 0.03;
      const targetRotX = Math.cos(t * 0.42) * 0.04;
      this.activeRocketGroup.rotation.z += (targetRotZ - this.activeRocketGroup.rotation.z) * Math.min(1, dt * 3.0);
      this.activeRocketGroup.rotation.x += (targetRotX - this.activeRocketGroup.rotation.x) * Math.min(1, dt * 3.0);
      this.activeRocketGroup.rotation.y += dt * 0.14;

      this.tmpComOffset.set(0, activeCenterY, 0).applyQuaternion(this.activeRocketGroup.quaternion);
      this.activeRocketGroup.position.set(
        -this.tmpComOffset.x,
        activeCenterY - this.tmpComOffset.y + Math.sin(t * 1.1) * 0.18,
        -this.tmpComOffset.z
      );
    } else if (snapshot.phase === 'REENTRY_DESCENT') {
      const buffet = snapshot.reentryHeat * 0.045;
      const targetZ = -snapshot.pitchRad + Math.sin(t * 19) * buffet;
      const targetX = Math.cos(t * 15) * buffet;
      this.activeRocketGroup.rotation.z += (targetZ - this.activeRocketGroup.rotation.z) * Math.min(1, dt * 4.5);
      this.activeRocketGroup.rotation.x += (targetX - this.activeRocketGroup.rotation.x) * Math.min(1, dt * 4.5);
      this.activeRocketGroup.rotation.y += (0 - this.activeRocketGroup.rotation.y) * Math.min(1, dt * 2.5);

      this.tmpComOffset.set(0, activeCenterY, 0).applyQuaternion(this.activeRocketGroup.quaternion);
      this.activeRocketGroup.position.set(
        -this.tmpComOffset.x,
        activeCenterY - this.tmpComOffset.y,
        -this.tmpComOffset.z
      );
    } else if (snapshot.phase === 'CHUTE_DESCENT') {
      // Dynamic 2-stage reefed -> disreefed parachute opening + real damped-harmonic pendulum gusts!
      const p = snapshot.chuteDeployProgress;
      const reef = snapshot.chuteReefFactor;
      this.chuteDisreefRecoil = Math.max(0, this.chuteDisreefRecoil - dt * 1.8);

      // Phase A (0..0.35): risers shoot straight upward; Phase B (0.35..0.72): reefed narrow bundle;
      // Phase C (reef 0..1): full billowing triple canopies with crisp elastic snap overshoot!
      const riserStretch = THREE.MathUtils.clamp(p / 0.35, 0.01, 1);
      const reefInflate = THREE.MathUtils.clamp((p - 0.25) / 0.45, 0, 1);
      const snapOvershoot = Math.sin(reef * Math.PI) * 0.11;
      const radialWidth =
        THREE.MathUtils.lerp(0.14, 0.56, reefInflate) +
        THREE.MathUtils.lerp(0, 0.44, reef) +
        snapOvershoot;
      const verticalLength =
        THREE.MathUtils.lerp(0.05, 0.92, riserStretch) +
        THREE.MathUtils.lerp(0, 0.12, reef) -
        this.chuteDisreefRecoil * 0.08;

      this.rocketBuild.parachutes.visible = true;
      this.rocketBuild.parachutes.rotation.set(0, 0, 0);
      this.rocketBuild.parachutes.scale.set(
        Math.max(0.01, radialWidth),
        Math.max(0.01, verticalLength),
        Math.max(0.01, radialWidth)
      );

      // Update ringsail parachute cloth vertex shader (gore billowing, breathing, flutter & backlit nylon)
      this.rocketBuild.handles?.updateChuteCloth?.(
        t,
        Math.abs(snapshot.verticalSpeedMps),
        reef,
        SHARED_SUN_DIRECTION
      );

      // Independent canopy breathing, fabric ripple & cord sway on each of the 3 canopies!
      const speedRatio = THREE.MathUtils.clamp(Math.abs(snapshot.verticalSpeedMps) / 38, 0.3, 1.5);
      const canopies = this.rocketBuild.handles?.chuteCanopies ?? [];
      for (let i = 0; i < canopies.length; i++) {
        const canopy = canopies[i];
        const ph = i * 2.094; // 120° phase offset
        const breathe = 1.0 + Math.sin(t * (4.4 + i * 0.4) + ph) * 0.048 * speedRatio;
        const flutter = Math.sin(t * (11.0 + i * 1.3) + ph) * 0.018 * speedRatio;
        const spreadBase = THREE.MathUtils.lerp(-0.18, -0.36, reef);
        const tiltOsc = Math.sin(t * 2.3 + ph) * 0.055 * (0.4 + 0.6 * reef);
        canopy.scale.set(breathe + flutter, 1.0 - (breathe - 1.0) * 0.45, breathe - flutter);
        canopy.rotation.z = spreadBase + tiltOsc;
        canopy.rotation.x = Math.cos(t * 1.9 + ph) * 0.04;
      }

      // Real damped-harmonic pendulum physics driven by layered coastal wind gusts
      const gustZ =
        (Math.sin(t * 0.85) * 0.55 + Math.sin(t * 1.95 + 1.1) * 0.32 + Math.cos(t * 3.1) * 0.14) *
        0.55 *
        p;
      const gustX =
        (Math.cos(t * 0.72 + 0.6) * 0.48 + Math.sin(t * 1.68) * 0.28) * 0.42 * p;

      const springK = 3.2;
      const dampingC = 1.35;
      const accZ = -springK * this.chuteSwayZ - dampingC * this.chuteSwayVelZ + gustZ;
      const accX = -springK * this.chuteSwayX - dampingC * this.chuteSwayVelX + gustX;

      this.chuteSwayVelZ += accZ * dt;
      this.chuteSwayVelX += accX * dt;
      this.chuteSwayZ = THREE.MathUtils.clamp(this.chuteSwayZ + this.chuteSwayVelZ * dt, -0.32, 0.32);
      this.chuteSwayX = THREE.MathUtils.clamp(this.chuteSwayX + this.chuteSwayVelX * dt, -0.26, 0.26);

      // Gentle aerodynamic capsule yaw drift beneath swivel ring + subtle recoil bounce on disreef
      this.chuteSpinYaw += dt * (0.24 * Math.sin(t * 0.45));
      const disreefLift = this.chuteDisreefRecoil * 0.45;

      this.activeRocketGroup.rotation.z +=
        (this.chuteSwayZ - this.activeRocketGroup.rotation.z) * Math.min(1, dt * 6.0);
      this.activeRocketGroup.rotation.x +=
        (this.chuteSwayX - this.activeRocketGroup.rotation.x) * Math.min(1, dt * 6.0);
      this.activeRocketGroup.rotation.y +=
        (this.chuteSpinYaw - this.activeRocketGroup.rotation.y) * Math.min(1, dt * 2.5);
      this.activeRocketGroup.position.set(
        Math.sin(this.chuteSwayZ) * 0.55,
        disreefLift + Math.sin(t * 2.6) * 0.08,
        Math.sin(this.chuteSwayX) * 0.55
      );
    } else if (snapshot.phase === 'LANDED') {
      this.impactElapsed += dt;
      this.rocketBuild.handles?.updateChuteCloth?.(t, 2.0, 0.35, SHARED_SUN_DIRECTION);

      // Subtle pulsing recovery strobe LED every ~1.2s once landed
      this.recoveryBeaconGroup.visible = true;
      const pulsePhase = (this.impactElapsed % 1.2) / 1.2;
      const pulse = pulsePhase < 0.26 ? Math.sin((pulsePhase / 0.26) * Math.PI) : 0;
      this.recoveryBeaconMat.emissiveIntensity = 0.25 + 4.2 * pulse;
      this.recoveryBeaconHaloMat.opacity = 0.08 + 0.65 * pulse;
      this.recoveryBeaconHalo.scale.setScalar(0.85 + 0.55 * pulse);

      if (this.landingSurface === 'water') {
        const plungeY =
          -1.45 * Math.exp(-this.impactElapsed * 1.9) * Math.sin(this.impactElapsed * 4.8);
        const bobBlend = THREE.MathUtils.clamp(this.impactElapsed / 2.2, 0, 1);
        const waveBobY = Math.sin(t * 1.8) * 0.16 * bobBlend;
        this.activeRocketGroup.position.set(0, plungeY + waveBobY, 0);

        const splashRoll =
          Math.exp(-this.impactElapsed * 1.65) * Math.sin(this.impactElapsed * 3.8) * 0.14;
        const waveZ = Math.sin(t * 1.3) * 0.07 + splashRoll;
        const waveX = Math.cos(t * 1.05) * 0.05;
        this.activeRocketGroup.rotation.z += (waveZ - this.activeRocketGroup.rotation.z) * Math.min(1, dt * 3.2);
        this.activeRocketGroup.rotation.x += (waveX - this.activeRocketGroup.rotation.x) * Math.min(1, dt * 3.2);
        this.activeRocketGroup.rotation.y += (0 - this.activeRocketGroup.rotation.y) * Math.min(1, dt * 2.0);

        const waterChuteT = THREE.MathUtils.clamp(this.impactElapsed / 2.2, 0, 1);
        const ease = waterChuteT * waterChuteT * (3 - 2 * waterChuteT);
        const sinkFade = 1 - THREE.MathUtils.clamp((this.impactElapsed - 2.2) / 1.4, 0, 1);
        if (sinkFade > 0.015) {
          this.rocketBuild.parachutes.visible = true;
          this.rocketBuild.parachutes.rotation.z = THREE.MathUtils.lerp(0, 0.55, ease);
          this.rocketBuild.parachutes.rotation.x = THREE.MathUtils.lerp(0, 0.12, ease);
          const sx = Math.max(0.001, THREE.MathUtils.lerp(1.0, 0.42, ease) * sinkFade);
          const sy = Math.max(0.001, THREE.MathUtils.lerp(1.0, 0.14, ease) * sinkFade);
          const sz = Math.max(0.001, THREE.MathUtils.lerp(1.0, 0.42, ease) * sinkFade);
          this.rocketBuild.parachutes.scale.set(sx, sy, sz);
        } else {
          this.rocketBuild.parachutes.visible = false;
        }
      } else {
        const hopY =
          this.impactElapsed < 2.2
            ? Math.abs(Math.sin(this.impactElapsed * 6.5)) *
              0.42 *
              Math.exp(-this.impactElapsed * 3.2)
            : 0;
        this.activeRocketGroup.position.set(0, hopY, 0);

        const cantT = THREE.MathUtils.clamp(this.impactElapsed / 1.4, 0, 1);
        const smoothCant = cantT * cantT * (3 - 2 * cantT);
        const targetRotZ = 0.085 * smoothCant;
        const targetRotX = 0.025 * smoothCant;
        this.activeRocketGroup.rotation.z +=
          (targetRotZ - this.activeRocketGroup.rotation.z) * Math.min(1, dt * 4.5);
        this.activeRocketGroup.rotation.x +=
          (targetRotX - this.activeRocketGroup.rotation.x) * Math.min(1, dt * 4.5);
        this.activeRocketGroup.rotation.y += (0 - this.activeRocketGroup.rotation.y) * Math.min(1, dt * 3.0);

        const landChuteT = THREE.MathUtils.clamp(this.impactElapsed / 3.0, 0, 1);
        const ease = landChuteT * landChuteT * (3 - 2 * landChuteT);
        const breeze = Math.sin(t * 1.7) * 0.022 * ease;
        this.rocketBuild.parachutes.visible = true;
        this.rocketBuild.parachutes.rotation.z = THREE.MathUtils.lerp(0, 1.15, ease) + breeze;
        this.rocketBuild.parachutes.rotation.x = THREE.MathUtils.lerp(0, 0.16, ease);
        this.rocketBuild.parachutes.scale.set(
          THREE.MathUtils.lerp(1.0, 0.72, ease),
          THREE.MathUtils.lerp(1.0, 0.25, ease),
          THREE.MathUtils.lerp(1.0, 0.68, ease)
        );
      }
    }

    // 3. Sync tumbling detached Rapier3D stages & fire detached Stage 1 cold-gas RCS flip puffs!
    const detachedList = this.physics.getDetachedTransforms();
    const seen = new Set<string>();
    for (const item of detachedList) {
      seen.add(item.id);
      const wrapper =
        item.id === 'stage1'
          ? this.detachedStage1Wrapper
          : item.id === 'stage2'
            ? this.detachedStage2Wrapper
            : this.detachedNoseWrapper;
      wrapper.visible = true;
      wrapper.position.copy(item.position).add(this.activeRocketGroup.position);
      wrapper.quaternion.copy(item.quaternion);

      if (item.id === 'stage1' && item.ageSeconds > 0.55 && item.ageSeconds < 14.0) {
        this.boosterRcsTimer += dt;
        if (this.boosterRcsTimer >= 0.34) {
          this.boosterRcsTimer = 0;
          this.effects.emitDetachedBoosterRcs(wrapper.position, wrapper.quaternion);
        }
      }
    }
    if (!seen.has('stage1')) this.detachedStage1Wrapper.visible = false;
    if (!seen.has('stage2')) this.detachedStage2Wrapper.visible = false;
    if (!seen.has('noseCap')) this.detachedNoseWrapper.visible = false;
  }

  public async start(): Promise<void> {
    await this.physics.init();
    this.clock.start();
    this.loop();
  }

  private readonly loop = (): void => {
    requestAnimationFrame(this.loop);

    const dt = Math.min(this.clock.getDelta(), 0.05);
    this.elapsedTotal += dt;

    // 1. Update flight state machine using latest 2D parabolic physics telemetry
    this.fsm.update(
      dt,
      this.physics.getAltitudeMeters(),
      this.physics.getVerticalSpeedMps(),
      this.physics.getHorizontalSpeedMps(),
      this.physics.getDownrangeMeters(),
      this.physics.getPitchRad()
    );

    // 2. React to discrete flight events
    this.handleFlightEvents();

    // 3. Step Rapier3D parabolic floating-origin physics world
    const postEventSnapshot = this.fsm.getSnapshot();
    this.physics.step(dt, postEventSnapshot);

    const liveSnapshot: FlightSnapshot = {
      ...postEventSnapshot,
      altitudeMeters: this.physics.getAltitudeMeters(),
      verticalSpeedMps: this.physics.getVerticalSpeedMps(),
      horizontalSpeedMps: this.physics.getHorizontalSpeedMps(),
      downrangeMeters: this.physics.getDownrangeMeters(),
      pitchRad: this.physics.getPitchRad(),
    };

    // Detect land vs. ocean beneath capsule below 12 km during re-entry or upon chute descent
    if (
      !this.landingSurfaceLocked &&
      (liveSnapshot.phase === 'CHUTE_DESCENT' ||
        (liveSnapshot.phase === 'REENTRY_DESCENT' && liveSnapshot.altitudeMeters <= 12_000))
    ) {
      this.determineLandingSurface();
    }

    const activeCenterY = this.getActiveCenterY(liveSnapshot);

    // 4. Update rocket visuals, parabolic pitch attitude, clamps & parachute pendulum physics
    this.animateRocketVisuals(dt, liveSnapshot, activeCenterY);

    // Soyuz-style soft-landing retro-cushion puff right before land touchdown (< 4.5 m)
    if (
      this.landingSurface === 'land' &&
      liveSnapshot.phase === 'CHUTE_DESCENT' &&
      liveSnapshot.altitudeMeters < 4.5 &&
      !this.landingRetroFired
    ) {
      this.landingRetroFired = true;
      this.effects.triggerLandRetroPuff(
        this.activeRocketGroup.position,
        this.activeRocketGroup.quaternion
      );
      this.audio.playRetroBurst();
    }

    // 5. Update 8K dual-hemisphere NASA Earth (Manila starting point!) & local Manila Bay coastal spaceport
    this.environment.update(
      dt,
      liveSnapshot.altitudeMeters,
      liveSnapshot.downrangeMeters,
      liveSnapshot.phase,
      liveSnapshot.umbilicalOpenProgress,
      this.elapsedTotal
    );

    // 6. Update tilted rocket fire, 3D trajectory ribbon, minimal orbital trace & canopy wisps/shadow
    const isStage2 = !liveSnapshot.stage1Attached && liveSnapshot.stage2Attached;
    this.effects.update(dt, this.elapsedTotal, {
      phase: liveSnapshot.phase,
      throttle: liveSnapshot.throttle,
      altitudeMeters: liveSnapshot.altitudeMeters,
      reentryHeat: liveSnapshot.reentryHeat,
      retroBurstActive: liveSnapshot.retroBurstActive,
      activePlumeY: 0.06,
      isStage2,
      rocketWorldPos: this.activeRocketGroup.position,
      rocketQuat: this.activeRocketGroup.quaternion,
      verticalSpeedMps: liveSnapshot.verticalSpeedMps,
      horizontalSpeedMps: liveSnapshot.horizontalSpeedMps,
      pitchRad: liveSnapshot.pitchRad,
      spec: this.spec,
      sunDir: SHARED_SUN_DIRECTION,
      chuteReefFactor: liveSnapshot.chuteReefFactor,
      chuteMountY: this.rocketBuild.handles?.chuteMountY,
    });

    // 7. Dynamic lighting, centered 360° camera rig, and synced dual-pass planet camera!
    const padRumble =
      (liveSnapshot.phase === 'COUNTDOWN' || liveSnapshot.phase === 'STAGE1_ASCENT') &&
      liveSnapshot.altitudeMeters < 550
        ? liveSnapshot.throttle * (1 - liveSnapshot.altitudeMeters / 550) * 0.85
        : 0;
    const rumble = Math.max(padRumble, liveSnapshot.reentryHeat * 0.9);

    this.studio.updateAtmosphereLighting(
      liveSnapshot.altitudeMeters,
      liveSnapshot.throttle,
      liveSnapshot.reentryHeat,
      this.activeRocketGroup.quaternion
    );
    this.cameraRig.update(
      dt,
      liveSnapshot.phase,
      activeCenterY,
      rumble,
      liveSnapshot.altitudeMeters
    );
    this.environment.syncPlanetCamera(
      this.studio.planetCamera,
      this.studio.camera,
      liveSnapshot.altitudeMeters
    );

    // 8. Continuous procedural Web Audio synth
    this.audio.updateContinuous({
      throttle: liveSnapshot.throttle,
      altitudeMeters: liveSnapshot.altitudeMeters,
      stage2Active: isStage2,
      reentryHeat: liveSnapshot.reentryHeat,
      chuteWind: liveSnapshot.phase === 'CHUTE_DESCENT' ? liveSnapshot.chuteDeployProgress : 0,
    });

    // 9. Update HUD & render dual-pass (Pass 1: 8K Earth, Pass 2: local rocket & Manila Bay)
    this.hud.update(liveSnapshot);
    this.studio.render(this.environment.planetScene);
  };
}

async function bootstrap(): Promise<void> {
  const canvas = document.getElementById('scene-canvas') as HTMLCanvasElement | null;
  const hudRoot = document.getElementById('hud-root');
  if (!canvas || !hudRoot) {
    throw new Error('Missing #scene-canvas or #hud-root in DOM');
  }

  const app = new TinyLiftoffApp(canvas, hudRoot);
  await app.start();
}

void bootstrap();
