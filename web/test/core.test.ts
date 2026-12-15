import { describe, expect, it } from 'vitest';
import { COL, FLAG, GLIDE_SEC, HOLD_GAP_SEC, TRACK_STRIDE } from '@shared/constants';
import { lerpAngleDeg, threeToUe, ueToThree, ueYawToThreeRotY } from '../src/core/coords';
import { generateDemo } from '../src/core/demo';
import { nextEvent, prevEvent } from '../src/core/events';
import { PlaybackEngine } from '../src/core/playback';
import { loadBundle } from '../src/core/replay';
import { stormAt } from '../src/core/storm';
import { TrackData, newSample } from '../src/core/trackData';
import type { StormPhase } from '@shared/types';

describe('coordinate conversion (single source of truth)', () => {
  it('maps UE north (+X) to Three -Z and UE east (+Y) to Three +X, in metres', () => {
    const near = (a: { x: number; y: number; z: number }, x: number, y: number, z: number) => {
      expect(a.x).toBeCloseTo(x); expect(a.y).toBeCloseTo(y); expect(a.z).toBeCloseTo(z);
    };
    near(ueToThree(100, 0, 0), 0, 0, -1);
    near(ueToThree(0, 100, 0), 1, 0, 0);
    near(ueToThree(0, 0, 100), 0, 1, 0);
  });
  it('round-trips', () => {
    const t = ueToThree(1234, -5678, 910);
    const b = threeToUe(t.x, t.y, t.z);
    expect(b.x).toBeCloseTo(1234); expect(b.y).toBeCloseTo(-5678); expect(b.z).toBeCloseTo(910);
  });
  it('keeps the physical scene unmirrored: in right-handed Three, east x north = up', () => {
    // UE is left-handed, so the linear map has determinant -1 by necessity. What
    // must hold is that the result is a valid right-handed world with the same
    // compass directions.
    const east = ueToThree(0, 1, 0), north = ueToThree(1, 0, 0);
    const cross = { x: east.y * north.z - east.z * north.y, y: east.z * north.x - east.x * north.z, z: east.x * north.y - east.y * north.x };
    expect(cross.y).toBeGreaterThan(0); // +Y = up
    expect(Math.abs(cross.x)).toBeLessThan(1e-12); expect(Math.abs(cross.z)).toBeLessThan(1e-12);
  });
  it('turns UE yaw into the Three rotation that faces the same compass direction', () => {
    // A model faces -Z (north) at rotation.y = 0. Forward after rotY is (-sin, 0, -cos).
    const fwd = (rotY: number) => ({ x: -Math.sin(rotY), z: -Math.cos(rotY) });
    const north = fwd(ueYawToThreeRotY(0));
    expect(north.x).toBeCloseTo(0); expect(north.z).toBeCloseTo(-1); // north
    const east = fwd(ueYawToThreeRotY(90));
    expect(east.x).toBeCloseTo(1); expect(east.z).toBeCloseTo(0); // yaw 90 = +Y = east
  });
  it('interpolates angles along the shortest arc', () => {
    expect(lerpAngleDeg(350, 10, 0.5)).toBeCloseTo(360);
    expect(lerpAngleDeg(10, 350, 0.5)).toBeCloseTo(0);
  });
});

/** Build a TrackData from raw rows: [t,x,y,z,yaw,flags] per sample, one player. */
function track(rows: number[][], segs: { start: number; count: number }[]) {
  const buf = new Float32Array(rows.length * TRACK_STRIDE);
  rows.forEach((r, i) => buf.set(r, i * TRACK_STRIDE));
  return new TrackData(buf, [segs]);
}

describe('TrackData.sample', () => {
  const td = track(
    [[0, 0, 0, 0, 0, 0], [1, 100, 0, 0, 90, 0], [2, 200, 0, 0, 90, FLAG.DBNO]],
    [{ start: 0, count: 3 }],
  );
  const s = newSample();

  it('interpolates linearly between samples', () => {
    expect(td.sample(0, 0.5, s)).toBe(true);
    expect(s.x).toBeCloseTo(50);
    expect(s.yaw).toBeCloseTo(45);
    expect(s.speed).toBeCloseTo(100);
  });
  it('never extrapolates before the first or after the last sample', () => {
    expect(td.sample(0, -0.01, s)).toBe(false);
    expect(td.sample(0, 2.01, s)).toBe(false);
  });
  it('returns exact values on sample boundaries, including the last one', () => {
    expect(td.sample(0, 2, s)).toBe(true);
    expect(s.x).toBeCloseTo(200);
    expect(s.flags & FLAG.DBNO).toBeTruthy();
  });
  it('gives the same answer regardless of seek order (seek backwards/forwards safe)', () => {
    const order = [1.7, 0.2, 1.1, 0.9, 1.7, 0.0, 2.0, 0.3];
    const first = new Map<number, number>();
    for (const t of order) {
      td.sample(0, t, s);
      if (!first.has(t)) first.set(t, s.x);
      else expect(s.x).toBeCloseTo(first.get(t)!, 6);
    }
    const fresh = track([[0, 0, 0, 0, 0, 0], [1, 100, 0, 0, 90, 0], [2, 200, 0, 0, 90, FLAG.DBNO]], [{ start: 0, count: 3 }]);
    for (const t of order) { fresh.sample(0, t, s); expect(s.x).toBeCloseTo(t * 100, 3); }
  });
  it('hides the player between segments (despawn) and shows them again after', () => {
    const t2 = track(
      [[0, 0, 0, 0, 0, 0], [1, 10, 0, 0, 0, 0], [10, 500, 0, 0, 0, 0], [11, 510, 0, 0, 0, 0]],
      [{ start: 0, count: 2 }, { start: 2, count: 2 }],
    );
    expect(t2.sample(0, 5, s)).toBe(false);
    expect(t2.sample(0, 10.5, s)).toBe(true);
    expect(s.x).toBeCloseTo(505);
    expect(t2.sample(0, 0.5, s)).toBe(true);
  });
  it('holds position through long gaps and only glides at the end (no fake slow drift)', () => {
    const gap = HOLD_GAP_SEC + 8;
    const t3 = track([[0, 0, 0, 0, 0, 0], [gap, 1000, 0, 0, 0, 0]], [{ start: 0, count: 2 }]);
    t3.sample(0, gap / 2, s);
    expect(s.x).toBe(0); expect(s.speed).toBe(0);
    t3.sample(0, gap - GLIDE_SEC / 2, s);
    expect(s.x).toBeCloseTo(500);
    t3.sample(0, gap, s);
    expect(s.x).toBeCloseTo(1000);
  });
  it('reports no data for players without a track', () => {
    const empty = new TrackData(new Float32Array(0), [[]]);
    expect(empty.sample(0, 1, s)).toBe(false);
    expect(empty.hasTrack(0)).toBe(false);
  });
  it('forEachSample visits only the requested window, flagging segment starts', () => {
    const t4 = track(
      [[0, 0, 0, 0, 0, 0], [1, 1, 0, 0, 0, 0], [2, 2, 0, 0, 0, 0], [10, 9, 0, 0, 0, 0], [11, 10, 0, 0, 0, 0]],
      [{ start: 0, count: 3 }, { start: 3, count: 2 }],
    );
    const seen: [number, boolean][] = [];
    t4.forEachSample(0, 1, 10.5, (x, _y, _z, brk) => seen.push([x, brk]));
    expect(seen).toEqual([[1, true], [2, false], [9, true]]);
  });
});

describe('PlaybackEngine', () => {
  it('advances by dt * speed and stops at the end', () => {
    const e = new PlaybackEngine();
    e.setDuration(10); e.setSpeed(2); e.play();
    e.tick(0.1); expect(e.time).toBeCloseTo(0.2);
    e.tick(100); // a long stall (background tab) is clamped, never jumps the match
    expect(e.time).toBeLessThan(1);
    e.seek(9.9); e.tick(0.2);
    expect(e.time).toBe(10); expect(e.playing).toBe(false);
  });
  it('clamps seeks and restarts from the beginning when played at the end', () => {
    const e = new PlaybackEngine();
    e.setDuration(5);
    e.seek(99); expect(e.time).toBe(5);
    e.seek(-3); expect(e.time).toBe(0);
    e.seek(5); e.play(); expect(e.time).toBe(0);
    e.seek(NaN); expect(e.time).toBe(0);
  });
  it('does not advance while paused and notifies subscribers', () => {
    const e = new PlaybackEngine();
    let n = 0; const off = e.subscribe(() => n++);
    e.setDuration(10); e.tick(1); expect(e.time).toBe(0);
    e.play(); e.pause(); expect(n).toBeGreaterThanOrEqual(3);
    off(); const before = n; e.toggle(); expect(n).toBe(before);
  });
});

describe('stormAt', () => {
  const phases: StormPhase[] = [
    { index: 0, announcedAt: 10, shrinkStart: 100, shrinkEnd: 200, fromCenter: { x: 0, y: 0, z: 0 }, fromRadius: 1000, toCenter: { x: 100, y: 0, z: 0 }, toRadius: 500 },
    { index: 1, announcedAt: 210, shrinkStart: 300, shrinkEnd: 360, fromCenter: { x: 100, y: 0, z: 0 }, fromRadius: 500, toCenter: { x: 100, y: 100, z: 0 }, toRadius: 200 },
  ];
  it('returns null circles without data', () => {
    expect(stormAt([], 5).current).toBeNull();
  });
  it('holds the initial circle before the first shrink and shows the announced next zone', () => {
    const s = stormAt(phases, 50);
    expect(s.current!.radius).toBe(1000);
    expect(s.next!.radius).toBe(500);
    expect(s.phase).toBe(-1);
  });
  it('interpolates while shrinking and flags it', () => {
    const s = stormAt(phases, 150);
    expect(s.current!.radius).toBeCloseTo(750);
    expect(s.current!.center.x).toBeCloseTo(50);
    expect(s.shrinking).toBe(true);
  });
  it('settles at the target between phases', () => {
    const s = stormAt(phases, 205);
    expect(s.current!.radius).toBe(500);
    expect(s.shrinking).toBe(false);
    expect(s.next).toBeNull(); // phase 1 not announced yet
  });
});

describe('demo mode', () => {
  const bundle = generateDemo();
  const { data, buffer } = bundle;
  const replay = loadBundle(bundle);

  it('is clearly labelled synthetic everywhere', () => {
    expect(data.meta.source).toBe('demo');
    expect(data.meta.fileName).toMatch(/DEMO/);
    expect(data.warnings[0]).toMatch(/synthetic/i);
    expect(data.ground?.source).toBe('procedural');
    expect(data.events.every((e) => e.source === 'demo')).toBe(true);
  });
  it('is deterministic', () => {
    const again = generateDemo();
    expect(again.data.events.length).toBe(data.events.length);
    expect(again.buffer[1234]).toBe(buffer[1234]);
  });
  it('has finite, time-ordered samples inside valid segments', () => {
    for (const v of buffer) expect(Number.isFinite(v)).toBe(true);
    for (const p of data.players) {
      for (const s of p.segments) {
        expect(s.count).toBeGreaterThan(1);
        for (let i = 1; i < s.count; i++) {
          const o = (s.start + i) * TRACK_STRIDE;
          expect(buffer[o + COL.T]!).toBeGreaterThan(buffer[o - TRACK_STRIDE + COL.T]!);
        }
      }
    }
  });
  it('exercises every pawn state the viewer renders', () => {
    const seen = new Set<number>();
    for (let i = 0; i < data.sampleCount; i++) seen.add(buffer[i * TRACK_STRIDE + COL.FLAGS]!);
    const any = (bit: number) => [...seen].some((f) => f & bit);
    for (const bit of [FLAG.SKYDIVING, FLAG.PARACHUTE, FLAG.DBNO, FLAG.DYING, FLAG.CROUCHED, FLAG.VEHICLE]) expect(any(bit)).toBe(true);
  });
  it('has linked elimination/knockdown events and storm events, sorted by time', () => {
    const elim = data.events.filter((e) => e.type === 'elimination');
    expect(elim.length).toBeGreaterThan(20);
    expect(data.events.some((e) => e.type === 'knockdown')).toBe(true);
    expect(data.events.filter((e) => e.type === 'storm').length).toBe(data.storm.length);
    for (let i = 1; i < data.events.length; i++) expect(data.events[i]!.t).toBeGreaterThanOrEqual(data.events[i - 1]!.t);
    for (const e of elim) {
      expect(e.targetId).not.toBeNull();
      expect(data.players[e.targetId!]!.eliminatedAt).toBe(e.t);
    }
  });
  it('removes eliminated players from the match after their elimination', () => {
    const s = newSample();
    for (const e of data.events.filter((x) => x.type === 'elimination')) {
      expect(replay.tracks.sample(e.targetId!, e.t - 0.2, s)).toBe(true);
      expect(replay.tracks.sample(e.targetId!, e.t + 5, s)).toBe(false);
    }
  });
  it('leaves exactly one team standing with placement 1', () => {
    const alive = data.players.filter((p) => p.eliminatedAt === null);
    expect(new Set(alive.map((p) => p.team)).size).toBe(1);
    expect(alive.every((p) => p.placement === 1)).toBe(true);
  });
  it('includes a tracking dropout to exercise missing-sample handling', () => {
    expect(data.players[7]!.segments.length).toBe(2);
    const s = newSample();
    expect(replay.tracks.sample(7, 215, s)).toBe(false);
    expect(replay.tracks.sample(7, 190, s)).toBe(true);
    expect(replay.tracks.sample(7, 240, s)).toBe(true);
  });
  it('navigates elimination events forwards and backwards', () => {
    const first = nextEvent(data.events, 0)!;
    const second = nextEvent(data.events, first.t)!;
    expect(second.t).toBeGreaterThan(first.t);
    expect(prevEvent(data.events, second.t + 0.01 + 0.5)!.id).toBe(second.id);
    expect(prevEvent(data.events, 0)).toBeNull();
  });
});

import { buildTerrainGeometry, groundHeightAt } from '../src/viewer/terrainGeometry';
import type { GroundHeightmap } from '@shared/types';

describe('terrain geometry', () => {
  const g: GroundHeightmap = {
    source: 'replay-footprints', minX: -1000, minY: 2000, cell: 500, cols: 4, rows: 3,
    heights: [0, 100, 200, 300, 0, 100, 200, 300, 0, 100, 200, 300], observed: new Array(12).fill(1),
  };
  it('faces every triangle up (normals +Y) so the ground is not back-face culled', () => {
    const geo = buildTerrainGeometry(g);
    const n = geo.getAttribute('normal');
    for (let i = 0; i < n.count; i++) expect(n.getY(i)).toBeGreaterThan(0.9);
  });
  it('places vertices with the shared coordinate conversion', () => {
    const geo = buildTerrainGeometry(g);
    const p = geo.getAttribute('position');
    // vertex (cx=1, cy=2): UE (x=-500, y=3000, z=100) -> Three (30, 1, 5)
    const i = 2 * 4 + 1;
    expect([p.getX(i), p.getY(i), p.getZ(i)].map((v) => Math.round(v * 1000) / 1000)).toEqual([30, 1, 5]);
  });
  it('interpolates ground height bilinearly and returns null outside the map', () => {
    expect(groundHeightAt(g, -1000, 2000)).toBe(0);
    expect(groundHeightAt(g, 0, 2000)).toBeCloseTo(200);
    expect(groundHeightAt(g, -750, 2250)).toBeCloseTo(50);
    expect(groundHeightAt(g, 99999, 0)).toBeNull();
  });
});
