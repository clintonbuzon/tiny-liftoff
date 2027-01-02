import { aurora3Spec } from './aurora3';
import { falcon9Spec } from './falcon9';
import { saturnVSpec } from './saturnV';
import type { RocketSpec } from './types';

export const ROCKET_REGISTRY: ReadonlyArray<RocketSpec> = [
  aurora3Spec,
  saturnVSpec,
  falcon9Spec,
];

export function getDefaultRocket(): RocketSpec {
  return ROCKET_REGISTRY[0];
}

export function getRocketById(id: string): RocketSpec {
  return ROCKET_REGISTRY.find((r) => r.id === id) ?? ROCKET_REGISTRY[0];
}
