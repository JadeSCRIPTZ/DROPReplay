/**
 * The single match clock. The viewer's render loop calls `tick()`; everything
 * else (players, storm, events, trails, timeline) reads `time`. There is no
 * second clock anywhere, so nothing can drift out of sync.
 *
 * `time` is deliberately NOT reactive: React components that need it poll it
 * through `usePlaybackTime`, which throttles re-renders.
 */
export const SPEEDS = [0.25, 0.5, 1, 2, 4] as const;
const MAX_FRAME_DT = 0.25;

export class PlaybackEngine {
  time = 0;
  duration = 0;
  speed = 1;
  playing = false;
  private readonly listeners = new Set<() => void>();

  setDuration(d: number): void {
    this.duration = Math.max(0, d);
    this.time = Math.min(this.time, this.duration);
    this.emit();
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit(): void {
    for (const l of this.listeners) l();
  }

  play(): void {
    if (this.duration <= 0) return;
    if (this.time >= this.duration - 1e-3) this.time = 0; // replay from start
    this.playing = true;
    this.emit();
  }

  pause(): void {
    this.playing = false;
    this.emit();
  }

  toggle(): void {
    if (this.playing) this.pause();
    else this.play();
  }

  setSpeed(s: number): void {
    this.speed = s;
    this.emit();
  }

  seek(t: number): void {
    this.time = Math.min(this.duration, Math.max(0, Number.isFinite(t) ? t : 0));
    this.emit();
  }

  seekBy(dt: number): void {
    this.seek(this.time + dt);
  }

  restart(): void {
    this.seek(0);
  }

  /** Advance by a real-time delta (seconds). Called once per rendered frame. */
  tick(dt: number): void {
    if (!this.playing) return;
    this.time += Math.min(dt, MAX_FRAME_DT) * this.speed;
    if (this.time >= this.duration) {
      this.time = this.duration;
      this.playing = false;
      this.emit();
    }
  }
}
