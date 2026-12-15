import { FLAG } from '@shared/constants';
import type { PlayerInfo } from '@shared/types';
import { newSample, type PlayerSample, type TrackData } from './trackData';

export type PlayerStatus = 'alive' | 'knocked' | 'skydiving' | 'gliding' | 'eliminated' | 'untracked' | 'nodata';

export const STATUS_LABEL: Record<PlayerStatus, string> = {
  alive: 'Alive',
  knocked: 'Knocked',
  skydiving: 'Skydiving',
  gliding: 'Gliding',
  eliminated: 'Eliminated',
  untracked: 'Not tracked',
  nodata: 'No data',
};

const scratch = newSample();

export function statusFromSample(p: PlayerInfo, t: number, present: boolean, s: PlayerSample): PlayerStatus {
  if (p.segments.length === 0) return p.eliminatedAt !== null && t >= p.eliminatedAt ? 'eliminated' : 'nodata';
  if (p.eliminatedAt !== null && t >= p.eliminatedAt) return 'eliminated';
  if (!present) return 'untracked';
  if (s.flags & FLAG.DBNO) return 'knocked';
  if (s.flags & FLAG.PARACHUTE) return 'gliding';
  if (s.flags & FLAG.SKYDIVING) return 'skydiving';
  return 'alive';
}

export function playerStatus(p: PlayerInfo, tracks: TrackData, t: number): PlayerStatus {
  const present = tracks.sample(p.id, t, scratch);
  return statusFromSample(p, t, present, scratch);
}
