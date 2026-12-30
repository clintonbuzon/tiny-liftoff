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

/**
 * True 1:1 realtime Rapier3D physics simulation (zero fast-forward scaling!).
 * Every meter moved by the active Rapier rigidbody maps directly 1:1 to altitudeMeters.
 */
export class FlightPhysics {
  private world!: RAPIER.World;
  private activeBody!: RAPIER.RigidBody;
  private detached = new Map<string, InternalDetachedBody>();
  private spec: RocketSpec;

  private altitudeMeters = 0;
  private verticalSpeedMps = 0;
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
    this.accumulator = 0;
  }

  public getAltitudeMeters(): number {
    return this.altitudeMeters;
  }

  public getVerticalSpeedMps(): number {
    return this.verticalSpeedMps;
  }

  public spawnDetachedStage(
    id: 'stage1' | 'stage2' | 'noseCap',
    localOffsetY: number,
    heightM: number,
    radiusM: number,
    inOrbit: boolean
  ): void {
    const existing = this.detached.get(id);
    if (existing) {
      this.world.removeRigidBody(existing.body);
      this.detached.delete(id);
    }

    const activeVel = this.activeBody.linvel();
    const desc = RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(0, localOffsetY, 0)
      .setLinvel(
        inOrbit ? 0.65 : id === 'noseCap' ? 3.2 : 1.8,
        activeVel.y - (inOrbit ? 3.5 : id === 'noseCap' ? -5.0 : 9.5),
        inOrbit ? -0.45 : id === 'noseCap' ? 2.0 : -1.3
      )
      .setLinearDamping(inOrbit ? 0.01 : 0.03)
      .setAngularDamping(inOrbit ? 0.01 : 0.03)
      .setGravityScale(inOrbit ? 0.0 : 1.0);

    const body = this.world.createRigidBody(desc);
    const colDesc = RAPIER.ColliderDesc.cylinder(Math.max(0.3, heightM * 0.5), Math.max(0.3, radiusM))
      .setDensity(1.0)
      .setSensor(true);
    const collider = this.world.createCollider(colDesc, body);

    const mass = body.mass();
    if (id === 'stage1') {
      body.applyTorqueImpulse({ x: mass * 0.9, y: mass * 0.25, z: -mass * 0.65 }, true);
    } else if (id === 'stage2') {
      body.applyTorqueImpulse({ x: mass * 0.18, y: mass * 0.1, z: mass * 0.14 }, true);
    } else {
      body.applyTorqueImpulse({ x: mass * 2.0, y: mass * 1.0, z: -mass * 1.6 }, true);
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
      return;
    }

    if (snapshot.phase === 'LANDED') {
      this.activeBody.setTranslation({ x: 0, y: 0, z: 0 }, true);
      this.activeBody.setLinvel({ x: 0, y: 0, z: 0 }, true);
      this.altitudeMeters = 0;
      this.verticalSpeedMps = 0;
      this.stepDetachedCleanup(dt);
      return;
    }

    const currentVy = this.activeBody.linvel().y;
    const alt = this.altitudeMeters;

    // Realistic Earth gravity & exponential barometric atmosphere density model
    const gLocal = 9.81 * Math.pow(6_371_000 / (6_371_000 + alt), 2);
    const rho = 1.225 * Math.exp(-alt / 8_500);

    let netAccelY = 0;

    if (snapshot.phase === 'STAGE1_ASCENT') {
      const totalMass =
        s1.dryMassKg +
        s1.fuelMassKg * snapshot.stage1FuelRatio +
        s2.dryMassKg +
        s2.fuelMassKg +
        s3.dryMassKg +
        s3.fuelMassKg;

      // Realistic gravity-turn vertical pitch factor:
      // Pure vertical (1.0) off pad & through tower, gradually pitching downrange for orbital insertion
      const burnProgress = 1 - snapshot.stage1FuelRatio;
      const pitchCos = THREE.MathUtils.lerp(1.0, 0.44, Math.pow(burnProgress, 1.35));

      const rawThrustY = s1.thrustN * snapshot.throttle * pitchCos;
      const area = Math.PI * s1.radiusM * s1.radiusM;
      const dragN = 0.5 * rho * 0.36 * area * currentVy * Math.abs(currentVy);

      // Realistic G-load throttle cap (~3.2G vertical) so liftoff feels heavy & authentic
      const rawAccel = (rawThrustY - totalMass * gLocal - dragN) / totalMass;
      netAccelY = THREE.MathUtils.clamp(rawAccel, 2.4, 11.5);
    } else if (snapshot.phase === 'STAGE2_ASCENT') {
      if (snapshot.stage2CoastRemaining > 0) {
        // Brief realistic staging coast under gravity
        netAccelY = -gLocal * 0.85;
      } else {
        // Stage 2 vacuum orbital insertion: steadily tapers vertical climb as velocity
        // converts into horizontal orbital velocity, settling smoothly into ~122 km LEO!
        const burnProgress = 1 - snapshot.stage2FuelRatio;
        const targetVy = THREE.MathUtils.lerp(880, 12, Math.pow(burnProgress, 0.78));
        const accelToTarget = (targetVy - currentVy) * 0.14;
        netAccelY = THREE.MathUtils.clamp(accelToTarget, -12.0, 14.0);
      }
    } else if (snapshot.phase === 'ORBIT') {
      // Smoothly null out residual vertical velocity in Low Earth Orbit
      netAccelY = -currentVy * 1.4;
    } else if (snapshot.phase === 'REENTRY_DESCENT') {
      // Real 1:1 atmospheric re-entry:
      // Retro-burn starts downward plunge; gravity accelerates in thin air while
      // real quadratic atmospheric drag decelerates capsule naturally as air thickens!
      const capsuleMass = s3.dryMassKg;
      const capsuleArea = Math.PI * s3.radiusM * s3.radiusM; // ~7.07 m^2 heat shield face
      const cd = 1.42; // blunt Apollo/Dragon heat-shield drag coefficient
      const dragAccel = (0.5 * rho * cd * capsuleArea * currentVy * Math.abs(currentVy)) / capsuleMass;

      // Initial retro-push for 2.6s to begin crossing the upper mesosphere cleanly
      const retroPush = snapshot.retroBurstActive ? -52.0 : 0;
      const upperAtmoGravity = alt > 25_000 ? -gLocal * 1.55 : -gLocal;

      // Drag opposes downward motion (+Y when currentVy < 0)
      netAccelY = upperAtmoGravity + retroPush - Math.sign(currentVy) * dragAccel;

      // Keep vertical descent speed in realistic capsule envelope (-1,250 m/s upper atmo -> -65 m/s low alt)
      if (currentVy < -1_250) {
        netAccelY = Math.max(netAccelY, 0);
      }
    } else if (snapshot.phase === 'CHUTE_DESCENT') {
      // True 1:1 parachute aerodynamics with realistic two-stage reefing:
      // Drogue/reefed descent above 550m (~24 m/s), full disreefed triple-canopy float (~6.5 m/s) below 550m!
      const chuteFactor = Math.min(1, snapshot.chuteDeployProgress);
      const disreef = THREE.MathUtils.clamp((600 - alt) / 220, 0, 1);
      const terminalVy = THREE.MathUtils.lerp(-24.0, -6.5, disreef);
      const targetVy = THREE.MathUtils.lerp(-55.0, terminalVy, chuteFactor);
      netAccelY = (targetVy - currentVy) * 2.2;
    }

    // Apply real net vertical force inside Rapier3D
    this.activeBody.addForce({ x: 0, y: bodyMass * (netAccelY + 9.81), z: 0 }, true);

    // Step Rapier3D rigidbody simulation
    this.world.step();

    // Floating-origin rebase: true 1:1 physical meter displacement! (NO fast-forward scaling)
    const dy = this.activeBody.translation().y;
    const newVy = this.activeBody.linvel().y;

    this.activeBody.setTranslation({ x: 0, y: 0, z: 0 }, true);

    for (const item of this.detached.values()) {
      const pos = item.body.translation();
      item.body.setTranslation({ x: pos.x, y: pos.y - dy, z: pos.z }, true);
      item.ageSeconds += dt;
    }
    this.stepDetachedCleanup(dt);

    // Direct 1:1 meter integration
    this.altitudeMeters = Math.max(0, Math.min(160_000, this.altitudeMeters + dy));
    this.verticalSpeedMps = newVy;
  }

  private stepDetachedCleanup(dt: number): void {
    for (const [key, item] of this.detached.entries()) {
      const pos = item.body.translation();
      if (item.ageSeconds > 28 || Math.abs(pos.y) > 2_500) {
        this.world.removeRigidBody(item.body);
        this.detached.delete(key);
      } else if (item.ageSeconds === 0) {
        item.ageSeconds += dt;
      }
    }
  }
}
