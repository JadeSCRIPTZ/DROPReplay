/**
 * Integration tests against REAL replays. They are skipped (not faked) when
 * the fixtures are missing; run `npm run fixtures` to download them.
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { COL, TRACK_STRIDE } from '../../shared/src/constants';
import { xnockenAdapter } from '../src/parsers/xnocken/adapter';
import { REPO_ROOT } from '../src/config';

const dir = process.env.FIXTURE_DIR || path.join(REPO_ROOT, 'fixtures');
const client = path.join(dir, 'client-17.40-full.replay');
const server = path.join(dir, 'server-17.21.replay');
const parse = (file: string) =>
  xnockenAdapter.parse({ filePath: file, fileName: path.basename(file), fileSizeBytes: fs.statSync(file).size, sampleIntervalSec: 0.1 });

describe.skipIf(!fs.existsSync(client))('client replay 17.40 (real data)', async () => {
  const { data, tracks } = fs.existsSync(client) ? await parse(client) : ({} as Awaited<ReturnType<typeof parse>>);

  it('extracts build metadata', () => {
    expect(data.meta.build?.major).toBe(17);
    expect(data.meta.build?.minor).toBe(40);
    expect(data.meta.durationSec).toBeGreaterThan(1300);
    expect(data.meta.playlist).toBe('Playlist_DefaultDuo');
  });

  it('extracts players with teams and plausible placements', () => {
    expect(data.players.length).toBe(163);
    expect(data.meta.humanCount).toBe(100);
    expect(data.capabilities.teams).toBe(true);
    const byPlace = new Map<number, number>();
    for (const p of data.players) if (p.placement) byPlace.set(p.placement, (byPlace.get(p.placement) ?? 0) + 1);
    // Duos: placements are dominated by pairs. A player can keep an earlier
    // placement than their partner (Place is recorded per player), so we do
    // not demand that every pair matches exactly.
    expect([...byPlace.values()].filter((n) => n === 2).length).toBeGreaterThan(30);
    expect(Math.max(...byPlace.keys())).toBeLessThanOrEqual(100);
    // Most teams agree on one placement.
    const perTeam = new Map<number, Set<number>>();
    for (const p of data.players) {
      if (p.team === null || !p.placement) continue;
      (perTeam.get(p.team) ?? perTeam.set(p.team, new Set()).get(p.team)!).add(p.placement);
    }
    const agree = [...perTeam.values()].filter((s) => s.size === 1).length;
    expect(agree / perTeam.size).toBeGreaterThan(0.85);
  });

  it('extracts real movement tracks with monotonic time', () => {
    expect(data.sampleCount).toBeGreaterThan(30_000);
    expect(tracks.length).toBe(data.sampleCount * TRACK_STRIDE);
    for (const p of data.players) {
      for (const s of p.segments) {
        for (let i = 1; i < s.count; i++) {
          const o = (s.start + i) * TRACK_STRIDE;
          expect(tracks[o + COL.T]!).toBeGreaterThanOrEqual(tracks[o - TRACK_STRIDE + COL.T]!);
        }
      }
    }
  });

  it('extracts eliminations and knockdowns from the event chunks and links victims to players', () => {
    const elims = data.events.filter((e) => e.type === 'elimination');
    const downs = data.events.filter((e) => e.type === 'knockdown');
    expect(elims.length).toBe(98);
    expect(downs.length).toBe(51);
    expect(elims.every((e) => e.targetId !== null)).toBe(true);
  });

  it('aligns event time with victim tracks (clock sanity)', () => {
    const close = data.events
      .filter((e) => e.type === 'elimination' && e.targetId !== null)
      .filter((e) => {
        const last = data.players[e.targetId!]!.lastSeen;
        return last !== null && Math.abs(last - e.t) < 5;
      });
    expect(close.length).toBeGreaterThan(10); // victims tracked until death
  });

  it('never invents event positions', () => {
    for (const e of data.events.filter((x) => x.type !== 'storm')) {
      if (e.position) expect(e.positionSource).toBe('victim-track');
      else expect(e.positionSource).toBeNull();
    }
  });

  it('extracts storm phases on the replay clock', () => {
    expect(data.storm.length).toBeGreaterThanOrEqual(6);
    for (const s of data.storm) {
      expect(s.shrinkEnd).toBeGreaterThanOrEqual(s.shrinkStart);
      expect(s.shrinkStart).toBeGreaterThan(0);
      expect(s.shrinkStart).toBeLessThan(data.meta.durationSec);
    }
  });

  it('is honest about what is missing', () => {
    expect(data.capabilities.damage).toBe(false);
    expect(data.warnings.some((w) => /no position data/.test(w))).toBe(true);
  });
});

describe.skipIf(!fs.existsSync(server))('server replay 17.21 (real data, no event chunks)', async () => {
  const { data } = fs.existsSync(server) ? await parse(server) : ({} as Awaited<ReturnType<typeof parse>>);

  it('has no eliminations but reports derived deaths as derived', () => {
    expect(data.capabilities.eliminations).toBe(false);
    expect(data.capabilities.derivedDeaths).toBe(true);
    for (const e of data.events.filter((x) => x.type === 'death')) expect(e.source).toBe('pawn-state');
    expect(data.warnings.some((w) => /no elimination event records/.test(w))).toBe(true);
  });

  it('tracks nearly all human players for most of the match', () => {
    const tracked = data.players.filter((p) => !p.isBot && p.trackedSeconds > 300);
    expect(tracked.length).toBeGreaterThan(80);
  });

  it('derives a ground heightmap from footprints', () => {
    expect(data.ground?.source).toBe('replay-footprints');
    expect(data.ground!.observed.filter(Boolean).length).toBeGreaterThan(500);
  });
});
