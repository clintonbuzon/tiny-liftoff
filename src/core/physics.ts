import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import type { RocketSpec } from '../rockets/types';
import type { FlightSnapshot } from './stateMachine';

export interface DetachedBodyTransform {
  id: 'stage1' | 'stage2' | 'noseCap';
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
  ageSeconds: number;
}

interface InternalDetachedBody {
  id: 'stage1' | 'stage2' | 'noseCap';
  body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
  ageSeconds: number;
  inOrbit: boolean;
}

export class FlightPhysics {
  private world!: RAPIER.World;
  private activeBody!: RAPIER.RigidBody;
  private detached = new Map<string, InternalDetachedBody>();
  private spec: RocketSpec;

  private altitudeMeters = 0;
  private verticalSpeedMps = 0;
  private visualAltitudeM = 0;
  private accumulator = 0;
  private readonly fixedDt = 1 / 60;

  constructor(spec: RocketSpec) {
    this.spec = spec;
  }

  public async init(): Promise<void> {
    await RAPIER.init();
    this.createWorld();
  }

  private createWorld(): void {
    this.world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    this.world.integrationParameters.dt = this.fixedDt;

    // Active spacecraft rigidbody — locked on X/Z and rotations (kid-proof guidance autopilot)
    // while vertical motion is genuinely integrated by Rapier3D forces & drag.
    const desc = RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(0, 0, 0)
      .lockRotations()
      .enabledTranslations(false, true, false)
      .setLinearDamping(0.0);

    this.activeBody = this.world.createRigidBody(desc);
    const colDesc = RAPIER.ColliderDesc.cylinder(8.0, 1.65).setDensity(1.0);
    this.world.createCollider(colDesc, this.activeBody);
  }

  public reset(): void {
    for (const item of this.detached.values()) {
      this.world.removeRigidBody(item.body);
    }
    this.detached.clear();

    this.activeBody.setTranslation({ x: 0, y: 0, z: 0 }, true);
    this.activeBody.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.activeBody.resetForces(true);

    this.altitudeMeters = 0;
    this.verticalSpeedMps = 0;
    this.visualAltitudeM = 0;
    this.accumulator = 0;
  }

  public getAltitudeMeters(): number {
    return this.altitudeMeters;
  }

  public getVerticalSpeedMps(): number {
    return this.verticalSpeedMps;
  }

  public getVisualAltitudeM(): number {
    return this.visualAltitudeM;
  }

  public spawnDetachedStage(
    id: 'stage1' | 'stage2' | 'noseCap',
    localOffsetY: number,
    heightM: number,
    radiusM: number,
    inOrbit: boolean
  ): void {
    // Remove previous if any
    const existing = this.detached.get(id);
    if (existing) {
      this.world.removeRigidBody(existing.body);
      this.detached.delete(id);
    }

    const activeVel = this.activeBody.linvel();
    const desc = RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(0, localOffsetY, 0)
      .setLinvel(
        inOrbit ? 0.6 : id === 'noseCap' ? 3.2 : 1.6,
        activeVel.y - (inOrbit ? 4.2 : id === 'noseCap' ? -5.5 : 11.5),
        inOrbit ? -0.4 : id === 'noseCap' ? 2.1 : -1.2
      )
      .setLinearDamping(inOrbit ? 0.02 : 0.08)
      .setAngularDamping(inOrbit ? 0.02 : 0.05)
      .setGravityScale(inOrbit ? 0.0 : 1.0);

    const body = this.world.createRigidBody(desc);
    const colDesc = RAPIER.ColliderDesc.cylinder(Math.max(0.3, heightM * 0.5), Math.max(0.3, radiusM))
      .setDensity(1.0)
      .setSensor(true); // Never collide back with active rocket
    const collider = this.world.createCollider(colDesc, body);

    // Realistic pneumatic separation tumble torque
    const mass = body.mass();
    if (id === 'stage1') {
      body.applyTorqueImpulse({ x: mass * 1.15, y: mass * 0.35, z: -mass * 0.85 }, true);
    } else if (id === 'stage2') {
      body.applyTorqueImpulse({ x: mass * 0.22, y: mass * 0.14, z: mass * 0.18 }, true);
    } else {
      body.applyTorqueImpulse({ x: mass * 2.2, y: mass * 1.1, z: -mass * 1.8 }, true);
    }

    this.detached.set(id, {
      id,
      body,
      collider,
      ageSeconds: 0,
      inOrbit,
    });
  }

  public getDetachedTransforms(): DetachedBodyTransform[] {
    const results: DetachedBodyTransform[] = [];
    for (const item of this.detached.values()) {
      const t = item.body.translation();
      const r = item.body.rotation();
      results.push({
        id: item.id,
        position: new THREE.Vector3(t.x, t.y, t.z),
        quaternion: new THREE.Quaternion(r.x, r.y, r.z, r.w),
        ageSeconds: item.ageSeconds,
      });
    }
    return results;
  }

  public step(dt: number, snapshot: FlightSnapshot): void {
    const clampedDt = Math.min(dt, 0.05);
    this.accumulator += clampedDt;

    while (this.accumulator >= this.fixedDt) {
      this.stepFixed(this.fixedDt, snapshot);
      this.accumulator -= this.fixedDt;
    }
  }

  private stepFixed(dt: number, snapshot: FlightSnapshot): void {
    const [s1, s2, s3] = this.spec.stages;
    const bodyMass = this.activeBody.mass();

    this.activeBody.resetForces(true);

    if (snapshot.phase === 'PAD_IDLE' || snapshot.phase === 'COUNTDOWN') {
      this.activeBody.setTranslation({ x: 0, y: 0, z: 0 }, true);
      this.activeBody.setLinvel({ x: 0, y: 0, z: 0 }, true);
      this.altitudeMeters = 0;
      this.verticalSpeedMps = 0;
      this.visualAltitudeM = 0;
      return;
    }

    if (snapshot.phase === 'LANDED') {
      this.activeBody.setTranslation({ x: 0, y: 0, z: 0 }, true);
      this.activeBody.setLinvel({ x: 0, y: 0, z: 0 }, true);
      this.altitudeMeters = 0;
      this.verticalSpeedMps = 0;
      this.visualAltitudeM = 0;
      this.stepDetachedCleanup(dt);
      return;
    }

    const currentVy = this.activeBody.linvel().y;
    const alt = this.altitudeMeters;

    // Local gravity & atmospheric density model
    const gLocal = 9.81 * Math.pow(6_371_000 / (6_371_000 + alt), 2);
    const rho = 1.225 * Math.exp(-alt / 9_000);

    let netAccelY = 0;

    if (snapshot.phase === 'STAGE1_ASCENT') {
      const totalMass =
        s1.dryMassKg +
        s1.fuelMassKg * snapshot.stage1FuelRatio +
        s2.dryMassKg +
        s2.fuelMassKg +
        s3.dryMassKg +
        s3.fuelMassKg;
      const thrustN = s1.thrustN * snapshot.throttle;
      const area = Math.PI * s1.radiusM * s1.radiusM;
      const dragN = 0.5 * rho * 0.35 * area * currentVy * Math.abs(currentVy);
      netAccelY = (thrustN - totalMass * gLocal - dragN) / totalMass;

      // Ensure crisp liftoff and smooth cinematic top visual speed
      if (snapshot.throttle > 0 && currentVy < 210) {
        netAccelY = Math.max(netAccelY, 4.2);
      }
      if (currentVy > 225) {
        netAccelY = Math.min(netAccelY, 4.0);
      }
    } else if (snapshot.phase === 'STAGE2_ASCENT') {
      if (snapshot.stage2CoastRemaining > 0) {
        // Brief zero-drag-ish coast between Stage 1 sep and Stage 2 ignition
        netAccelY = -gLocal * 0.35;
      } else {
        const totalMass =
          s2.dryMassKg +
          s2.fuelMassKg * snapshot.stage2FuelRatio +
          s3.dryMassKg +
          s3.fuelMassKg;
        const thrustN = s2.thrustN * snapshot.throttle;
        netAccelY = (thrustN - totalMass * gLocal * 0.65) / totalMass;
        if (currentVy > 340) {
          netAccelY = Math.min(netAccelY, 6.0);
        }
      }
    } else if (snapshot.phase === 'ORBIT') {
      // Gently damp vertical velocity to 0 in Low Earth Orbit
      netAccelY = -currentVy * 2.4;
    } else if (snapshot.phase === 'REENTRY_DESCENT') {
      // Controlled aerodynamic re-entry profile: fast plunge through upper atmosphere,
      // then natural aerodynamic braking as air thickens below 30 km
      const targetDescentVy = alt > 28_000 ? -185 : alt > 8_000 ? -110 : -52;
      netAccelY = (targetDescentVy - currentVy) * 1.65;
    } else if (snapshot.phase === 'CHUTE_DESCENT') {
      // Parachute canopy drag smoothly slows capsule to gentle 5.5 m/s splashdown
      const chuteFactor = Math.min(1, snapshot.chuteDeployProgress * 1.35);
      const targetVy = THREE.MathUtils.lerp(-38, -6.0, chuteFactor);
      netAccelY = (targetVy - currentVy) * 3.4;
    }

    // Apply net force in Rapier3D (cancelling Rapier's built-in -9.81 gravity so netAccelY is exact)
    this.activeBody.addForce({ x: 0, y: bodyMass * (netAccelY + 9.81), z: 0 }, true);

    // Step Rapier3D physics world!
    this.world.step();

    // Floating-origin rebase: read active body's vertical step dy, integrate altitudes,
    // and shift ALL rigidbodies by -dy so the active spacecraft stays at y = 0 with crisp f32 precision.
    const dy = this.activeBody.translation().y;
    const newVy = this.activeBody.linvel().y;

    this.activeBody.setTranslation({ x: 0, y: 0, z: 0 }, true);

    for (const item of this.detached.values()) {
      const pos = item.body.translation();
      item.body.setTranslation({ x: pos.x, y: pos.y - dy, z: pos.z }, true);
      item.ageSeconds += dt;
    }
    this.stepDetachedCleanup(dt);

    // Map physical displacement dy -> simulated aerospace altitudeMeters (0 .. 122 km)
    // 1:1 true meters near pad (0..110m) and near splashdown (0..140m), expanding smoothly
    // at high altitude so a 4-year-old experiences full Earth-to-Orbit-to-Ocean in ~45 seconds.
    let altScale = 1.0;
    if (snapshot.phase === 'STAGE1_ASCENT') {
      if (this.altitudeMeters < 110) {
        altScale = 1.0;
      } else {
        // Ramps smoothly so Stage 1 reaches ~32-36 km cleanly at burnout
        const t = Math.min(1, (this.altitudeMeters - 110) / 1000);
        altScale = THREE.MathUtils.lerp(1.0, 74.0, t * t * (3 - 2 * t));
      }
    } else if (snapshot.phase === 'STAGE2_ASCENT') {
      altScale = 27.5;
    } else if (snapshot.phase === 'ORBIT') {
      altScale = 2.0;
    } else if (snapshot.phase === 'REENTRY_DESCENT') {
      if (this.altitudeMeters > 12_000) {
        altScale = 64.0;
      } else if (this.altitudeMeters > 1_200) {
        const t = (this.altitudeMeters - 1_200) / 10_800;
        altScale = THREE.MathUtils.lerp(12.0, 64.0, t);
      } else {
        const t = Math.max(0, (this.altitudeMeters - 160) / 1_040);
        altScale = THREE.MathUtils.lerp(1.5, 12.0, t);
      }
    } else if (snapshot.phase === 'CHUTE_DESCENT') {
      // Ensure joyful 6–9 second float regardless of whether chute was pulled at 18km or 500m
      if (this.altitudeMeters > 260) {
        altScale = Math.max(2.0, this.altitudeMeters / 55);
      } else if (this.altitudeMeters > 55) {
        altScale = 4.2;
      } else {
        altScale = 1.0;
      }
    }

    this.altitudeMeters = Math.max(0, Math.min(122_000, this.altitudeMeters + dy * altScale));
    this.visualAltitudeM = Math.max(0, this.visualAltitudeM + dy);
    this.verticalSpeedMps = newVy;

    // Gentle orbital target settle around 118 km
    if (snapshot.phase === 'ORBIT') {
      this.altitudeMeters += (118_000 - this.altitudeMeters) * Math.min(1, dt * 0.45);
    }
  }

  private stepDetachedCleanup(dt: number): void {
    for (const [key, item] of this.detached.entries()) {
      const pos = item.body.translation();
      // Remove far-away detached debris after it leaves visible range
      if (item.ageSeconds > 16 || Math.abs(pos.y) > 900) {
        this.world.removeRigidBody(item.body);
        this.detached.delete(key);
      } else if (item.ageSeconds === 0) {
        item.ageSeconds += dt;
      }
    }
  }
}
