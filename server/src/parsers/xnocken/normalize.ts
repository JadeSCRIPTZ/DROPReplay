import { COL, FLAG, PAWN_CAPSULE_HALF_HEIGHT_CM, SCHEMA_VERSION, TRACK_STRIDE } from '../../../../shared/src/constants';
import type {
  Bounds,
  Capabilities,
  OwnerMatchStats,
  PlayerInfo,
  ReplayData,
  ReplayEvent,
  StormPhase,
  TeamResult,
  TrackSegment,
} from '../../../../shared/src/types';
import { nearestPosition } from '../../lib/trackLookup';
import { buildGroundHeightmap, percentile, type GroundPoint } from '../../lib/terrain';
import type { ParseOutput } from '../types';
import type { PawnRecorder, PawnTrack, RawPlayerState, RawReplay } from './recorder';

export interface NormalizeContext {
  fileName: string;
  fileSizeBytes: number;
  sampleIntervalSec: number;
  parseMs: number;
  parser: { id: string; name: string; version: string };
}

interface SegmentRows {
  t0: number;
  t1: number;
  /** Flat [t,x,y,z,yaw,flags]*count. */
  rows: number[];
  count: number;
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const round1 = (v: number): number => Math.round(v * 10) / 10;

function splitSegments(p: PawnTrack): SegmentRows[] {
  const out: SegmentRows[] = [];
  for (let i = 0; i < p.segStarts.length; i++) {
    const a = p.segStarts[i]!;
    const b = p.segStarts[i + 1] ?? p.n;
    const rows = p.data.slice(a * TRACK_STRIDE, b * TRACK_STRIDE);
    const count = b - a;
    if (count < 2) continue;
    out.push({ t0: rows[0]!, t1: rows[(count - 1) * TRACK_STRIDE]!, rows, count });
  }
  return out;
}

/** Sort a player's segments by time and trim any overlap with the previous one. */
function mergeSegments(segs: SegmentRows[]): SegmentRows[] {
  segs.sort((a, b) => a.t0 - b.t0);
  const out: SegmentRows[] = [];
  let prevEnd = -Infinity;
  for (const s of segs) {
    if (s.t0 >= prevEnd) {
      out.push(s);
      prevEnd = s.t1;
      continue;
    }
    // overlap: drop samples that start before the previous segment ended
    let k = 0;
    while (k < s.count && s.rows[k * TRACK_STRIDE]! < prevEnd) k++;
    const count = s.count - k;
    if (count < 2) continue;
    const rows = s.rows.slice(k * TRACK_STRIDE);
    out.push({ t0: rows[0]!, t1: s.t1, rows, count });
    prevEnd = s.t1;
  }
  return out;
}

export function normalize(raw: RawReplay, rec: PawnRecorder, ctx: NormalizeContext): ParseOutput {
  const duration = raw.info.LengthInMs / 1000;
  rec.finish(duration);
  const warnings: string[] = [];

  /* ---------------- players ---------------- */
  type Entry = { stateCh: number; state: RawPlayerState };
  let entries: Entry[];
  const stateMap = rec.states?.players;
  if (stateMap) {
    entries = Object.entries(stateMap)
      .map(([k, v]) => ({ stateCh: Number(k), state: v }))
      .filter((e) => e.state && Number.isFinite(e.stateCh));
  } else {
    entries = (raw.gameData.players ?? []).map((state, i) => ({ stateCh: -(i + 1), state }));
  }
  entries.sort((a, b) => a.stateCh - b.stateCh);

  const pawnsByState = new Map<number, PawnTrack[]>();
  let unresolvedPawns = 0;
  for (const pawn of rec.pawns) {
    if (pawn.n < 2) continue;
    if (pawn.stateCh === null) {
      unresolvedPawns++;
      continue;
    }
    const arr = pawnsByState.get(pawn.stateCh);
    if (arr) arr.push(pawn);
    else pawnsByState.set(pawn.stateCh, [pawn]);
  }

  const merged = entries.map((e) => mergeSegments((pawnsByState.get(e.stateCh) ?? []).flatMap(splitSegments)));
  const sampleCount = merged.reduce((n, segs) => n + segs.reduce((m, s) => m + s.count, 0), 0);
  const tracks = new Float32Array(sampleCount * TRACK_STRIDE);

  const players: PlayerInfo[] = [];
  const uidToPlayer = new Map<string, number>();
  let botSeq = 0;
  let cursor = 0;
  entries.forEach((e, idx) => {
    const s = e.state;
    const isBot = !!s.bIsABot;
    if (isBot) botSeq++;
    const segments: TrackSegment[] = [];
    let tracked = 0;
    let first: number | null = null;
    let last: number | null = null;
    for (const seg of merged[idx]!) {
      segments.push({ start: cursor, count: seg.count });
      for (let i = 0; i < seg.rows.length; i++) tracks[cursor * TRACK_STRIDE + i] = seg.rows[i]!;
      cursor += seg.count;
      tracked += seg.t1 - seg.t0;
      first = first === null ? seg.t0 : Math.min(first, seg.t0);
      last = last === null ? seg.t1 : Math.max(last, seg.t1);
    }
    const name = (s.PlayerNamePrivate ?? '').trim() || (isBot ? `Bot ${botSeq}` : `Player ${s.PlayerID ?? idx + 1}`);
    if (typeof s.UniqueId === 'string' && s.UniqueId) uidToPlayer.set(s.UniqueId, idx);
    players.push({
      id: idx,
      name,
      isBot,
      team: num(s.TeamIndex),
      squad: num(s.SquadId),
      kills: num(s.KillScore),
      placement: num(s.Place) && (s.Place as number) > 0 ? (s.Place as number) : null,
      deathCause: typeof s.DeathCause === 'string' ? s.DeathCause : null,
      eliminatedAt: null,
      eliminatedAtSource: null,
      segments,
      trackedSeconds: round1(tracked),
      firstSeen: first,
      lastSeen: last,
    });
  });

  const posAt = (playerId: number | null, t: number) =>
    playerId === null ? null : nearestPosition(tracks, players[playerId]!.segments, t);

  /* ---------------- events ---------------- */
  const events: ReplayEvent[] = [];
  const pushEvent = (e: Omit<ReplayEvent, 'id'>) => events.push({ ...e, id: -1 });
  const elimEvents = raw.events.filter((e) => e.group === 'playerElim');

  for (const e of elimEvents) {
    const t = (e.startTime ?? 0) / 1000;
    const victim = typeof e.eliminated === 'string' ? (uidToPlayer.get(e.eliminated) ?? null) : null;
    let killer = typeof e.eliminator === 'string' ? (uidToPlayer.get(e.eliminator) ?? null) : null;
    const selfInflicted = killer !== null && killer === victim;
    if (selfInflicted) killer = null;
    const label = (id: number | null, rawId: unknown): string | null =>
      id !== null ? players[id]!.name : rawId === 'bot' ? 'Bot' : null;
    const weapon =
      typeof e.gunType === 'string' ? e.gunType : typeof e.gunType === 'number' ? `Unmapped weapon code ${e.gunType}` : null;
    const pos = posAt(victim, t);
    pushEvent({
      t,
      type: e.knocked ? 'knockdown' : 'elimination',
      actorId: killer,
      targetId: victim,
      actorLabel: selfInflicted ? null : label(killer, e.eliminator),
      targetLabel: label(victim, e.eliminated),
      weapon,
      position: pos,
      positionSource: pos ? 'victim-track' : null,
      source: 'event-chunk',
      detail: selfInflicted ? 'Eliminator equals victim: self-inflicted or environmental.' : null,
    });
    if (!e.knocked && victim !== null) {
      const p = players[victim]!;
      if (p.eliminatedAt === null || t < p.eliminatedAt) {
        p.eliminatedAt = t;
        p.eliminatedAtSource = 'event-chunk';
      }
    }
  }

  // Deaths derived from pawn state, only for players without an elimination event.
  const dyingByPlayer = new Map<number, number>();
  entries.forEach((e, idx) => {
    for (const pawn of pawnsByState.get(e.stateCh) ?? []) {
      if (pawn.dyingAt === null) continue;
      const cur = dyingByPlayer.get(idx);
      if (cur === undefined || pawn.dyingAt < cur) dyingByPlayer.set(idx, pawn.dyingAt);
    }
  });
  for (const [idx, t] of dyingByPlayer) {
    const p = players[idx]!;
    if (p.eliminatedAt !== null) continue;
    p.eliminatedAt = t;
    p.eliminatedAtSource = 'pawn-state';
    const pos = posAt(idx, t);
    pushEvent({
      t,
      type: 'death',
      actorId: null,
      targetId: idx,
      actorLabel: null,
      targetLabel: p.name,
      weapon: null,
      position: pos,
      positionSource: pos ? 'victim-track' : null,
      source: 'pawn-state',
      detail: p.deathCause ? `Death cause: ${p.deathCause}` : 'Derived from the pawn "is dying" state; the replay does not say who caused it.',
    });
  }

  /* ---------------- storm ---------------- */
  const off = rec.worldOffset();
  const storm: StormPhase[] = [];
  if (off !== null) {
    for (const z of rec.zones) {
      if (!z.nextCenter || z.nextRadius === null) continue;
      const prev = storm[storm.length - 1];
      storm.push({
        index: storm.length,
        announcedAt: z.announcedAt,
        shrinkStart: z.startWorld - off,
        shrinkEnd: z.finishWorld - off,
        fromCenter: z.lastCenter ?? prev?.toCenter ?? z.nextCenter,
        fromRadius: z.lastRadius ?? prev?.toRadius ?? z.nextRadius,
        toCenter: z.nextCenter,
        toRadius: z.nextRadius,
      });
    }
    for (const ph of storm) {
      pushEvent({
        t: ph.shrinkStart,
        type: 'storm',
        actorId: null,
        targetId: null,
        actorLabel: null,
        targetLabel: null,
        weapon: null,
        position: ph.toCenter,
        positionSource: 'storm',
        source: 'safezone',
        detail: `Storm circle ${ph.index + 1} starts shrinking: ${Math.round(ph.fromRadius / 100)} m to ${Math.round(ph.toRadius / 100)} m radius.`,
      });
    }
  } else if (rec.zones.length > 0) {
    warnings.push('Storm circles were found but could not be aligned to the replay clock, so they are hidden.');
  }

  events.sort((a, b) => a.t - b.t);
  events.forEach((e, i) => (e.id = i));

  /* ---------------- bounds + ground ---------------- */
  const matchStart =
    rec.aircraftStartWorld !== null && off !== null ? Math.max(0, rec.aircraftStartWorld - off) : 0;
  const xs: number[] = [];
  const ys: number[] = [];
  const ground: GroundPoint[] = [];
  const groundExclude = FLAG.SKYDIVING | FLAG.PARACHUTE | FLAG.VEHICLE | FLAG.DBNO | FLAG.DYING;
  for (const p of players) {
    for (const seg of p.segments) {
      for (let i = 0; i < seg.count; i++) {
        const o = (seg.start + i) * TRACK_STRIDE;
        const t = tracks[o + COL.T]!;
        if (t < matchStart) continue;
        const x = tracks[o + COL.X]!;
        const y = tracks[o + COL.Y]!;
        const z = tracks[o + COL.Z]!;
        xs.push(x);
        ys.push(y);
        if (i > 0 && !((tracks[o + COL.FLAGS]! | tracks[o - TRACK_STRIDE + COL.FLAGS]!) & groundExclude)) {
          const dt = t - tracks[o - TRACK_STRIDE + COL.T]!;
          const dz = z - tracks[o - TRACK_STRIDE + COL.Z]!;
          if (dt > 0 && Math.abs(dz / dt) < 400 && z < 30_000) ground.push({ x, y, z: z - PAWN_CAPSULE_HALF_HEIGHT_CM });
        }
      }
    }
  }

  let bounds: Bounds | null = null;
  if (xs.length > 0) {
    const x0 = percentile(xs, 0.005);
    const x1 = percentile(xs, 0.995);
    const y0 = percentile(ys, 0.005);
    const y1 = percentile(ys, 0.995);
    const padX = (x1 - x0) * 0.03;
    const padY = (y1 - y0) * 0.03;
    const zs = ground.length ? ground.map((g) => g.z) : [0];
    bounds = {
      minX: x0 - padX,
      maxX: x1 + padX,
      minY: y0 - padY,
      maxY: y1 + padY,
      minZ: percentile(zs, 0.01),
      maxZ: percentile(zs, 0.99),
    };
  }
  const groundMap = bounds ? buildGroundHeightmap(ground.filter((g) => g.x >= bounds!.minX && g.x <= bounds!.maxX && g.y >= bounds!.minY && g.y <= bounds!.maxY), bounds) : null;

  /* ---------------- owner stats / team result ---------------- */
  const statsEv = raw.events.find((e) => e.metadata === 'AthenaMatchStats');
  const ownerStats: OwnerMatchStats | null = statsEv
    ? {
        accuracy: num(statsEv.accuracy),
        assists: num(statsEv.assists),
        eliminations: num(statsEv.eliminations),
        weaponDamage: num(statsEv.weaponDamage),
        otherDamage: num(statsEv.otherDamage),
        damageToPlayers: num(statsEv.damageToPlayers),
        revives: num(statsEv.revives),
        damageTaken: num(statsEv.damageTaken),
        damageToStructures: num(statsEv.damageToStructures),
        materialsGathered: num(statsEv.materialsGathered),
        materialsUsed: num(statsEv.materialsUsed),
        totalTraveled: num(statsEv.totalTraveled),
      }
    : null;
  const teamEv = raw.events.find((e) => e.metadata === 'AthenaMatchTeamStats');
  const teamResult: TeamResult | null = teamEv
    ? { placement: num(teamEv.position), totalPlayers: num(teamEv.totalPlayers) }
    : null;

  /* ---------------- meta, capabilities, warnings ---------------- */
  const humans = players.filter((p) => !p.isBot).length;
  const teamsSeen = new Set(players.map((p) => p.team).filter((t): t is number => t !== null));
  const pi = raw.gameData.playlistInfo as unknown;
  const playlist = typeof pi === 'string' ? pi : typeof (pi as { name?: unknown })?.name === 'string' ? (pi as { name: string }).name : null;
  const tracked = players.filter((p) => p.segments.length > 0).length;

  const capabilities: Capabilities = {
    positions: sampleCount > 0,
    rotations: sampleCount > 0,
    eliminations: events.some((e) => e.type === 'elimination'),
    knockdowns: events.some((e) => e.type === 'knockdown'),
    derivedDeaths: events.some((e) => e.type === 'death'),
    storm: storm.length > 0,
    teams: teamsSeen.size > 0,
    placements: players.some((p) => p.placement !== null),
    kills: players.some((p) => p.kills !== null),
    ownerStats: ownerStats !== null,
    damage: false,
    groundHeightmap: groundMap !== null,
  };

  if (!capabilities.positions) {
    warnings.push('No player movement could be extracted from this replay, so there is nothing to show in 3D. The build may not be supported by this parser.');
  } else if (tracked < players.length) {
    warnings.push(`${players.length - tracked} of ${players.length} players have no position data in this recording (no pawn movement was recorded for them). They are listed but not drawn.`);
  }
  if (elimEvents.length === 0) {
    warnings.push('This replay contains no elimination event records (typical for server-side recordings). Eliminations and knockdowns are therefore unavailable' + (capabilities.derivedDeaths ? '; death markers shown are derived from pawn state and carry no killer information.' : '.'));
  }
  if (!capabilities.teams) warnings.push('Team information was not found in this replay.');
  if (!capabilities.storm) warnings.push('No storm data could be extracted from this replay.');
  if (unresolvedPawns > 0) warnings.push(`${unresolvedPawns} pawn actor(s) could not be linked to a player and were skipped.`);
  if (!capabilities.damage) warnings.push('Per-player damage is not extracted. Only the recording player\'s own match stats are shown, when the replay contains them.');
  warnings.push(`Movement is stored at up to ${Math.round(1 / ctx.sampleIntervalSec)} Hz per player (decimated from the raw replication rate).`);

  const hdr = raw.header;
  const data: ReplayData = {
    meta: {
      schemaVersion: SCHEMA_VERSION,
      source: 'replay',
      fileName: ctx.fileName,
      fileSizeBytes: ctx.fileSizeBytes,
      parser: ctx.parser,
      build: {
        branch: hdr.Branch ?? null,
        major: num(Number(hdr.Major)),
        minor: num(Number(hdr.Minor)),
        changelist: num(hdr.Changelist),
        engineNetworkVersion: num(hdr.EngineNetworkVersion),
      },
      recordedAt: raw.info.Timestamp instanceof Date && !Number.isNaN(raw.info.Timestamp.getTime()) ? raw.info.Timestamp.toISOString() : null,
      durationSec: duration,
      playlist,
      isEncrypted: !!raw.info.IsEncrypted,
      playerCount: players.length,
      humanCount: humans,
      botCount: players.length - humans,
      teamCount: teamsSeen.size > 0 ? teamsSeen.size : null,
      sampleIntervalSec: ctx.sampleIntervalSec,
      parseMs: ctx.parseMs,
    },
    capabilities,
    players,
    events,
    storm,
    bounds,
    ground: groundMap,
    ownerStats,
    teamResult,
    sampleCount,
    warnings,
  };
  return { data, tracks };
}
