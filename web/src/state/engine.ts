import { useEffect, useState, useSyncExternalStore } from 'react';
import { PlaybackEngine } from '../core/playback';

/** The one and only match clock. */
export const engine = new PlaybackEngine();

/** Re-renders at most `maxHz` times per second while time changes. Never per frame. */
export function usePlaybackTime(maxHz = 12): number {
  const [t, setT] = useState(engine.time);
  useEffect(() => {
    let raf = 0;
    let last = 0;
    let lastT = Number.NaN;
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      if (now - last < 1000 / maxHz) return;
      last = now;
      if (engine.time !== lastT) {
        lastT = engine.time;
        setT(engine.time);
      }
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [maxHz]);
  return t;
}

interface EngineSnapshot {
  playing: boolean;
  speed: number;
  duration: number;
}
let snap: EngineSnapshot = { playing: false, speed: 1, duration: 0 };
const getSnap = (): EngineSnapshot => {
  if (snap.playing !== engine.playing || snap.speed !== engine.speed || snap.duration !== engine.duration) {
    snap = { playing: engine.playing, speed: engine.speed, duration: engine.duration };
  }
  return snap;
};

/** Reactive play/pause/speed/duration (changes rarely, so re-rendering is cheap). */
export function useEngineState(): EngineSnapshot {
  return useSyncExternalStore((fn) => engine.subscribe(fn), getSnap);
}
