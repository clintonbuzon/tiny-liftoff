import * as THREE from 'three';
import './styles.css';
import { ProceduralAudio } from './core/audio';
import { FlightPhysics } from './core/physics';
import { FlightStateMachine, type FlightSnapshot } from './core/stateMachine';
import { getDefaultRocket } from './rockets/registry';
import type { RocketBuildResult, RocketSpec } from './rockets/types';
import { CameraRig } from './scene/cameraRig';
import { FlightEffects } from './scene/effects';
import { SpaceEnvironment } from './scene/environment';
import { Studio } from './scene/studio';
import { Hud } from './ui/hud';

declare global {
  interface Window {
    __TINY_LIFTOFF__?: {
      getSnapshot: () => FlightSnapshot;
      triggerPrimary: () => boolean;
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
    });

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
      getCameraAngles: () => ({
        azimuth: this.cameraRig.controls.getAzimuthalAngle(),
        polar: this.cameraRig.controls.getPolarAngle(),
        distance: this.cameraRig.controls.getDistance(),
      }),
      getRocketName: () => this.spec.name,
    };
  }

  private buildAndMountRocket(): void {
    this.rocketBuild = this.spec.buildMeshes();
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

    const noseCap = this.rocketBuild.handles?.noseCap;
    if (noseCap) {
      noseCap.position.set(0, 4.3, 0);
      noseCap.rotation.set(0, 0, 0);
      noseCap.visible = true;
      this.rocketBuild.stage3.add(noseCap);
    }

    this.rocketBuild.parachutes.position.set(0, 4.35, 0);
    this.rocketBuild.parachutes.rotation.set(0, 0, 0);
    this.rocketBuild.parachutes.scale.setScalar(0.001);
    this.rocketBuild.parachutes.visible = false;
    this.rocketBuild.stage3.add(this.rocketBuild.parachutes);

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

  private handleFlightEvents(): void {
    const events = this.fsm.drainEvents();
    const [s1, s2] = this.spec.stages;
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

          this.physics.spawnDetachedStage(
            'stage1',
            -s1.heightM / 2,
            s1.heightM,
            s1.radiusM,
            false,
            currentQuat
          );
          this.effects.triggerStageSepFlash(currentQuat);
          break;
        }

        case 'STAGE2_SEPARATED': {
          this.audio.playStageSeparation();
          this.activeRocketGroup.remove(this.rocketBuild.stage2);
          this.rocketBuild.stage2.position.set(0, -s2.heightM / 2, 0);
          this.rocketBuild.stage2.rotation.set(0, 0, 0);
          this.detachedStage2Wrapper.clear();
          this.detachedStage2Wrapper.add(this.rocketBuild.stage2);
          this.detachedStage2Wrapper.visible = true;

          // Rebase Stage 3 capsule cleanly to y = 0
          this.rocketBuild.stage3.position.set(0, 0, 0);

          this.physics.spawnDetachedStage(
            'stage2',
            -s2.heightM / 2,
            s2.heightM,
            s2.radiusM,
            true,
            currentQuat
          );
          this.effects.triggerStageSepFlash(currentQuat);
          break;
        }

        case 'ORBIT_REACHED':
          this.audio.playOrbitChime();
          break;

        case 'RETRO_BURN':
          this.audio.playRetroBurst();
          break;

        case 'CHUTES_DEPLOYED': {
          this.audio.playParachuteSnap();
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

        case 'SPLASHDOWN':
          this.audio.playSplashdownCelebration();
          this.effects.triggerSplashdownBurst();
          break;

        case 'RESET':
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
      return 6.6;
    }
    return s3.heightM * 0.48;
  }

  private animateRocketVisuals(dt: number, snapshot: FlightSnapshot, activeCenterY: number): void {
    const t = this.elapsedTotal;

    // 1. Engine bell inner & radiative vacuum nozzle glow
    const s1Glow = snapshot.stage1Attached ? snapshot.throttle * 3.8 : 0;
    for (const mat of this.rocketBuild.handles?.stage1NozzleGlow ?? []) {
      mat.emissiveIntensity = s1Glow;
    }
    const s2Active = !snapshot.stage1Attached && snapshot.stage2Attached && snapshot.throttle > 0.01;
    const s2TargetGlow = s2Active ? 2.8 : 0;
    for (const mat of this.rocketBuild.handles?.stage2NozzleGlow ?? []) {
      mat.emissiveIntensity += (s2TargetGlow - mat.emissiveIntensity) * Math.min(1, dt * 3.2);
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
      // Smooth parabolic gravity-turn tilt: 0 deg vertical off pad -> 60 deg MECO -> 90 deg sideways in LEO!
      const wobbleZ = Math.cos(t * 3.8) * 0.004;
      const wobbleX = Math.sin(t * 4.5) * 0.004;
      this.activeRocketGroup.rotation.set(wobbleX, 0, -snapshot.pitchRad + wobbleZ);

      // Keep active spacecraft's true center of mass locked at (0, activeCenterY, 0) as it pitches sideways!
      this.tmpComOffset.set(0, activeCenterY, 0).applyQuaternion(this.activeRocketGroup.quaternion);
      this.activeRocketGroup.position.set(
        -this.tmpComOffset.x,
        activeCenterY - this.tmpComOffset.y,
        -this.tmpComOffset.z
      );
    } else if (snapshot.phase === 'ORBIT') {
      // Indefinite sideways orbital cruise around true-scale Earth (pitchRad = PI/2)!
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
      // Heat-shield-first re-entry following parabolic entry pitch -> straightening smoothly to vertical!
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
      const p = snapshot.chuteDeployProgress;
      const elastic = p < 1 ? 1 - Math.pow(1 - p, 3) + Math.sin(p * Math.PI) * 0.12 : 1;
      const canopyScale = Math.max(0.001, elastic);
      this.rocketBuild.parachutes.visible = true;
      this.rocketBuild.parachutes.scale.set(canopyScale, canopyScale, canopyScale);

      const swayZ = Math.sin(t * 1.45) * 0.14 * p;
      const swayX = Math.cos(t * 1.05) * 0.09 * p;
      this.activeRocketGroup.rotation.z += (swayZ - this.activeRocketGroup.rotation.z) * Math.min(1, dt * 3.5);
      this.activeRocketGroup.rotation.x += (swayX - this.activeRocketGroup.rotation.x) * Math.min(1, dt * 3.5);
      this.activeRocketGroup.rotation.y += (0 - this.activeRocketGroup.rotation.y) * Math.min(1, dt * 2.5);
      this.activeRocketGroup.position.set(0, 0, 0);
    } else if (snapshot.phase === 'LANDED') {
      this.activeRocketGroup.position.set(0, Math.sin(t * 1.85) * 0.16, 0);
      const waveZ = Math.sin(t * 1.3) * 0.065;
      const waveX = Math.cos(t * 1.05) * 0.045;
      this.activeRocketGroup.rotation.z += (waveZ - this.activeRocketGroup.rotation.z) * Math.min(1, dt * 3.0);
      this.activeRocketGroup.rotation.x += (waveX - this.activeRocketGroup.rotation.x) * Math.min(1, dt * 3.0);

      if (snapshot.chuteDeployProgress > 0.02) {
        this.rocketBuild.parachutes.visible = true;
        const s = snapshot.chuteDeployProgress;
        this.rocketBuild.parachutes.scale.set(s, s * 0.65, s);
      } else {
        this.rocketBuild.parachutes.visible = false;
      }
    }

    // 3. Sync tumbling detached Rapier3D stages (anchored cleanly in activeRocketGroup origin offset)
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

    const activeCenterY = this.getActiveCenterY(liveSnapshot);

    // 4. Update rocket visuals, parabolic pitch attitude & detached Rapier3D stages
    this.animateRocketVisuals(dt, liveSnapshot, activeCenterY);

    // 5. Update true-scale 6,371 km Earth (Manila starting point!) & local Manila Bay coastal spaceport
    this.environment.update(
      dt,
      liveSnapshot.altitudeMeters,
      liveSnapshot.downrangeMeters,
      liveSnapshot.phase,
      liveSnapshot.umbilicalOpenProgress,
      this.elapsedTotal
    );

    // 6. Update tilted rocket fire, wispy steam, re-entry plasma & sparks
    const isStage2 = !liveSnapshot.stage1Attached && liveSnapshot.stage2Attached;
    this.effects.update(dt, this.elapsedTotal, {
      phase: liveSnapshot.phase,
      throttle: liveSnapshot.throttle,
      altitudeMeters: liveSnapshot.altitudeMeters,
      reentryHeat: liveSnapshot.reentryHeat,
      retroBurstActive: liveSnapshot.retroBurstActive,
      activePlumeY: 0.06,
      isStage2,
      rocketQuat: this.activeRocketGroup.quaternion,
      spec: this.spec,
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
    this.cameraRig.update(dt, liveSnapshot.phase, activeCenterY, rumble);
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

    // 9. Update HUD & render dual-pass (Pass 1: true-scale Earth, Pass 2: local rocket & Manila Bay)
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
