import { useEffect } from 'react';
import { isElimLike, nextEvent, prevEvent } from '../core/events';
import { newSample } from '../core/trackData';
import { SPEEDS } from '../core/playback';
import type { ReplayEvent } from '@shared/types';
import { engine } from '../state/engine';
import { CAMERA_MODES, useApp, type TrailMode } from '../state/store';
import { frame } from '../viewer/frameState';

const scratch = newSample();

/** Move the camera (free/top/follow modes) to a player's current position. */
export function focusPlayer(id: number, distance = 40): boolean {
  const { replay, requestFocus } = useApp.getState();
  if (!replay || !replay.tracks.sample(id, engine.time, scratch)) return false;
  requestFocus({ x: scratch.x, y: scratch.y, z: scratch.z }, distance);
  return true;
}

export function selectAndFocus(id: number): void {
  useApp.getState().select(id);
  focusPlayer(id);
}

/** Seek to an event, select the relevant player and frame the place it happened. */
export function jumpToEvent(e: ReplayEvent): void {
  const app = useApp.getState();
  engine.seek(e.t);
  const who = [e.targetId, e.actorId].find((id): id is number => id !== null && app.replay!.tracks.sample(id, e.t, scratch));
  if (who !== undefined) app.select(who);
  if (e.position) app.requestFocus(e.position, 45);
  else if (who !== undefined) focusPlayer(who, 45);
}

export function stepEvent(dir: 1 | -1): void {
  const app = useApp.getState();
  if (!app.replay) return;
  const e = dir === 1 ? nextEvent(app.replay.data.events, engine.time, isElimLike) : prevEvent(app.replay.data.events, engine.time, isElimLike);
  if (e) jumpToEvent(e);
}

/** Select the previous/next visible player (used by spectator navigation). */
export function cyclePlayer(dir: 1 | -1): void {
  const app = useApp.getState();
  const ids: number[] = [];
  for (let i = 0; i < frame.count; i++) ids.push(frame.ids[i]!);
  if (ids.length === 0) return;
  ids.sort((a, b) => a - b);
  const cur = app.selectedId === null ? -1 : ids.indexOf(app.selectedId);
  const next = ids[(cur + dir + ids.length) % ids.length]!;
  app.select(next);
  if (app.cameraMode === 'free' || app.cameraMode === 'top') focusPlayer(next);
}

const TRAIL_ORDER: TrailMode[] = ['off', 'selected', 'all'];

export function useHotkeys(): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName) || el.isContentEditable)) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const app = useApp.getState();
      switch (e.key) {
        case ' ': e.preventDefault(); engine.toggle(); break;
        case 'ArrowLeft': e.preventDefault(); engine.seekBy(e.shiftKey ? -30 : -5); break;
        case 'ArrowRight': e.preventDefault(); engine.seekBy(e.shiftKey ? 30 : 5); break;
        case ',': engine.pause(); engine.seekBy(-0.1); break;
        case '.': engine.pause(); engine.seekBy(0.1); break;
        case 'Home': engine.restart(); break;
        case 'n': case 'N': stepEvent(1); break;
        case 'p': case 'P': stepEvent(-1); break;
        case '[': cyclePlayer(-1); break;
        case ']': cyclePlayer(1); break;
        case 'f': case 'F': if (app.selectedId !== null) focusPlayer(app.selectedId); break;
        case 'r': case 'R': app.resetCamera(); break;
        case 'g': case 'G': app.set('showGrid', !app.showGrid); break;
        case 't': case 'T': app.set('trailMode', TRAIL_ORDER[(TRAIL_ORDER.indexOf(app.trailMode) + 1) % TRAIL_ORDER.length]!); break;
        case 'Escape': app.select(null); break;
        case '-': { const i = SPEEDS.indexOf(engine.speed as (typeof SPEEDS)[number]); engine.setSpeed(SPEEDS[Math.max(0, i - 1)] ?? 1); break; }
        case '=': case '+': { const i = SPEEDS.indexOf(engine.speed as (typeof SPEEDS)[number]); engine.setSpeed(SPEEDS[Math.min(SPEEDS.length - 1, i + 1)] ?? 1); break; }
        default: {
          const mode = CAMERA_MODES.find((m) => m.key === e.key);
          if (mode) app.setCameraMode(mode.id);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}
