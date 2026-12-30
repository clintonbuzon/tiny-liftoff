import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { FlightPhase } from '../core/stateMachine';

export class CameraRig {
  public readonly controls: OrbitControls;
  private camera: THREE.PerspectiveCamera;
  private desiredTarget = new THREE.Vector3(0, 15.2, 0);
  private currentTarget = new THREE.Vector3(0, 15.2, 0);
  private userAdjustedCamera = false;
  private shakeTime = 0;
  private lastShakeOffset = new THREE.Vector3();
  private readonly upAxis = new THREE.Vector3(0, 1, 0);
  private readonly tmpOffset = new THREE.Vector3();

  constructor(camera: THREE.PerspectiveCamera, domElement: HTMLElement) {
    this.camera = camera;
    this.controls = new OrbitControls(camera, domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.enablePan = false; // Always keep active rocket centered
    this.controls.rotateSpeed = 0.82;
    this.controls.zoomSpeed = 1.15;

    // Generous zoom range across EVERY phase so the player can inspect close-up bolts
    // OR unzoom far enough to admire the whole Manila coastline, archipelago, and curved Earth!
    this.controls.minDistance = 8;
    this.controls.maxDistance = 2_600;
    this.controls.minPolarAngle = 0.08;
    this.controls.maxPolarAngle = Math.PI * 0.492;

    this.controls.touches = {
      ONE: THREE.TOUCH.ROTATE,
      TWO: THREE.TOUCH.DOLLY_ROTATE,
    };

    // Remember once the user manually touches/zooms so we NEVER snap or zoom back in!
    this.controls.addEventListener('start', () => {
      this.userAdjustedCamera = true;
    });

    this.initDefaultFraming();
  }

  private getDefaultScenicDistance(): number {
    const isPortrait = window.innerWidth < window.innerHeight;
    // Double the starting scenic distance so rocket, tower, Manila coastline, and curved horizon shine immediately
    return isPortrait ? 225 : 185;
  }

  private initDefaultFraming(): void {
    const r = this.getDefaultScenicDistance();
    this.desiredTarget.set(0, 15.2, 0);
    this.currentTarget.copy(this.desiredTarget);
    this.controls.target.copy(this.currentTarget);
    this.controls.maxPolarAngle = Math.PI * 0.492;

    const az = 0.52;
    const polar = 1.32;
    this.camera.position.set(
      this.currentTarget.x + r * Math.sin(polar) * Math.sin(az),
      this.currentTarget.y + r * Math.cos(polar),
      this.currentTarget.z + r * Math.sin(polar) * Math.cos(az)
    );
    this.lastShakeOffset.set(0, 0, 0);
    this.controls.update();
  }

  public resetForPad(): void {
    // Preserve the user's chosen zoom distance if they adjusted it; only recenter smoothly on the full rocket!
    this.tmpOffset.copy(this.camera.position).sub(this.controls.target);
    const preservedDist = this.userAdjustedCamera
      ? THREE.MathUtils.clamp(this.tmpOffset.length(), this.controls.minDistance, this.controls.maxDistance)
      : this.getDefaultScenicDistance();

    this.desiredTarget.set(0, 15.2, 0);
    this.currentTarget.copy(this.desiredTarget);
    this.controls.target.copy(this.currentTarget);
    this.controls.maxPolarAngle = Math.PI * 0.492;

    const az = 0.52;
    const polar = 1.32;
    this.camera.position.set(
      this.currentTarget.x + preservedDist * Math.sin(polar) * Math.sin(az),
      this.currentTarget.y + preservedDist * Math.cos(polar),
      this.currentTarget.z + preservedDist * Math.sin(polar) * Math.cos(az)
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
    // Remove previous frame's micro-shake before OrbitControls updates
    this.camera.position.sub(this.lastShakeOffset);
    this.controls.target.sub(this.lastShakeOffset);

    // Keep zoom distance 100% consistent across all stages & phases — NEVER auto-zoom back in!
    // Clamp polar angle above ocean/ground while on surface; unlock full 360 vertical orbit in flight/space!
    const nearSurface = phase === 'PAD_IDLE' || phase === 'COUNTDOWN' || phase === 'LANDED';
    const targetMaxPolar = nearSurface ? Math.PI * 0.492 : Math.PI - 0.08;
    this.controls.maxPolarAngle += (targetMaxPolar - this.controls.maxPolarAngle) * Math.min(1, dt * 4);

    // Smoothly track the active spacecraft's vertical center of mass while preserving exact camera offset & zoom distance
    const prevTargetY = this.currentTarget.y;
    this.desiredTarget.set(0, activeCenterY, 0);
    this.currentTarget.lerp(this.desiredTarget, Math.min(1, dt * 6.0));
    const deltaTargetY = this.currentTarget.y - prevTargetY;

    this.controls.target.copy(this.currentTarget);
    this.camera.position.y += deltaTargetY;

    // Gentle scenic orbit drift in space only when user hasn't manually positioned the view (preserves exact distance!)
    if (phase === 'ORBIT' && !this.userAdjustedCamera) {
      this.tmpOffset.copy(this.camera.position).sub(this.controls.target);
      this.tmpOffset.applyAxisAngle(this.upAxis, dt * 0.14);
      this.camera.position.copy(this.controls.target).add(this.tmpOffset);
    }

    this.controls.update();

    // Subtle additive launch/re-entry rumble scaled gently by camera distance so it feels realistic even when zoomed out
    this.shakeTime += dt * 42;
    if (rumbleIntensity > 0.005) {
      const dist = this.camera.position.distanceTo(this.controls.target);
      const distScale = THREE.MathUtils.clamp(dist / 120, 0.35, 2.2);
      const amp = rumbleIntensity * 0.3 * distScale;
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
