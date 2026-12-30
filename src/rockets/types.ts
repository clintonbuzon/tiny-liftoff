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
    chuteCanopies?: THREE.Group[];
  };
}

export interface RocketSpec {
  id: string;
  name: string;
  stages: [StageSpec, StageSpec, StageSpec]; // Stage 1, Stage 2, Stage 3 Capsule
  buildMeshes(): RocketBuildResult;
}
