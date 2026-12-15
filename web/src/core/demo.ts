/**
 * DEMO MODE: a fully synthetic match.
 *
 * Nothing here comes from a Fortnite replay. It exists so the viewer, camera
 * modes and timeline can be exercised without a replay file, and it is
 * labelled as synthetic in its metadata, its warnings and the UI. It produces
 * exactly the same data shape as the real parser, so it can be replaced by
 * parsed data without touching the viewer.
 */
import { COL, FLAG, PAWN_CAPSULE_HALF_HEIGHT_CM, SCHEMA_VERSION, TRACK_STRIDE } from '@shared/constants';
import type { GroundHeightmap, PlayerInfo, ReplayData, ReplayEvent, StormPhase, Vec3 } from '@shared/types';
import { lerpAngleDeg } from './coords';
import type { ReplayBundle } from './replay';
import { stormAt } from './storm';

export const DEMO_ID = 'demo-synthetic-match';
const DURATION = 600;
const DT = 0.1;
const R = 110_000; // island radius, cm
const BUS_START: Vec3 = { x: -100_000, y: -70_000, z: 80_000 };
const BUS_END: Vec3 = { x: 100_000, y: 50_000, z: 80_000 };
const BUS_SECONDS = 70;
const WEAPONS = ['Assault Rifle', 'Pump Shotgun', 'Sniper Rifle', 'SMG', 'Pistol', 'Pickaxe'];

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Procedural island height in cm. Synthetic, used for demo terrain AND demo footing. */
export function demoHeightAt(x: number, y: number): number {
  const r = Math.min(1.4, Math.hypot(x, y) / R);
  const shore = Math.max(0, 1 - r * r);
  const hills = Math.sin(x / 15_000) * Math.cos(y / 19_000) * 1200 + Math.sin((x * 0.7 + y) / 9000) * 600;
  const pk = Math.max(0, 1 - Math.hypot(x - 30_000, y + 20_000) / 26_000);
  const peak = pk * pk * (3 - 2 * pk) * 7000; // smoothstep: no sharp cone base
  return shore * (3500 + hills) + peak * shore - (1 - shore) * 500;
}

function demoGround(): GroundHeightmap {
  const min = -115_000;
  const cell = 2400;
  const cols = Math.ceil((115_000 - min) / cell) + 1;
  const heights: number[] = [];
  const observed: number[] = [];
  for (let cy = 0; cy < cols; cy++) {
    for (let cx = 0; cx < cols; cx++) {
      heights.push(Math.round(demoHeightAt(min + cx * cell, min + cy * cell)));
      observed.push(1);
    }
  }
  return { source: 'procedural', minX: min, minY: min, cell, cols, rows: cols, heights, observed };
}

type Phase = 'bus' | 'sky' | 'glide' | 'ground' | 'dead';
interface Sim {
  id: number;
  team: number;
  isBot: boolean;
  name: string;
  phase: Phase;
  jumpT: number;
  lz: { x: number; y: number };
  x: number; y: number; z: number; yaw: number;
  hSpeed: number; // cm/s toward LZ while airborne
  goal: { x: number; y: number } | null;
  wait: number;
  walk: number;
  alive: boolean;
  dbno: boolean;
  crouch: boolean;
  vehicle: boolean;
  removeAt: number;
  rows: number[]; // flat samples
  segStarts: number[];
  gapPrev: boolean;
  kills: number;
  eliminatedAt: number | null;
  deathCause: string | null;
}

interface Plan {
  planAt: number;
  t: number;
  knockFirst: boolean;
  weapon: string;
  killer: number | null;
  victim: number | null;
  knocked: boolean;
  started: boolean;
  done: boolean;
}

const yawTo = (dx: number, dy: number) => (Math.atan2(dy, dx) * 180) / Math.PI;

export function generateDemo(): ReplayBundle {
  const rng = mulberry32(20_240_613);
  const r = (a: number, b: number) => a + rng() * (b - a);

  /* ---------- roster ---------- */
  const sims: Sim[] = [];
  const TEAMS = 10;
  for (let i = 0; i < TEAMS * 3 + 3; i++) {
    const isBot = i >= TEAMS * 3;
    sims.push({
      id: i,
      team: isBot ? 3 + TEAMS : 3 + Math.floor(i / 3),
      isBot,
      name: isBot ? `Demo Bot ${i - TEAMS * 3 + 1}` : `Demo Player ${String(i + 1).padStart(2, '0')}`,
      phase: 'bus', jumpT: 0, lz: { x: 0, y: 0 }, x: 0, y: 0, z: BUS_START.z, yaw: 0, hSpeed: 0,
      goal: null, wait: 0, walk: r(430, 560), alive: true, dbno: false, crouch: false, vehicle: false,
      removeAt: Infinity, rows: [], segStarts: [], gapPrev: false, kills: 0, eliminatedAt: null, deathCause: null,
    });
  }

  const busAt = (t: number): Vec3 => {
    const a = Math.min(1, Math.max(0, t / BUS_SECONDS));
    return { x: BUS_START.x + (BUS_END.x - BUS_START.x) * a, y: BUS_START.y + (BUS_END.y - BUS_START.y) * a, z: BUS_START.z };
  };
  const busYaw = yawTo(BUS_END.x - BUS_START.x, BUS_END.y - BUS_START.y);

  // Teams jump together, landing within ~350 m of where they left the bus.
  const teamJump: number[] = [];
  const teamLz: { x: number; y: number }[] = [];
  for (let k = 0; k < TEAMS + 1; k++) {
    const jt = r(14, 52);
    teamJump.push(jt);
    const b = busAt(jt + 3);
    let lx = b.x + r(-30_000, 30_000);
    let ly = b.y + r(-30_000, 30_000);
    const d = Math.hypot(lx, ly);
    if (d > R * 0.82) { lx *= (R * 0.82) / d; ly *= (R * 0.82) / d; }
    teamLz.push({ x: lx, y: ly });
  }
  for (const s of sims) {
    const k = s.team - 3;
    s.jumpT = teamJump[k]! + r(0, 2.2);
    s.lz = { x: teamLz[k]!.x + r(-1800, 1800), y: teamLz[k]!.y + r(-1800, 1800) };
  }

  /* ---------- storm (synthetic) ---------- */
  const radii = [100_000, 62_000, 38_000, 22_000, 11_000, 3_500];
  const starts = [110, 200, 290, 380, 450, 520];
  const storm: StormPhase[] = [];
  let prevC: Vec3 = { x: 0, y: 0, z: 0 };
  let prevR = 125_000;
  radii.forEach((rad, i) => {
    const ang = r(0, Math.PI * 2);
    const off = Math.max(0, (prevR - rad) * 0.7) * rng();
    const c: Vec3 = { x: prevC.x + Math.cos(ang) * off, y: prevC.y + Math.sin(ang) * off, z: 0 };
    storm.push({ index: i, announcedAt: Math.max(0, starts[i]! - 40), shrinkStart: starts[i]!, shrinkEnd: starts[i]! + (i === 5 ? 40 : 60), fromCenter: prevC, fromRadius: prevR, toCenter: c, toRadius: rad });
    prevC = c;
    prevR = rad;
  });

  /* ---------- scripted engagements, resolved with live positions ---------- */
  const plans: Plan[] = [];
  const engagements = 48; // more plans than needed: some are skipped, the rest leave one team standing
  let tt = 150;
  for (let i = 0; i < engagements && tt < 548; i++) {
    plans.push({ planAt: tt - 15, t: tt, knockFirst: rng() < 0.6, weapon: WEAPONS[Math.floor(rng() * WEAPONS.length)]!, killer: null, victim: null, knocked: false, started: false, done: false });
    tt += r(7, 9);
  }

  const events: Omit<ReplayEvent, 'id'>[] = [];
  const groundSims = () => sims.filter((s) => s.phase === 'ground' && s.alive && !s.dbno);
  const teamsAlive = () => new Set(sims.filter((s) => s.alive).map((s) => s.team)).size;
  const teamPlace = new Map<number, number>();

  const pushSample = (s: Sim, t: number, flags: number) => {
    if (s.id === 7 && t > 200 && t < 232) { s.gapPrev = true; return; } // simulated tracking dropout
    if (s.rows.length === 0 || s.gapPrev) { s.segStarts.push(s.rows.length / TRACK_STRIDE); s.gapPrev = false; }
    // Like real replays, the stored z is the capsule centre (feet + half height).
    const centreZ = s.phase === 'ground' ? s.z + PAWN_CAPSULE_HALF_HEIGHT_CM : s.z;
    s.rows.push(t, s.x, s.y, centreZ, s.yaw, flags);
  };

  /* ---------- simulate ---------- */
  const steps = Math.round(DURATION / DT);
  for (let step = 0; step <= steps; step++) {
    const t = step * DT;
    const storms = stormAt(storm, t);

    // engagements
    for (const p of plans) {
      if (p.done) continue;
      if (!p.started && t >= p.planAt) {
        const busy = new Set<number>();
        for (const q of plans) if (q.started && !q.done) { busy.add(q.killer!); busy.add(q.victim!); }
        const cands = groundSims().filter((c) => !busy.has(c.id));
        if (cands.length < 2 || teamsAlive() <= 1) { p.done = true; continue; }
        const victim = cands[Math.floor(rng() * cands.length)]!;
        let killer: Sim | null = null;
        let best = Infinity;
        for (const c of cands) {
          if (c.team === victim.team) continue;
          const d = Math.hypot(c.x - victim.x, c.y - victim.y);
          if (d < best) { best = d; killer = c; }
        }
        if (!killer) { p.done = true; continue; }
        p.killer = killer.id; p.victim = victim.id; p.started = true;
      }
      if (!p.started) continue;
      const killer = sims[p.killer!]!;
      const victim = sims[p.victim!]!;
      if (!victim.alive || !killer.alive) { p.done = true; continue; }
      // victim holds position, killer closes in (by vehicle if far away)
      victim.goal = null; victim.wait = 5;
      const dx = victim.x - killer.x, dy = victim.y - killer.y;
      const dist = Math.hypot(dx, dy);
      if (dist > 1500) {
        const remain = Math.max(1.5, p.t - t - 1);
        killer.walk = Math.min(4200, Math.max(720, (dist - 1500) / remain));
        killer.vehicle = killer.walk > 1000;
        killer.goal = { x: victim.x - (dx / dist) * 1500, y: victim.y - (dy / dist) * 1500 };
      } else { killer.goal = null; killer.vehicle = false; killer.walk = 500; }

      const knockT = p.t - 3;
      if (p.knockFirst && !p.knocked && t >= knockT) {
        p.knocked = true; victim.dbno = true; victim.goal = null;
        events.push({ t, type: 'knockdown', actorId: killer.id, targetId: victim.id, actorLabel: killer.name, targetLabel: victim.name, weapon: p.weapon, position: { x: victim.x, y: victim.y, z: victim.z + PAWN_CAPSULE_HALF_HEIGHT_CM }, positionSource: 'victim-track', source: 'demo', detail: null });
      }
      if (t >= p.t) {
        const before = teamsAlive();
        victim.alive = false; victim.dbno = false; victim.eliminatedAt = t; victim.deathCause = p.weapon; victim.removeAt = t + 0.8;
        killer.kills++; killer.vehicle = false; killer.goal = null;
        events.push({ t, type: 'elimination', actorId: killer.id, targetId: victim.id, actorLabel: killer.name, targetLabel: victim.name, weapon: p.weapon, position: { x: victim.x, y: victim.y, z: victim.z + PAWN_CAPSULE_HALF_HEIGHT_CM }, positionSource: 'victim-track', source: 'demo', detail: null });
        if (!sims.some((s) => s.alive && s.team === victim.team)) teamPlace.set(victim.team, before);
        p.done = true;
      }
    }

    for (const s of sims) {
      if (s.phase === 'dead') continue;
      let flags = 0;

      if (s.phase === 'bus') {
        const b = busAt(t);
        s.x = b.x + (s.id % 6) * 40; s.y = b.y + Math.floor(s.id / 6) * 40; s.z = b.z; s.yaw = busYaw;
        if (t >= s.jumpT) {
          s.phase = 'sky';
          const total = Math.hypot(s.lz.x - s.x, s.lz.y - s.y);
          s.hSpeed = total / 21;
        }
      }
      if (s.phase === 'sky' || s.phase === 'glide') {
        const dx = s.lz.x - s.x, dy = s.lz.y - s.y, d = Math.hypot(dx, dy);
        if (d > 50) {
          const v = Math.min(d / DT, s.hSpeed * (s.phase === 'sky' ? 1.15 : 0.85));
          s.x += (dx / d) * v * DT; s.y += (dy / d) * v * DT;
          s.yaw = lerpAngleDeg(s.yaw, yawTo(dx, dy), 0.2);
        }
        const gh = demoHeightAt(s.x, s.y);
        if (s.phase === 'sky') {
          s.z -= 7500 * DT; flags |= FLAG.SKYDIVING;
          if (s.z <= gh + 20_000) s.phase = 'glide';
        } else {
          s.z -= 1500 * DT; flags |= FLAG.PARACHUTE;
          if (s.z <= gh) { s.z = gh; s.phase = 'ground'; s.wait = r(1, 4); }
        }
      } else if (s.phase === 'ground') {
        if (s.alive) {
          const gh = (x: number, y: number) => demoHeightAt(x, y);
          if (!s.goal && !s.dbno) {
            s.wait -= DT;
            if (s.wait <= 0) {
              const mate = sims.find((m) => m.team === s.team && m.id !== s.id && m.alive && m.phase === 'ground');
              const c = storms.current;
              const outside = c ? Math.hypot(s.x - c.center.x, s.y - c.center.y) > c.radius * 0.95 : false;
              if (outside && c) { const a = r(0, Math.PI * 2); s.goal = { x: c.center.x + Math.cos(a) * c.radius * 0.5, y: c.center.y + Math.sin(a) * c.radius * 0.5 }; s.walk = 600; }
              else if (mate && rng() < 0.75) s.goal = { x: mate.x + r(-1500, 1500), y: mate.y + r(-1500, 1500) };
              else if (c && t > 100) { const a = r(0, Math.PI * 2); const rad = c.radius * Math.sqrt(rng()) * 0.8; s.goal = { x: c.center.x + Math.cos(a) * rad, y: c.center.y + Math.sin(a) * rad }; }
              else s.goal = { x: s.lz.x + r(-12_000, 12_000), y: s.lz.y + r(-12_000, 12_000) };
              s.crouch = false;
              if (!s.vehicle) s.walk = Math.min(s.walk, 620);
            }
          }
          if (s.goal && !s.dbno) {
            const dx = s.goal.x - s.x, dy = s.goal.y - s.y, d = Math.hypot(dx, dy);
            const step1 = s.walk * DT;
            if (d <= step1) { s.x = s.goal.x; s.y = s.goal.y; s.goal = null; s.wait = r(2, 12); s.crouch = rng() < 0.3; }
            else { s.x += (dx / d) * step1; s.y += (dy / d) * step1; s.yaw = lerpAngleDeg(s.yaw, yawTo(dx, dy), 0.25); }
          } else if (s.dbno) {
            s.x += Math.cos((s.yaw * Math.PI) / 180) * 40 * DT; s.y += Math.sin((s.yaw * Math.PI) / 180) * 40 * DT;
          }
          s.z = gh(s.x, s.y);
          if (s.dbno) flags |= FLAG.DBNO;
          if (s.crouch && !s.goal) flags |= FLAG.CROUCHED;
          if (s.vehicle) flags |= FLAG.VEHICLE;
        } else {
          flags |= FLAG.DYING; // death frame
        }
      }

      if (t <= s.removeAt) pushSample(s, t, flags);
      if (!s.alive && t >= s.removeAt) s.phase = 'dead';
    }
  }

  // winners
  const aliveTeams = new Set(sims.filter((s) => s.alive).map((s) => s.team));
  for (const tm of aliveTeams) teamPlace.set(tm, 1);

  /* ---------- storm events ---------- */
  for (const ph of storm) {
    events.push({ t: ph.shrinkStart, type: 'storm', actorId: null, targetId: null, actorLabel: null, targetLabel: null, weapon: null, position: ph.toCenter, positionSource: 'storm', source: 'demo', detail: `Synthetic storm circle ${ph.index + 1} starts shrinking.` });
  }
  events.sort((a, b) => a.t - b.t);
  const finalEvents: ReplayEvent[] = events.map((e, i) => ({ ...e, id: i }));

  /* ---------- pack buffer ---------- */
  const total = sims.reduce((n, s) => n + s.rows.length / TRACK_STRIDE, 0);
  const buffer = new Float32Array(total * TRACK_STRIDE);
  let cursor = 0;
  const players: PlayerInfo[] = sims.map((s) => {
    const n = s.rows.length / TRACK_STRIDE;
    buffer.set(s.rows, cursor * TRACK_STRIDE);
    const starts = s.segStarts.length ? s.segStarts : [0];
    const segments = starts.map((st, i) => ({ start: cursor + st, count: (starts[i + 1] ?? n) - st }));
    const firstT = s.rows[COL.T]!;
    const lastT = s.rows[(n - 1) * TRACK_STRIDE + COL.T]!;
    const tracked = segments.reduce((acc, g) => acc + buffer[(g.start + g.count - 1) * TRACK_STRIDE + COL.T]! - buffer[g.start * TRACK_STRIDE + COL.T]!, 0);
    cursor += n;
    return {
      id: s.id, name: s.name, isBot: s.isBot, team: s.team, squad: s.team - 3, kills: s.kills,
      placement: teamPlace.get(s.team) ?? null, deathCause: s.deathCause,
      eliminatedAt: s.eliminatedAt, eliminatedAtSource: s.eliminatedAt === null ? null : 'demo',
      segments, trackedSeconds: Math.round(tracked * 10) / 10, firstSeen: firstT, lastSeen: lastT,
    };
  });

  const humans = players.filter((p) => !p.isBot).length;
  const data: ReplayData = {
    meta: {
      schemaVersion: SCHEMA_VERSION, source: 'demo', fileName: 'DEMO — synthetic match', fileSizeBytes: buffer.byteLength,
      parser: { id: 'demo', name: 'Synthetic generator', version: '1' }, build: null, recordedAt: null, durationSec: DURATION,
      playlist: 'Synthetic Trios', isEncrypted: false, playerCount: players.length, humanCount: humans, botCount: players.length - humans,
      teamCount: TEAMS + 1, sampleIntervalSec: DT, parseMs: 0,
    },
    capabilities: { positions: true, rotations: true, eliminations: true, knockdowns: true, derivedDeaths: false, storm: true, teams: true, placements: true, kills: true, ownerStats: false, damage: false, groundHeightmap: true },
    players, events: finalEvents, storm,
    bounds: { minX: -115_000, maxX: 115_000, minY: -115_000, maxY: 115_000, minZ: -500, maxZ: 8000 },
    ground: demoGround(), ownerStats: null, teamResult: null, sampleCount: total,
    warnings: [
      'DEMO MODE: this match is synthetic. Players, movement, eliminations, storm and terrain were generated by a script and are NOT from a Fortnite replay.',
    ],
  };
  return { id: DEMO_ID, data, buffer };
}
