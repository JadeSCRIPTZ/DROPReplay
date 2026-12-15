import type { StormPhase, Vec3 } from '@shared/types';

export interface Circle {
  center: Vec3;
  radius: number;
}

export interface StormState {
  /** The storm edge right now (what damages players). */
  current: Circle | null;
  /** The next safe zone, once it has been announced and until it is reached. */
  next: Circle | null;
  /** 0-based phase index of `current`, or -1 before the first shrink. */
  phase: number;
  shrinking: boolean;
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Storm circle at replay time `t`, using only the replay's own phase data. */
export function stormAt(phases: StormPhase[], t: number): StormState {
  if (phases.length === 0) return { current: null, next: null, phase: -1, shrinking: false };

  let idx = -1;
  for (let i = 0; i < phases.length; i++) if (phases[i]!.shrinkStart <= t) idx = i;

  let current: Circle;
  let shrinking = false;
  if (idx === -1) {
    const p = phases[0]!;
    current = { center: p.fromCenter, radius: p.fromRadius };
  } else {
    const p = phases[idx]!;
    const span = p.shrinkEnd - p.shrinkStart;
    const a = span <= 1e-6 ? 1 : Math.min(1, Math.max(0, (t - p.shrinkStart) / span));
    shrinking = a > 0 && a < 1;
    current = {
      center: { x: lerp(p.fromCenter.x, p.toCenter.x, a), y: lerp(p.fromCenter.y, p.toCenter.y, a), z: lerp(p.fromCenter.z, p.toCenter.z, a) },
      radius: lerp(p.fromRadius, p.toRadius, a),
    };
  }

  // Next zone: the latest announced phase that has not finished shrinking.
  let next: Circle | null = null;
  for (let i = 0; i < phases.length; i++) {
    const p = phases[i]!;
    const announced = p.announcedAt ?? p.shrinkStart - 1;
    if (announced <= t && t < p.shrinkEnd) next = { center: p.toCenter, radius: p.toRadius };
  }
  return { current, next, phase: idx, shrinking };
}
