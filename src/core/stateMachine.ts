import type { RocketSpec } from '../rockets/types';

export type FlightPhase =
  | 'PAD_IDLE'
  | 'COUNTDOWN'
  | 'STAGE1_ASCENT'
  | 'STAGE2_ASCENT'
  | 'ORBIT'
  | 'REENTRY_DESCENT'
  | 'CHUTE_DESCENT'
  | 'LANDED';

export type PrimaryAction = 'LAUNCH' | 'STAGE' | 'LAND' | 'PARACHUTE' | 'RESET' | null;

export interface FlightEvent {
  type:
    | 'COUNTDOWN_TICK'
    | 'UMBILICAL_RETRACT'
    | 'ENGINE_IGNITION'
    | 'LIFTOFF'
    | 'STAGE1_SEPARATED'
    | 'STAGE2_IGNITION'
    | 'STAGE2_SEPARATED'
    | 'ORBIT_REACHED'
    | 'RETRO_BURN'
    | 'CHUTES_DEPLOYED'
    | 'SPLASHDOWN'
    | 'RESET';
  countdownNumber?: number;
}

export interface FlightSnapshot {
  phase: FlightPhase;
  phaseElapsed: number;
  countdownRemaining: number;
  countdownDisplay: number | null; // 3, 2, 1, or 0 ("LIFTOFF")
  stage1FuelRatio: number; // 1 -> 0
  stage2FuelRatio: number; // 1 -> 0
  stage2CoastRemaining: number; // brief safe clearance coast after Stage 1 sep
  throttle: number; // 0..1 active main engine throttle
  retroBurstActive: boolean;
  reentryHeat: number; // 0..1 glowing plasma intensity
  chuteDeployProgress: number; // 0..1 inflation progress
  stage1Attached: boolean;
  stage2Attached: boolean;
  umbilicalOpenProgress: number; // 0 closed -> 1 swung open
  primaryAction: PrimaryAction;
  primaryActionDisabled: boolean;
  altitudeMeters: number;
  verticalSpeedMps: number;
  pitchRad: number; // 0 = straight vertical up, Math.PI/2 = horizontal/sideways (+X east)
  downrangeMeters: number; // horizontal orbital arc distance traveled along Earth's surface
  horizontalSpeedMps: number; // horizontal velocity (reaches orbital speed in LEO!)
}

// Show STAGE button in final 14% fuel (~6.5s on Stage 1, ~4.9s on Stage 2)
// and auto-stage cleanly 0.3s after burnout so fire stays consistently lit during ascent.
const STAGE_PROMPT_FUEL_THRESHOLD = 0.14;
const AUTO_STAGE_DELAY_SEC = 0.3;
const STAGE2_COAST_SEC = 0.9;
const PARACHUTE_PROMPT_ALTITUDE_M = 9_000;
const AUTO_PARACHUTE_ALTITUDE_M = 1_100;

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

export class FlightStateMachine {
  private spec: RocketSpec;
  private phase: FlightPhase = 'PAD_IDLE';
  private phaseElapsed = 0;

  private countdownRemaining = 3.0;
  private lastCountdownInt = 4;
  private umbilicalTriggered = false;
  private ignitionTriggered = false;

  private stage1FuelRatio = 1;
  private stage2FuelRatio = 1;
  private burnoutTimer = 0;
  private stage2CoastRemaining = 0;
  private stage2Ignited = false;

  private chuteDeployProgress = 0;
  private umbilicalOpenProgress = 0;
  private reentryHeat = 0;

  private stage1Attached = true;
  private stage2Attached = true;

  private altitudeMeters = 0;
  private verticalSpeedMps = 0;
  private horizontalSpeedMps = 0;
  private downrangeMeters = 0;
  private pitchRad = 0;

  private pendingEvents: FlightEvent[] = [];

  constructor(spec: RocketSpec) {
    this.spec = spec;
  }

  public getPhase(): FlightPhase {
    return this.phase;
  }

  public drainEvents(): FlightEvent[] {
    if (this.pendingEvents.length === 0) return [];
    const out = this.pendingEvents;
    this.pendingEvents = [];
    return out;
  }

  public triggerPrimaryAction(): boolean {
    switch (this.phase) {
      case 'PAD_IDLE':
        this.startCountdown();
        return true;

      case 'STAGE1_ASCENT':
        if (this.stage1FuelRatio <= STAGE_PROMPT_FUEL_THRESHOLD) {
          this.separateStage1();
          return true;
        }
        return false;

      case 'STAGE2_ASCENT':
        if (this.stage2FuelRatio <= STAGE_PROMPT_FUEL_THRESHOLD) {
          this.separateStage2();
          return true;
        }
        return false;

      case 'ORBIT':
        this.startReentry();
        return true;

      case 'REENTRY_DESCENT':
        if (this.altitudeMeters <= PARACHUTE_PROMPT_ALTITUDE_M) {
          this.deployParachutes();
          return true;
        }
        return false;

      case 'LANDED':
        this.reset();
        return true;

      default:
        return false;
    }
  }

  public reset(): void {
    this.phase = 'PAD_IDLE';
    this.phaseElapsed = 0;
    this.countdownRemaining = 3.0;
    this.lastCountdownInt = 4;
    this.umbilicalTriggered = false;
    this.ignitionTriggered = false;
    this.stage1FuelRatio = 1;
    this.stage2FuelRatio = 1;
    this.burnoutTimer = 0;
    this.stage2CoastRemaining = 0;
    this.stage2Ignited = false;
    this.chuteDeployProgress = 0;
    this.umbilicalOpenProgress = 0;
    this.reentryHeat = 0;
    this.stage1Attached = true;
    this.stage2Attached = true;
    this.altitudeMeters = 0;
    this.verticalSpeedMps = 0;
    this.horizontalSpeedMps = 0;
    this.downrangeMeters = 0;
    this.pitchRad = 0;
    this.pendingEvents.push({ type: 'RESET' });
  }

  private startCountdown(): void {
    this.phase = 'COUNTDOWN';
    this.phaseElapsed = 0;
    this.countdownRemaining = 3.0;
    this.lastCountdownInt = 4;
    this.umbilicalTriggered = false;
    this.ignitionTriggered = false;
  }

  private separateStage1(): void {
    if (!this.stage1Attached) return;
    this.stage1Attached = false;
    this.phase = 'STAGE2_ASCENT';
    this.phaseElapsed = 0;
    this.burnoutTimer = 0;
    this.stage2CoastRemaining = STAGE2_COAST_SEC;
    this.stage2Ignited = false;
    this.pendingEvents.push({ type: 'STAGE1_SEPARATED' });
  }

  private separateStage2(): void {
    if (!this.stage2Attached) return;
    this.stage2Attached = false;
    this.phase = 'ORBIT';
    this.phaseElapsed = 0;
    this.burnoutTimer = 0;
    this.pendingEvents.push({ type: 'STAGE2_SEPARATED' });
    this.pendingEvents.push({ type: 'ORBIT_REACHED' });
  }

  private startReentry(): void {
    this.phase = 'REENTRY_DESCENT';
    this.phaseElapsed = 0;
    this.reentryHeat = 0;
    this.pendingEvents.push({ type: 'RETRO_BURN' });
  }

  private deployParachutes(): void {
    if (this.phase === 'CHUTE_DESCENT' || this.phase === 'LANDED') return;
    this.phase = 'CHUTE_DESCENT';
    this.phaseElapsed = 0;
    this.chuteDeployProgress = 0;
    this.reentryHeat = 0;
    this.pendingEvents.push({ type: 'CHUTES_DEPLOYED' });
  }

  public update(
    dt: number,
    altitudeMeters: number,
    verticalSpeedMps: number,
    horizontalSpeedMps = 0,
    downrangeMeters = 0,
    pitchRad = 0
  ): FlightSnapshot {
    this.altitudeMeters = altitudeMeters;
    this.verticalSpeedMps = verticalSpeedMps;
    this.horizontalSpeedMps = horizontalSpeedMps;
    this.downrangeMeters = downrangeMeters;
    this.pitchRad = pitchRad;
    this.phaseElapsed += dt;

    switch (this.phase) {
      case 'PAD_IDLE': {
        this.umbilicalOpenProgress = Math.max(0, this.umbilicalOpenProgress - dt * 1.5);
        break;
      }

      case 'COUNTDOWN': {
        this.countdownRemaining = Math.max(0, this.countdownRemaining - dt);
        const currentInt = Math.ceil(this.countdownRemaining);
        if (currentInt < this.lastCountdownInt && currentInt >= 1) {
          this.lastCountdownInt = currentInt;
          this.pendingEvents.push({ type: 'COUNTDOWN_TICK', countdownNumber: currentInt });
        }

        // Swing umbilical arms back starting at T-2
        if (this.countdownRemaining <= 2.05) {
          if (!this.umbilicalTriggered) {
            this.umbilicalTriggered = true;
            this.pendingEvents.push({ type: 'UMBILICAL_RETRACT' });
          }
          this.umbilicalOpenProgress = Math.min(1, this.umbilicalOpenProgress + dt * 0.95);
        }

        // Ignite Stage 1 main engines at T-1.2 for realistic spool-up thrust build
        if (this.countdownRemaining <= 1.2 && !this.ignitionTriggered) {
          this.ignitionTriggered = true;
          this.pendingEvents.push({ type: 'ENGINE_IGNITION' });
        }

        if (this.countdownRemaining <= 0) {
          this.phase = 'STAGE1_ASCENT';
          this.phaseElapsed = 0;
          this.burnoutTimer = 0;
          this.pendingEvents.push({ type: 'LIFTOFF' });
        }
        break;
      }

      case 'STAGE1_ASCENT': {
        this.umbilicalOpenProgress = Math.min(1, this.umbilicalOpenProgress + dt * 1.5);
        const burnDuration = this.spec.stages[0].burnSeconds;
        this.stage1FuelRatio = Math.max(0, this.stage1FuelRatio - dt / burnDuration);

        if (this.stage1FuelRatio <= 0) {
          this.burnoutTimer += dt;
          if (this.burnoutTimer >= AUTO_STAGE_DELAY_SEC) {
            this.separateStage1();
          }
        }
        break;
      }

      case 'STAGE2_ASCENT': {
        if (this.stage2CoastRemaining > 0) {
          this.stage2CoastRemaining = Math.max(0, this.stage2CoastRemaining - dt);
          if (this.stage2CoastRemaining === 0 && !this.stage2Ignited) {
            this.stage2Ignited = true;
            this.pendingEvents.push({ type: 'STAGE2_IGNITION' });
          }
        } else {
          const burnDuration = this.spec.stages[1].burnSeconds;
          this.stage2FuelRatio = Math.max(0, this.stage2FuelRatio - dt / burnDuration);
          if (this.stage2FuelRatio <= 0) {
            this.burnoutTimer += dt;
            if (this.burnoutTimer >= AUTO_STAGE_DELAY_SEC) {
              this.separateStage2();
            }
          }
        }
        break;
      }

      case 'ORBIT': {
        // Indefinite Low Earth Orbit until the player taps LAND
        this.reentryHeat = 0;
        break;
      }

      case 'REENTRY_DESCENT': {
        // High-speed orbital re-entry plasma heating peaking cleanly between 110 km and 28 km
        const totalSpeed = Math.hypot(verticalSpeedMps, horizontalSpeedMps);
        const speedNorm = Math.min(1, Math.pow(totalSpeed / 3_200, 0.85));
        const upperRamp = 1 - smoothstep(106_000, 140_000, altitudeMeters);
        const lowerFade = smoothstep(16_000, 32_000, altitudeMeters);
        const altBand = upperRamp * lowerFade;
        const targetHeat = Math.min(1, altBand * (0.2 + 0.8 * speedNorm));
        this.reentryHeat += (targetHeat - this.reentryHeat) * Math.min(1, dt * 3.8);

        // Kid-safe automatic parachute deploy floor so capsule never crashes
        if (altitudeMeters <= AUTO_PARACHUTE_ALTITUDE_M && this.phaseElapsed > 2.5) {
          this.deployParachutes();
        }
        break;
      }

      case 'CHUTE_DESCENT': {
        this.reentryHeat = Math.max(0, this.reentryHeat - dt * 4.5);
        this.chuteDeployProgress = Math.min(1, this.chuteDeployProgress + dt * 1.15);

        if (altitudeMeters <= 0.15 && this.phaseElapsed > 0.8) {
          this.phase = 'LANDED';
          this.phaseElapsed = 0;
          this.pendingEvents.push({ type: 'SPLASHDOWN' });
        }
        break;
      }

      case 'LANDED': {
        this.chuteDeployProgress = Math.max(0, this.chuteDeployProgress - dt * 0.5);
        break;
      }
    }

    return this.getSnapshot();
  }

  public getSnapshot(): FlightSnapshot {
    // Keep engine fire consistently lit throughout ignition, Stage 1 burn, and Stage 2 burn
    let throttle = 0;
    if (this.phase === 'COUNTDOWN' && this.ignitionTriggered) {
      throttle = Math.min(1, 0.25 + ((1.2 - this.countdownRemaining) / 1.0) * 0.75);
    } else if (this.phase === 'STAGE1_ASCENT') {
      throttle = 1;
    } else if (this.phase === 'STAGE2_ASCENT') {
      throttle = this.stage2CoastRemaining <= 0 ? 1 : 0;
    }

    let primaryAction: PrimaryAction = null;
    let primaryActionDisabled = false;

    switch (this.phase) {
      case 'PAD_IDLE':
        primaryAction = 'LAUNCH';
        break;
      case 'COUNTDOWN':
        primaryAction = 'LAUNCH';
        primaryActionDisabled = true;
        break;
      case 'STAGE1_ASCENT':
        if (this.stage1FuelRatio <= STAGE_PROMPT_FUEL_THRESHOLD) {
          primaryAction = 'STAGE';
        }
        break;
      case 'STAGE2_ASCENT':
        if (this.stage2FuelRatio <= STAGE_PROMPT_FUEL_THRESHOLD) {
          primaryAction = 'STAGE';
        }
        break;
      case 'ORBIT':
        primaryAction = 'LAND';
        break;
      case 'REENTRY_DESCENT':
        if (this.altitudeMeters <= PARACHUTE_PROMPT_ALTITUDE_M) {
          primaryAction = 'PARACHUTE';
        }
        break;
      case 'CHUTE_DESCENT':
        primaryAction = null;
        break;
      case 'LANDED':
        primaryAction = 'RESET';
        break;
    }

    let countdownDisplay: number | null = null;
    if (this.phase === 'COUNTDOWN') {
      countdownDisplay = Math.max(1, Math.ceil(this.countdownRemaining));
    } else if (this.phase === 'STAGE1_ASCENT' && this.phaseElapsed < 1.2) {
      countdownDisplay = 0; // "LIFTOFF!" flash
    }

    const retroBurstActive = this.phase === 'REENTRY_DESCENT' && this.phaseElapsed < 2.2;

    return {
      phase: this.phase,
      phaseElapsed: this.phaseElapsed,
      countdownRemaining: this.countdownRemaining,
      countdownDisplay,
      stage1FuelRatio: this.stage1FuelRatio,
      stage2FuelRatio: this.stage2FuelRatio,
      stage2CoastRemaining: this.stage2CoastRemaining,
      throttle,
      retroBurstActive,
      reentryHeat: this.reentryHeat,
      chuteDeployProgress: this.chuteDeployProgress,
      stage1Attached: this.stage1Attached,
      stage2Attached: this.stage2Attached,
      umbilicalOpenProgress: this.umbilicalOpenProgress,
      primaryAction,
      primaryActionDisabled,
      altitudeMeters: this.altitudeMeters,
      verticalSpeedMps: this.verticalSpeedMps,
      pitchRad: this.pitchRad,
      downrangeMeters: this.downrangeMeters,
      horizontalSpeedMps: this.horizontalSpeedMps,
    };
  }
}
