import type { ReplayEvent } from '@shared/types';

/** Events that count as "a player went out" for next/previous navigation. */
export const isElimLike = (e: ReplayEvent): boolean => e.type === 'elimination' || e.type === 'death';

export function nextEvent(events: ReplayEvent[], t: number, pred: (e: ReplayEvent) => boolean = isElimLike): ReplayEvent | null {
  for (const e of events) if (e.t > t + 0.05 && pred(e)) return e;
  return null;
}

export function prevEvent(events: ReplayEvent[], t: number, pred: (e: ReplayEvent) => boolean = isElimLike): ReplayEvent | null {
  for (let i = events.length - 1; i >= 0; i--) {
    const e = events[i]!;
    if (e.t < t - 0.5 && pred(e)) return e;
  }
  return null;
}

export const EVENT_COLOR: Record<ReplayEvent['type'], string> = {
  elimination: '#ff4d3d',
  knockdown: '#ffc233',
  death: '#b9a6ff',
  storm: '#45a8ff',
};

export const EVENT_LABEL: Record<ReplayEvent['type'], string> = {
  elimination: 'Elimination',
  knockdown: 'Knockdown',
  death: 'Death (derived)',
  storm: 'Storm',
};
