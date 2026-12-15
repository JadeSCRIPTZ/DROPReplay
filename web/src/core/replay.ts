import type { ReplayData } from '@shared/types';
import { TrackData } from './trackData';

/** What the server (or the demo generator) hands to the viewer. */
export interface ReplayBundle {
  id: string;
  data: ReplayData;
  buffer: Float32Array;
}

export interface LoadedReplay extends ReplayBundle {
  tracks: TrackData;
}

export function loadBundle(b: ReplayBundle): LoadedReplay {
  return { ...b, tracks: new TrackData(b.buffer, b.data.players.map((p) => p.segments)) };
}
