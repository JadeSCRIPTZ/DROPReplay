import { describe, expect, it } from 'vitest';
import { COL, FLAG, TRACK_STRIDE } from '../../shared/src/constants';
import { nearestPosition } from '../src/lib/trackLookup';
import { buildGroundHeightmap } from '../src/lib/terrain';
import { isReplayHeader, safeDisplayName } from '../src/lib/validate';
import { PawnTrack } from '../src/parsers/xnocken/recorder';

describe('PawnTrack', () => {
  it('decimates to the requested interval but keeps the final sample', () => {
    const p = new PawnTrack(1, 0, 0.1);
    for (let i = 0; i <= 200; i++) p.addSample(i * 0.01, i * 10, 0, 0, 0); // 100 Hz for 2 s
    p.close(2.0);
    expect(p.n).toBeGreaterThan(15);
    expect(p.n).toBeLessThan(30);
    expect(p.data[(p.n - 1) * TRACK_STRIDE + COL.T]).toBeCloseTo(2.0, 5);
    expect(p.segStarts).toEqual([0]);
  });

  it('splits segments on teleports instead of interpolating across them', () => {
    const p = new PawnTrack(1, 0, 0.1);
    p.addSample(0, 0, 0, 0, 0);
    p.addSample(0.2, 100, 0, 0, 0);
    p.addSample(0.3, 90_000, 0, 0, 0); // 900 m in 0.1 s
    p.addSample(0.5, 90_100, 0, 0, 0);
    p.close(0.6);
    expect(p.segStarts.length).toBe(2);
  });

  it('does not treat fast-but-plausible travel (bus, skydive) as a teleport', () => {
    const p = new PawnTrack(1, 0, 0.1);
    for (let i = 0; i < 50; i++) p.addSample(i * 0.2, i * 600, 0, 80_000 - i * 400, 0); // ~3000 cm/s
    p.close(10);
    expect(p.segStarts.length).toBe(1);
  });

  it('writes a sample when state flags change, even inside the interval', () => {
    const p = new PawnTrack(1, 0, 1);
    p.addSample(0, 0, 0, 0, 0);
    p.setFlag(FLAG.DBNO, true);
    p.addSample(0.05, 1, 0, 0, 0);
    expect(p.n).toBe(2);
    expect(p.data[1 * TRACK_STRIDE + COL.FLAGS]).toBe(FLAG.DBNO);
  });

  it('holds the last position until despawn', () => {
    const p = new PawnTrack(1, 0, 0.1);
    p.addSample(0, 5, 6, 7, 90);
    p.addSample(1, 5, 6, 7, 90);
    p.close(30);
    const last = (p.n - 1) * TRACK_STRIDE;
    expect(p.data[last + COL.T]).toBe(30);
    expect(p.data[last + COL.X]).toBe(5);
  });

  it('ignores NaN and out-of-order samples', () => {
    const p = new PawnTrack(1, 0, 0.1);
    p.addSample(1, 0, 0, 0, 0);
    p.addSample(0.5, 9, 9, 9, 0);
    p.addSample(NaN, 0, 0, 0, 0);
    expect(p.n).toBe(1);
  });
});

describe('nearestPosition', () => {
  const buf = new Float32Array([0, 0, 0, 0, 0, 0, 10, 100, 0, 0, 0, 0, 100, 5, 5, 5, 0, 0, 110, 6, 6, 6, 0, 0]);
  const segs = [{ start: 0, count: 2 }, { start: 2, count: 2 }];
  it('finds the closest sample across segments', () => {
    expect(nearestPosition(buf, segs, 9)?.x).toBe(100);
    expect(nearestPosition(buf, segs, 104)?.x).toBe(5);
  });
  it('never extrapolates far outside the track', () => {
    expect(nearestPosition(buf, segs, 5000)).toBeNull();
  });
});

describe('buildGroundHeightmap', () => {
  const bounds = { minX: 0, maxX: 100_000, minY: 0, maxY: 100_000, minZ: 0, maxZ: 0 };
  it('returns null with too little data', () => {
    expect(buildGroundHeightmap([{ x: 1, y: 1, z: 1 }], bounds)).toBeNull();
  });
  it('recovers a flat plane and flags unobserved cells', () => {
    const pts = [];
    for (let i = 0; i < 2000; i++) pts.push({ x: (i * 37) % 50_000, y: (i * 91) % 50_000, z: 250 });
    const g = buildGroundHeightmap(pts, bounds)!;
    expect(g.source).toBe('replay-footprints');
    expect(g.heights.length).toBe(g.cols * g.rows);
    expect(g.observed.some((o) => o === 1)).toBe(true);
    expect(g.observed.some((o) => o === 0)).toBe(true);
    expect(Math.max(...g.heights)).toBe(250);
    expect(Math.min(...g.heights)).toBe(250);
  });
});

describe('validation helpers', () => {
  it('recognises the replay magic number', () => {
    expect(isReplayHeader(Buffer.from([0x7f, 0xe2, 0xa2, 0x1c, 0, 0]))).toBe(true);
    expect(isReplayHeader(Buffer.from('hello world'))).toBe(false);
    expect(isReplayHeader(Buffer.alloc(2))).toBe(false);
  });
  it('strips directories and control characters from display names', () => {
    expect(safeDisplayName('../../etc/passwd.replay')).toBe('passwd.replay');
    expect(safeDisplayName('C:\\Users\\me\\a\u0000b.replay')).toBe('ab.replay');
    expect(safeDisplayName('')).toBe('replay.replay');
  });
});
