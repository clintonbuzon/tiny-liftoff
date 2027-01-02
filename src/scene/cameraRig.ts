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
  private readonly tmpOffset = new THREE.Vector3();
  private readonly tmpSpherical = new THREE.Spherical();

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
    rumbleIntensity: number,
    altitudeMeters = 0
  ): void {
    // Remove previous frame's micro-shake before OrbitControls updates
    this.camera.position.sub(this.lastShakeOffset);
    this.controls.target.sub(this.lastShakeOffset);

    // Smoothly track the active spacecraft's vertical center of mass while preserving exact camera offset & zoom distance
    const prevTargetY = this.currentTarget.y;
    this.desiredTarget.set(0, activeCenterY, 0);
    this.currentTarget.lerp(this.desiredTarget, Math.min(1, dt * 6.0));
    const deltaTargetY = this.currentTarget.y - prevTargetY;

    this.controls.target.copy(this.currentTarget);
    this.camera.position.y += deltaTargetY;

    // Keep zoom distance 100% consistent across all stages & phases — NEVER auto-zoom back in!
    // Clamp polar angle above ocean/ground while on surface; when airborne, smoothly unlock 360°
    // vertical orbit while always keeping camera.position.y >= (-altitudeMeters + 8 m) above the ocean.
    const nearSurface = phase === 'PAD_IDLE' || phase === 'COUNTDOWN' || phase === 'LANDED';
    if (nearSurface) {
      const targetMaxPolar = Math.PI * 0.492;
      this.controls.maxPolarAngle += (targetMaxPolar - this.controls.maxPolarAngle) * Math.min(1, dt * 4);
    } else {
      const camDist = Math.max(
        this.controls.minDistance,
        this.camera.position.distanceTo(this.controls.target)
      );
      const minCamY = -altitudeMeters + 8.0;
      const cosLimit = THREE.MathUtils.clamp(
        (minCamY - this.currentTarget.y) / camDist,
        -1.0,
        Math.cos(this.controls.minPolarAngle)
      );
      const safeAirborneMaxPolar = Math.min(Math.PI - 0.08, Math.acos(cosLimit));
      const easedPolar =
        this.controls.maxPolarAngle +
        (safeAirborneMaxPolar - this.controls.maxPolarAngle) * Math.min(1, dt * 5.0);
      // Ease smoothly as altitude opens up, but never exceed the instantaneous underground safety bound
      this.controls.maxPolarAngle = Math.min(easedPolar, safeAirborneMaxPolar);
    }

    // Gentle scenic orbit framing over Philippines, Taiwan, Korea & Japan only when user hasn't manually positioned the view
    if (phase === 'ORBIT' && !this.userAdjustedCamera) {
      this.tmpOffset.copy(this.camera.position).sub(this.controls.target);
      this.tmpSpherical.setFromVector3(this.tmpOffset);
      // Gently drift azimuth toward ~+0.35 rad (looking North-Northeast over Luzon, Taiwan, Korea & Japan)
      const targetOrbitAzimuth = 0.35 + Math.sin(this.shakeTime * 0.04) * 0.25;
      const dTheta = Math.atan2(
        Math.sin(targetOrbitAzimuth - this.tmpSpherical.theta),
        Math.cos(targetOrbitAzimuth - this.tmpSpherical.theta)
      );
      this.tmpSpherical.theta += dTheta * Math.min(1, dt * 0.45);
      const targetOrbitPolar = 0.94;
      this.tmpSpherical.phi += (targetOrbitPolar - this.tmpSpherical.phi) * Math.min(1, dt * 1.1);
      this.tmpOffset.setFromSpherical(this.tmpSpherical);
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
