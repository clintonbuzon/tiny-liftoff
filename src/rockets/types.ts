import * as THREE from 'three';

export type PlumeStyle = 'kerolox' | 'hydrolox' | 'methalox' | 'solid';

export interface StageSpec {
  id: string;
  heightM: number;
  radiusM: number;
  dryMassKg: number;
  fuelMassKg: number;
  thrustN: number;
  burnSeconds: number;
  engineCount: number;
  plumeStyle: PlumeStyle;
  /** Local XZ offsets of engine nozzles relative to the stage's bottom center. */
  engineOffsets: ReadonlyArray<{ x: number; z: number; scale: number }>;
}

export interface RocketBuildResult {
  stage1: THREE.Group;
  stage2: THREE.Group;
  stage3: THREE.Group;
  parachutes: THREE.Group; // Hidden until CHUTE_DESCENT
  /** Optional handles for dynamic visual effects (kept generic for all future rockets). */
  handles?: {
    stage1NozzleGlow?: THREE.MeshStandardMaterial[];
    stage2NozzleGlow?: THREE.MeshStandardMaterial[];
    noseCap?: THREE.Object3D;
    noseCapY?: number;
    chuteMountY?: number;
    beaconPos?: { x: number; y: number; z: number };
    chuteCanopies?: THREE.Group[];
    /** Articulated separation clamp latch pivots around Stage 1/2 seam (rotate local rotation.z negatively to swing outward). */
    stage1Clamps?: THREE.Object3D[];
    /** Articulated separation clamp latch pivots around Stage 2/3 seam (rotate local rotation.z negatively to swing outward). */
    stage2Clamps?: THREE.Object3D[];
    /** Updates parachute ringsail cloth shader uniforms (time, airspeed, reef factor, sun direction) with zero allocations. */
    updateChuteCloth?: (
      timeSec: number,
      airspeedMps: number,
      reefFactor: number,
      sunDir: THREE.Vector3
    ) => void;
  };
}

export interface RocketSpec {
  id: string;
  name: string;
  stages: [StageSpec, StageSpec, StageSpec]; // Stage 1, Stage 2, Stage 3 Capsule
  /** Optional vertical center offset during CHUTE_DESCENT. */
  chuteCenterY?: number;
  /** Optional pad-local cryo vent origin for venting LOX vapor wisps. */
  cryoVentPos?: { x: number; y: number; z: number };
  /** Optional compact visual silhouette id for the PAD_IDLE rocket picker. */
  icon?: 'aurora3' | 'saturnV' | 'falcon9';
  buildMeshes(): RocketBuildResult;
}
