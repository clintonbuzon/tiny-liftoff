import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { FlightPhase } from '../core/stateMachine';

export class CameraRig {
  public readonly controls: OrbitControls;
  private camera: THREE.PerspectiveCamera;
  private desiredTarget = new THREE.Vector3(0, 15.2, 0);
  private currentTarget = new THREE.Vector3(0, 15.2, 0);
  private desiredDistance = 54;
  private userZoomOverride = false;
  private lastPhase: FlightPhase = 'PAD_IDLE';
  private shakeTime = 0;
  private lastShakeOffset = new THREE.Vector3();

  constructor(camera: THREE.PerspectiveCamera, domElement: HTMLElement) {
    this.camera = camera;
    this.controls = new OrbitControls(camera, domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.enablePan = false; // Always keep active rocket centered!
    this.controls.rotateSpeed = 0.82;
    this.controls.zoomSpeed = 0.9;
    this.controls.minDistance = 8;
    this.controls.maxDistance = 120;
    this.controls.minPolarAngle = 0.12;
    this.controls.maxPolarAngle = Math.PI * 0.49;

    // 1-finger swipe = 360 orbit, 2-finger pinch = smooth zoom (no panning)
    this.controls.touches = {
      ONE: THREE.TOUCH.ROTATE,
      TWO: THREE.TOUCH.DOLLY_ROTATE,
    };

    // Detect if user manually pinched/wheeled to zoom so we respect their zoom within current phase
    this.controls.addEventListener('start', () => {
      this.userZoomOverride = true;
    });

    this.resetForPad();
  }

  public resetForPad(): void {
    this.lastPhase = 'PAD_IDLE';
    this.userZoomOverride = false;
    const isPortrait = window.innerWidth < window.innerHeight;
    this.desiredDistance = isPortrait ? 58 : 48;
    this.desiredTarget.set(0, 15.2, 0);
    this.currentTarget.copy(this.desiredTarget);
    this.controls.target.copy(this.currentTarget);
    this.controls.minDistance = 12;
    this.controls.maxDistance = 110;
    this.controls.maxPolarAngle = Math.PI * 0.485;

    // Heroic 3/4 coastal angle showing rocket center-screen + red/white tower on the left
    const az = 0.5;
    const polar = 1.38;
    const r = this.desiredDistance;
    this.camera.position.set(
      this.currentTarget.x + r * Math.sin(polar) * Math.sin(az),
      this.currentTarget.y + r * Math.cos(polar),
      this.currentTarget.z + r * Math.sin(polar) * Math.cos(az)
    );
    this.lastShakeOffset.set(0, 0, 0);
    this.controls.update();
  }

  public update(
    dt: number,
    phase: FlightPhase,
    activeCenterY: number,
    rumbleIntensity: number
  ): void {
    // Remove previous frame's additive micro-shake before OrbitControls reads camera position
    this.camera.position.sub(this.lastShakeOffset);
    this.controls.target.sub(this.lastShakeOffset);

    const isPortrait = window.innerWidth < window.innerHeight;

    // Smoothly adapt default framing distance & polar angle limits on phase transitions
    if (phase !== this.lastPhase) {
      this.lastPhase = phase;
      this.userZoomOverride = false;

      switch (phase) {
        case 'PAD_IDLE':
        case 'COUNTDOWN':
          this.desiredDistance = isPortrait ? 58 : 48;
          this.controls.minDistance = 12;
          this.controls.maxDistance = 110;
          break;
        case 'STAGE1_ASCENT':
          this.desiredDistance = isPortrait ? 66 : 54;
          this.controls.minDistance = 14;
          this.controls.maxDistance = 125;
          break;
        case 'STAGE2_ASCENT':
          this.desiredDistance = isPortrait ? 40 : 32;
          this.controls.minDistance = 10;
          this.controls.maxDistance = 95;
          break;
        case 'ORBIT':
          this.desiredDistance = isPortrait ? 19 : 16;
          this.controls.minDistance = 6.5;
          this.controls.maxDistance = 55;
          break;
        case 'REENTRY_DESCENT':
          this.desiredDistance = isPortrait ? 23 : 19;
          this.controls.minDistance = 7;
          this.controls.maxDistance = 60;
          break;
        case 'CHUTE_DESCENT':
          this.desiredDistance = isPortrait ? 38 : 30;
          this.controls.minDistance = 10;
          this.controls.maxDistance = 85;
          break;
        case 'LANDED':
          this.desiredDistance = isPortrait ? 20 : 16;
          this.controls.minDistance = 6.5;
          this.controls.maxDistance = 55;
          break;
      }
    }

    // Clamp polar angle above ground/ocean when near surface, unlock full 360° vertical orbit in flight/space!
    const nearSurface = phase === 'PAD_IDLE' || phase === 'COUNTDOWN' || phase === 'LANDED';
    const targetMaxPolar = nearSurface ? Math.PI * 0.485 : Math.PI - 0.14;
    this.controls.maxPolarAngle += (targetMaxPolar - this.controls.maxPolarAngle) * Math.min(1, dt * 4);

    // Smoothly track the active spacecraft's world center of mass
    const prevTargetY = this.currentTarget.y;
    this.desiredTarget.set(0, activeCenterY, 0);
    this.currentTarget.lerp(this.desiredTarget, Math.min(1, dt * 6.5));
    const deltaTargetY = this.currentTarget.y - prevTargetY;

    // Move camera along with target delta so user's orbit angle never jerks
    this.controls.target.copy(this.currentTarget);
    this.camera.position.y += deltaTargetY;

    // Smooth automatic framing zoom on stage changes (unless user pinched manually in this phase)
    if (!this.userZoomOverride) {
      const offset = this.camera.position.clone().sub(this.controls.target);
      const currentDist = offset.length();
      if (currentDist > 0.001) {
        const nextDist = THREE.MathUtils.lerp(currentDist, this.desiredDistance, Math.min(1, dt * 2.4));
        offset.multiplyScalar(nextDist / currentDist);
        this.camera.position.copy(this.controls.target).add(offset);
      }
    }

    // Gentle zero-G orbital drift around capsule when user is not touching
    if (phase === 'ORBIT' && !this.userZoomOverride) {
      const offset = this.camera.position.clone().sub(this.controls.target);
      offset.applyAxisAngle(new THREE.Vector3(0, 1, 0), dt * 0.16);
      this.camera.position.copy(this.controls.target).add(offset);
    }

    this.controls.update();

    // Additive micro-rumble during pad ignition, liftoff, and peak re-entry (never fights touch drag!)
    this.shakeTime += dt * 42;
    if (rumbleIntensity > 0.005) {
      const amp = rumbleIntensity * 0.36;
      this.lastShakeOffset.set(
        Math.sin(this.shakeTime * 1.13) * amp,
        Math.cos(this.shakeTime * 1.47) * amp * 0.85,
        Math.sin(this.shakeTime * 0.89 + 1.4) * amp
      );
      this.camera.position.add(this.lastShakeOffset);
      this.controls.target.add(this.lastShakeOffset);
    } else {
      this.lastShakeOffset.set(0, 0, 0);
    }
  }

  public dispose(): void {
    this.controls.dispose();
  }
}
