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

const EARTH_RADIUS_M = 6_371_000;
const TARGET_ORBIT_ALTITUDE_M = 220_000; // 220 km Low Earth Orbit apogee
const TARGET_ORBIT_SPEED_MPS = 24_000; // ~7,800 m/s x 3x pacing so Earth visibly glides underneath
const TOWER_CLEAR_ALTITUDE_M = 450; // Pure vertical ascent until clearing tower + initial climb
const STAGE1_TARGET_PITCH_RAD = 1.05; // ~60 deg eastward gravity turn by Stage 1 MECO
const ORBIT_PITCH_RAD = Math.PI / 2; // 90 deg completely horizontal/sideways (+X east)

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = THREE.MathUtils.clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * Continuous 2D+6DOF Rapier3D parabolic orbital flight simulation (3x brisk pacing).
 * Active spacecraft integrates real vertical + horizontal forces in Rapier3D with
 * floating-origin rebasing, while detached stages & noseCap inherit exact tilted
 * orientation and velocity to tumble naturally in 6-DOF.
 */
export class FlightPhysics {
  private world!: RAPIER.World;
  private activeBody!: RAPIER.RigidBody;
  private detached = new Map<string, InternalDetachedBody>();
  private spec: RocketSpec;

  private altitudeMeters = 0;
  private verticalSpeedMps = 0;
  private horizontalSpeedMps = 0;
  private downrangeMeters = 0;
  private pitchRad = 0;

  private accumulator = 0;
  private readonly fixedDt = 1 / 60;

  // Reusable scratch objects for spawnDetachedStage (zero hot-path allocations)
  private readonly tmpVec = new THREE.Vector3();
  private readonly tmpSepVel = new THREE.Vector3();
  private readonly tmpTorque = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly zAxis = new THREE.Vector3(0, 0, 1);

  constructor(spec: RocketSpec) {
    this.spec = spec;
  }

  public setSpec(spec: RocketSpec): void {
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
      .enabledTranslations(true, true, false)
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
    this.horizontalSpeedMps = 0;
    this.downrangeMeters = 0;
    this.pitchRad = 0;
    this.accumulator = 0;
  }

  public getAltitudeMeters(): number {
    return this.altitudeMeters;
  }

  public getVerticalSpeedMps(): number {
    return this.verticalSpeedMps;
  }

  public getHorizontalSpeedMps(): number {
    return this.horizontalSpeedMps;
  }

  public getDownrangeMeters(): number {
    return this.downrangeMeters;
  }

  public getPitchRad(): number {
    return this.pitchRad;
  }

  public spawnDetachedStage(
    id: 'stage1' | 'stage2' | 'noseCap',
    localOffsetY: number,
    heightM: number,
    radiusM: number,
    inOrbit: boolean,
    initialQuaternion?: THREE.Quaternion
  ): void {
    const existing = this.detached.get(id);
    if (existing) {
      this.world.removeRigidBody(existing.body);
      this.detached.delete(id);
    }

    // Match the exact tilted rocket orientation (or fall back to current pitchRad around -Z)
    const q = initialQuaternion
      ? this.tmpQuat.copy(initialQuaternion)
      : this.tmpQuat.setFromAxisAngle(this.zAxis, -this.pitchRad);

    // Rotate COM offset from rocket-local Y axis into world space so separation has zero visual pop
    this.tmpVec.set(0, localOffsetY, 0).applyQuaternion(q);

    // Compute separation impulse in rocket-local frame, rotated to match current pitch angle
    if (id === 'noseCap') {
      this.tmpSepVel.set(2.2, 3.6, 1.3).applyQuaternion(q);
    } else if (inOrbit) {
      this.tmpSepVel.set(0.35, -2.1, -0.25).applyQuaternion(q);
    } else {
      this.tmpSepVel.set(0.75, -3.6, -0.55).applyQuaternion(q);
    }

    const activeVel = this.activeBody.linvel();
    const desc = RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(this.tmpVec.x, this.tmpVec.y, this.tmpVec.z)
      .setRotation({ x: q.x, y: q.y, z: q.z, w: q.w })
      .setLinvel(
        activeVel.x + this.tmpSepVel.x,
        activeVel.y + this.tmpSepVel.y,
        this.tmpSepVel.z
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
      this.tmpTorque.set(mass * 0.36, mass * 0.14, -mass * 0.28).applyQuaternion(q);
    } else if (id === 'stage2') {
      this.tmpTorque.set(mass * 0.10, mass * 0.05, mass * 0.08).applyQuaternion(q);
    } else {
      this.tmpTorque.set(mass * 1.1, mass * 0.55, -mass * 0.9).applyQuaternion(q);
    }
    body.applyTorqueImpulse({ x: this.tmpTorque.x, y: this.tmpTorque.y, z: this.tmpTorque.z }, true);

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
      this.horizontalSpeedMps = 0;
      this.downrangeMeters = 0;
      this.pitchRad = 0;
      return;
    }

    if (snapshot.phase === 'LANDED') {
      this.activeBody.setTranslation({ x: 0, y: 0, z: 0 }, true);
      this.activeBody.setLinvel({ x: 0, y: 0, z: 0 }, true);
      this.altitudeMeters = 0;
      this.verticalSpeedMps = 0;
      this.horizontalSpeedMps = 0;
      this.pitchRad += (0 - this.pitchRad) * Math.min(1, dt * 6.0);
      this.stepDetachedCleanup(dt);
      return;
    }

    const activeVel = this.activeBody.linvel();
    const currentVx = activeVel.x;
    const currentVy = activeVel.y;
    const alt = this.altitudeMeters;

    // Realistic Earth gravity & exponential barometric atmosphere density model
    const gLocal = 9.81 * Math.pow(EARTH_RADIUS_M / (EARTH_RADIUS_M + alt), 2);
    const rho = 1.225 * Math.exp(-alt / 8_500);

    let netAccelX = 0;
    let netAccelY = 0;

    if (snapshot.phase === 'STAGE1_ASCENT') {
      const totalMass =
        s1.dryMassKg +
        s1.fuelMassKg * snapshot.stage1FuelRatio +
        s2.dryMassKg +
        s2.fuelMassKg +
        s3.dryMassKg +
        s3.fuelMassKg;

      const burnProgress = 1 - snapshot.stage1FuelRatio;

      // Pure vertical tower clearance (0 m -> 450 m, ~3.2s), then smooth eastward parabolic gravity turn -> ~60 deg
      let targetPitch = 0;
      if (alt >= TOWER_CLEAR_ALTITUDE_M) {
        const turnFrac = THREE.MathUtils.clamp((burnProgress - 0.065) / 0.935, 0, 1);
        targetPitch = STAGE1_TARGET_PITCH_RAD * Math.pow(turnFrac, 0.65);
      }
      this.pitchRad += (targetPitch - this.pitchRad) * Math.min(1, dt * 3.5);

      // Crisp 3x-paced thrust acceleration from real F/m with smooth aerospace max-G throttle shaping
      const rawThrustAccel = (s1.thrustN * 3.0 * snapshot.throttle) / totalMass;
      const gCap = THREE.MathUtils.lerp(128, 90, smoothstep(0.14, 0.88, burnProgress));
      const thrustAccel = Math.min(rawThrustAccel, gCap);

      const area = Math.PI * s1.radiusM * s1.radiusM;
      const speed = Math.hypot(currentVx, currentVy);
      const dragAccel = (0.5 * rho * 0.25 * area * speed * speed) / totalMass;
      const dragX = speed > 0.1 ? (dragAccel * currentVx) / speed : 0;
      const dragY = speed > 0.1 ? (dragAccel * currentVy) / speed : 0;

      // Thrust vector along (sin(pitchRad), cos(pitchRad)) + 3x gravity pull for authentic parabolic arc
      netAccelX = thrustAccel * Math.sin(this.pitchRad) - dragX;
      netAccelY = thrustAccel * Math.cos(this.pitchRad) - gLocal * 3.95 - dragY;
    } else if (snapshot.phase === 'STAGE2_ASCENT') {
      const spool = THREE.MathUtils.clamp(snapshot.throttle, 0, 1);
      if (spool <= 0.001) {
        // Pure zero-thrust separation coast matching detached Stage 1's 1G free-fall so Stage 1
        // glides smoothly away at ~3.6 m/s in full view before Stage 2 vacuum ignition!
        netAccelX = 0;
        netAccelY = -gLocal;
      } else {
        const burnProgress = 1 - snapshot.stage2FuelRatio;
        const remainingBurnSec = Math.max(0.6, snapshot.stage2FuelRatio * s2.burnSeconds);

        // Smoothly tilt from ~60 deg -> 90 deg (Math.PI / 2, completely horizontal/sideways!)
        const targetPitch = THREE.MathUtils.lerp(
          STAGE1_TARGET_PITCH_RAD,
          ORBIT_PITCH_RAD,
          Math.pow(burnProgress, 0.72)
        );
        this.pitchRad += (targetPitch - this.pitchRad) * Math.min(1, dt * 3.8 * spool);

        // Closed-loop Powered Explicit Guidance (PEG) to arc smoothly into 220 km apogee with vy -> 0
        const altErr = Math.max(0, TARGET_ORBIT_ALTITUDE_M - alt);
        const desiredVy = THREE.MathUtils.clamp((2.0 * altErr) / remainingBurnSec, 0, 7_200);
        const gainY = THREE.MathUtils.lerp(0.55, 2.5, smoothstep(0, 1, burnProgress));
        const poweredAccelY = THREE.MathUtils.clamp((desiredVy - currentVy) * gainY, -540, 480);

        // Horizontal acceleration to ~24,000 m/s (3x orbital speed) so Earth visibly glides underneath
        const totalMass = s2.dryMassKg + s2.fuelMassKg * snapshot.stage2FuelRatio + s3.dryMassKg + s3.fuelMassKg;
        const baseHorizAccel = ((s2.thrustN * 3.0) / totalMass) * Math.sin(this.pitchRad) * 2.6;
        const vxErr = TARGET_ORBIT_SPEED_MPS - currentVx;
        const guidedAx = vxErr / Math.max(1.2, remainingBurnSec);
        const poweredAccelX = THREE.MathUtils.clamp(
          THREE.MathUtils.lerp(baseHorizAccel, guidedAx * 1.15, smoothstep(0.12, 0.82, burnProgress)),
          0,
          1_250
        );

        // Smoothly blend from free-fall coast to full vacuum thrust over the 0.95s spool-up
        netAccelY = THREE.MathUtils.lerp(-gLocal, poweredAccelY, spool);
        netAccelX = poweredAccelX * spool;
      }
    } else if (snapshot.phase === 'ORBIT') {
      // Indefinite circular Low Earth Orbit (~220 km, completely sideways at Math.PI / 2, ~24,000 m/s east)
      this.pitchRad += (ORBIT_PITCH_RAD - this.pitchRad) * Math.min(1, dt * 3.5);
      netAccelY = (TARGET_ORBIT_ALTITUDE_M - alt) * 0.8 - currentVy * 2.0;
      netAccelX = (TARGET_ORBIT_SPEED_MPS - currentVx) * 1.5;
    } else if (snapshot.phase === 'REENTRY_DESCENT') {
      // Retro-burn fires for 2.2s shedding orbital velocity & plunging into atmospheric corridor;
      // heat-shield-forward plasma braking peaks across 110 km -> 28 km, then straightens upright to terminal descent!
      const capsuleMass = s3.dryMassKg;
      const capsuleArea = Math.PI * s3.radiusM * s3.radiusM;
      const cd = 1.42; // Blunt Apollo/Dragon heat shield drag coefficient
      const speed = Math.hypot(currentVx, currentVy);

      // Upper-mesosphere tenuous aerobraking bridge + barometric sea-level atmosphere
      const upperRho = 0.0014 * Math.exp(-Math.max(0, alt - 54_000) / 16_000);
      const effRho = rho + upperRho;
      const dragDecel = (0.5 * effRho * cd * capsuleArea * speed * speed) / capsuleMass;
      const dragX = speed > 0.1 ? (dragDecel * currentVx) / speed : 0;
      const dragY = speed > 0.1 ? (dragDecel * currentVy) / speed : 0;

      const retroAx = snapshot.retroBurstActive ? -4_400 : 0;
      const retroAy = snapshot.retroBurstActive ? -5_400 : 0;

      // 3x-paced vacuum plunge gravity transitioning to 1G in thick lower air (~35-38s total re-entry)
      const gravMult = THREE.MathUtils.lerp(1.0, 88.0, smoothstep(10_000, 95_000, alt));
      netAccelX = retroAx - dragX;
      netAccelY = -gLocal * gravMult + retroAy - dragY;

      if (currentVy < -15_000) {
        netAccelY = Math.max(netAccelY, 0);
      }

      // Smooth lower-atmosphere subsonic aerodynamic braking (36 km -> 1.1 km)
      if (alt < 36_000) {
        const lowBlend = smoothstep(36_000, 14_000, alt);
        let desiredVy: number;
        if (alt >= 6_000) {
          const u = THREE.MathUtils.clamp((alt - 6_000) / (36_000 - 6_000), 0, 1);
          desiredVy = -THREE.MathUtils.lerp(560, 7_600, Math.pow(u, 1.32));
        } else {
          const u = THREE.MathUtils.clamp((alt - 1_100) / (6_000 - 1_100), 0, 1);
          desiredVy = -THREE.MathUtils.lerp(105, 560, Math.pow(u, 1.25));
        }
        netAccelY = THREE.MathUtils.lerp(netAccelY, (desiredVy - currentVy) * 3.0, lowBlend);
        netAccelX = THREE.MathUtils.lerp(netAccelX, -currentVx * 3.5, smoothstep(36_000, 16_000, alt));
      }

      // Prevent drag or retro-burn from reversing horizontal velocity negative
      if (currentVx + netAccelX * dt < 0) {
        netAccelX = -currentVx / dt;
      }

      // Rotate heat shield (-Y) directly into velocity vector (vx > 0, vy < 0), straightening cleanly to 0 as vx -> 0!
      const targetPitch = -Math.atan2(Math.max(0, currentVx), Math.max(60, -currentVy));
      const rotRate = snapshot.retroBurstActive ? 1.8 : 2.8;
      this.pitchRad += (targetPitch - this.pitchRad) * Math.min(1, dt * rotRate);
    } else if (snapshot.phase === 'CHUTE_DESCENT') {
      // Smooth 3x-paced two-stage reefed parachute descent:
      // ~48 m/s above 700 m (with thin-air boost only if popped very high up) -> ~14 m/s below 700 m to 0 m splashdown
      const chuteFactor = Math.min(1, snapshot.chuteDeployProgress);
      const disreef = THREE.MathUtils.clamp((700 - alt) / 420, 0, 1);
      const highAltThinAirBoost = THREE.MathUtils.clamp((alt - 1_100) / 7_900, 0, 1) * 140;
      const terminalVy = THREE.MathUtils.lerp(-(48.0 + highAltThinAirBoost), -14.0, disreef);
      const entryVy = Math.max(currentVy, -95.0);
      const targetVy = THREE.MathUtils.lerp(entryVy, terminalVy, chuteFactor);

      netAccelY = (targetVy - currentVy) * 3.0;
      netAccelX = -currentVx * 3.8;
      if (currentVx + netAccelX * dt < 0) {
        netAccelX = -currentVx / dt;
      }
      this.pitchRad += (0 - this.pitchRad) * Math.min(1, dt * 4.0);
    }

    // Apply real 2D vector force inside Rapier3D (compensating Rapier's -9.81 Y world gravity)
    this.activeBody.addForce(
      { x: bodyMass * netAccelX, y: bodyMass * (netAccelY + 9.81), z: 0 },
      true
    );

    // Step Rapier3D rigidbody simulation
    this.world.step();

    // Floating-origin rebase in BOTH X (downrange) and Y (altitude)
    const trans = this.activeBody.translation();
    const vel = this.activeBody.linvel();
    const dx = Math.max(0, trans.x);
    const dy = trans.y;
    const newVx = Math.max(0, vel.x);
    let newVy = vel.y;

    this.activeBody.setTranslation({ x: 0, y: 0, z: 0 }, true);
    if (vel.x < 0) {
      this.activeBody.setLinvel({ x: 0, y: vel.y, z: 0 }, true);
    }

    for (const item of this.detached.values()) {
      const pos = item.body.translation();
      item.body.setTranslation({ x: pos.x - dx, y: pos.y - dy, z: pos.z }, true);
      item.ageSeconds += dt;
    }
    this.stepDetachedCleanup(dt);

    // Direct physical integration for altitude (0..260 km) and indefinite orbital downrange
    const nextAlt = this.altitudeMeters + dy;
    if (nextAlt <= 0) {
      this.altitudeMeters = 0;
      if (newVy < 0) {
        newVy = 0;
        this.activeBody.setLinvel({ x: newVx, y: 0, z: 0 }, true);
      }
    } else {
      this.altitudeMeters = Math.min(260_000, nextAlt);
    }

    this.downrangeMeters += dx;
    this.horizontalSpeedMps = newVx;
    this.verticalSpeedMps = newVy;
  }

  private stepDetachedCleanup(dt: number): void {
    for (const [key, item] of this.detached.entries()) {
      const pos = item.body.translation();
      if (item.ageSeconds > 36 || Math.abs(pos.y) > 4_500) {
        this.world.removeRigidBody(item.body);
        this.detached.delete(key);
      } else if (item.ageSeconds === 0) {
        item.ageSeconds += dt;
      }
    }
  }
}
