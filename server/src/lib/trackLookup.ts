import { COL, TRACK_STRIDE } from '../../../shared/src/constants';
import type { TrackSegment, Vec3 } from '../../../shared/src/types';

/**
 * Nearest recorded position of a player to time `t`, searching only the
 * player's own tracked segments. Returns null when the nearest sample is
 * further than `maxDeltaSec` away — we never extrapolate.
 */
export function nearestPosition(
  buf: Float32Array,
  segments: TrackSegment[],
  t: number,
  maxDeltaSec = 10,
): Vec3 | null {
  let best: { d: number; i: number } | null = null;
  for (const seg of segments) {
    let lo = seg.start;
    let hi = seg.start + seg.count - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (buf[mid * TRACK_STRIDE + COL.T]! < t) lo = mid + 1;
      else hi = mid;
    }
    for (const i of [lo - 1, lo]) {
      if (i < seg.start || i >= seg.start + seg.count) continue;
      const d = Math.abs(buf[i * TRACK_STRIDE + COL.T]! - t);
      if (!best || d < best.d) best = { d, i };
    }
  }
  if (!best || best.d > maxDeltaSec) return null;
  const o = best.i * TRACK_STRIDE;
  return { x: buf[o + COL.X]!, y: buf[o + COL.Y]!, z: buf[o + COL.Z]! };
}
