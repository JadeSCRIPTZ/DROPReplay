import { COL, GLIDE_SEC, HOLD_GAP_SEC, TRACK_STRIDE } from '@shared/constants';
import type { TrackSegment } from '@shared/types';
import { lerpAngleDeg } from './coords';

export interface PlayerSample {
  /** Unreal units (cm). */
  x: number;
  y: number;
  z: number;
  /** Degrees. */
  yaw: number;
  flags: number;
  /** Horizontal speed in cm/s (0 while holding position through a gap). */
  speed: number;
}

export const newSample = (): PlayerSample => ({ x: 0, y: 0, z: 0, yaw: 0, flags: 0, speed: 0 });

/**
 * Read access to the binary track buffer. Playback asks for "player p at time t"
 * 60 times per second per player, so lookups cache the last index and are
 * O(1) while time moves forward and O(log n) after a seek.
 */
export class TrackData {
  private readonly last: Int32Array;

  constructor(
    readonly buf: Float32Array,
    private readonly segments: TrackSegment[][],
  ) {
    this.last = new Int32Array(segments.length).fill(-1);
  }

  get playerCount(): number {
    return this.segments.length;
  }

  hasTrack(playerId: number): boolean {
    return (this.segments[playerId]?.length ?? 0) > 0;
  }

  private t(i: number): number {
    return this.buf[i * TRACK_STRIDE + COL.T]!;
  }

  /**
   * Fill `out` with the player's interpolated state at time `t`.
   * Returns false when the player has no data at `t` (before first sample,
   * after last, or inside a gap between segments). Never extrapolates.
   *
   * Interpolation policy: inside a segment, a gap longer than HOLD_GAP_SEC is
   * treated as "stood still, then moved": hold the previous sample and only
   * glide during the final GLIDE_SEC before the next sample.
   */
  sample(playerId: number, t: number, out: PlayerSample): boolean {
    const segs = this.segments[playerId];
    if (!segs || segs.length === 0) return false;

    let seg: TrackSegment | null = null;
    for (const s of segs) {
      if (t >= this.t(s.start) && t <= this.t(s.start + s.count - 1)) {
        seg = s;
        break;
      }
    }
    if (!seg) return false;

    const end = seg.start + seg.count - 1; // last sample index in segment
    let i = this.last[playerId]!;
    if (i < seg.start || i >= end || t < this.t(i) || t > this.t(i + 1)) {
      let lo = seg.start;
      let hi = end;
      while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (this.t(mid) <= t) lo = mid;
        else hi = mid - 1;
      }
      i = Math.min(lo, end - 1);
      this.last[playerId] = i;
    }

    const b = this.buf;
    const o0 = i * TRACK_STRIDE;
    const o1 = o0 + TRACK_STRIDE;
    const t0 = b[o0 + COL.T]!;
    const t1 = b[o1 + COL.T]!;
    const gap = t1 - t0;
    let a: number;
    let holding = false;
    if (gap <= 1e-6) a = 0;
    else if (gap > HOLD_GAP_SEC) {
      const glideStart = t1 - GLIDE_SEC;
      a = t <= glideStart ? 0 : (t - glideStart) / GLIDE_SEC;
      holding = a === 0;
    } else a = (t - t0) / gap;
    a = Math.min(1, Math.max(0, a));

    const x0 = b[o0 + COL.X]!, y0 = b[o0 + COL.Y]!, z0 = b[o0 + COL.Z]!;
    const x1 = b[o1 + COL.X]!, y1 = b[o1 + COL.Y]!, z1 = b[o1 + COL.Z]!;
    out.x = x0 + (x1 - x0) * a;
    out.y = y0 + (y1 - y0) * a;
    out.z = z0 + (z1 - z0) * a;
    out.yaw = lerpAngleDeg(b[o0 + COL.YAW]!, b[o1 + COL.YAW]!, a);
    out.flags = a < 1 ? b[o0 + COL.FLAGS]! : b[o1 + COL.FLAGS]!;
    if (holding || gap <= 1e-6) out.speed = 0;
    else {
      const span = gap > HOLD_GAP_SEC ? GLIDE_SEC : gap;
      out.speed = Math.hypot(x1 - x0, y1 - y0) / span;
    }
    return true;
  }

  firstTime(playerId: number): number | null {
    const s = this.segments[playerId]?.[0];
    return s ? this.t(s.start) : null;
  }

  lastTime(playerId: number): number | null {
    const segs = this.segments[playerId];
    const s = segs?.[segs.length - 1];
    return s ? this.t(s.start + s.count - 1) : null;
  }

  /**
   * Visit raw samples with time in [t0, t1] (oldest first). Used by trails.
   * `cb` receives UE x, y, z and a `breakBefore` flag marking a segment start.
   */
  forEachSample(playerId: number, t0: number, t1: number, cb: (x: number, y: number, z: number, breakBefore: boolean) => void): void {
    const segs = this.segments[playerId];
    if (!segs) return;
    for (const s of segs) {
      const first = this.t(s.start);
      const lastI = s.start + s.count - 1;
      if (this.t(lastI) < t0 || first > t1) continue;
      let lo = s.start;
      let hi = lastI;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (this.t(mid) < t0) lo = mid + 1;
        else hi = mid;
      }
      let firstEmitted = true;
      for (let i = lo; i <= lastI && this.t(i) <= t1; i++) {
        const o = i * TRACK_STRIDE;
        cb(this.buf[o + COL.X]!, this.buf[o + COL.Y]!, this.buf[o + COL.Z]!, firstEmitted);
        firstEmitted = false;
      }
    }
  }
}
