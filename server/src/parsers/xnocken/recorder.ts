import { createRequire } from 'node:module';
import { FLAG } from '../../../../shared/src/constants';

const require = createRequire(import.meta.url);

/* ------------------------------------------------------------------ */
/* Minimal typings for the (untyped) parts of fortnite-replay-parser   */
/* ------------------------------------------------------------------ */

export interface RawVec { x: number; y: number; z: number }
export interface RawRot { pitch: number; yaw: number; roll: number }

export interface RawEvent {
  group?: string;
  metadata?: string;
  startTime?: number;
  eliminated?: string;
  eliminator?: string;
  gunType?: string | number;
  knocked?: boolean;
  [key: string]: unknown;
}

export interface RawPlayerState {
  PlayerID?: number;
  UniqueId?: string;
  PlayerNamePrivate?: string;
  bIsABot?: boolean;
  KillScore?: number;
  TeamIndex?: number;
  SquadId?: number;
  Place?: number;
  DeathCause?: string;
  bOnlySpectator?: boolean;
  [key: string]: unknown;
}

export interface RawReplay {
  header: {
    Branch?: string;
    Major?: string | number;
    Minor?: string | number;
    Changelist?: number;
    EngineNetworkVersion?: number;
  };
  info: {
    LengthInMs: number;
    Timestamp?: Date;
    IsEncrypted?: boolean;
    FriendlyName?: string;
  };
  events: RawEvent[];
  gameData: {
    players: RawPlayerState[];
    playlistInfo?: unknown;
  };
}

interface Emitter {
  on(name: string, fn: (arg: any) => void): void; // eslint-disable-line @typescript-eslint/no-explicit-any
}
export interface Emitters {
  propertyExportEmitter: Emitter;
  actorDespawnEmitter: Emitter;
  netDeltaReadEmitter: Emitter;
  parsingEmitter: Emitter;
}

export const parseReplayLib = require('fortnite-replay-parser') as (
  data: Buffer,
  config: Record<string, unknown>,
) => Promise<RawReplay>;
const defaultEmitters = require('fortnite-replay-parser/export/handleEventEmitter') as (e: Emitters) => void;
const basePlayerStateExport = require('fortnite-replay-parser/NetFieldExports/FortPlayerState.json') as {
  properties: Record<string, unknown>;
  [key: string]: unknown;
};
export const parserLibVersion: string = (require('fortnite-replay-parser/package.json') as { version: string }).version;

/**
 * The replay declares TeamIndex / Place / SquadId / TeamKillScore on
 * FortPlayerStateAthena, but the library's stock export does not read them
 * (verified via the library's debug dump: they are listed under
 * "notReadingGroups"). Wire types follow the C# FortniteReplayDecompressor.
 */
export const customNetFieldExports = [
  {
    ...basePlayerStateExport,
    properties: {
      ...basePlayerStateExport.properties,
      TeamIndex: { name: 'TeamIndex', parseFunction: 'readByte', parseType: 'default' },
      SquadId: { name: 'SquadId', parseFunction: 'readByte', parseType: 'default' },
      Place: { name: 'Place', parseFunction: 'readInt32', parseType: 'default' },
      TeamKillScore: { name: 'TeamKillScore', parseFunction: 'readUInt32', parseType: 'default' },
    },
  },
];

/* ------------------------------------------------------------------ */
/* Per-pawn track recorder                                              */
/* ------------------------------------------------------------------ */

const PAWN = 'PlayerPawn_Athena.PlayerPawn_Athena_C';
const GAME_STATE = 'Athena_GameState.Athena_GameState_C';
const SAFE_ZONE = 'SafeZoneIndicator.SafeZoneIndicator_C';

/** A jump larger than this AND faster than TELEPORT_SPEED is a teleport. */
const TELEPORT_MIN_CM = 5_000;
const TELEPORT_SPEED_CM_S = 15_000;
const YAW_FORCE_WRITE_DEG = 25;

const angleDiff = (a: number, b: number): number => {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
};

/** All samples of one pawn actor instance (one spawn..despawn lifetime). */
export class PawnTrack {
  stateCh: number | null = null;
  flags = 0;
  dyingAt: number | null = null;
  readonly startT: number;
  endT: number | null = null;
  /** Flat [t,x,y,z,yaw,flags] * n. */
  readonly data: number[] = [];
  /** Sample indices at which a new interpolation segment begins. */
  readonly segStarts: number[] = [];
  n = 0;

  private seen = false;
  private sT = 0; private sX = 0; private sY = 0; private sZ = 0; private sYaw = 0;
  private wT = -Infinity; private wX = 0; private wY = 0; private wZ = 0; private wYaw = 0; private wFlags = -1;
  private pending = false;
  private breakNext = true;

  constructor(readonly channel: number, startT: number, private readonly minInterval: number) {
    this.startT = startT;
  }

  setFlag(bit: number, on: boolean): void {
    this.flags = on ? this.flags | bit : this.flags & ~bit;
  }

  addSample(t: number, x: number, y: number, z: number, yaw: number): void {
    if (![t, x, y, z].every(Number.isFinite)) return;
    if (this.seen) {
      if (t < this.sT - 1e-4) return; // out of order: ignore
      const dt = Math.max(t - this.sT, 1e-3);
      const dist = Math.hypot(x - this.sX, y - this.sY, z - this.sZ);
      if (dist > TELEPORT_MIN_CM && dist / dt > TELEPORT_SPEED_CM_S) {
        this.flushPending();
        this.breakNext = true;
        this.seen = true;
        this.sT = t; this.sX = x; this.sY = y; this.sZ = z; this.sYaw = yaw;
        this.write(t, x, y, z, yaw);
        return;
      }
    }
    this.seen = true;
    this.sT = t; this.sX = x; this.sY = y; this.sZ = z; this.sYaw = yaw;

    const force =
      this.n === 0 ||
      this.breakNext ||
      this.flags !== this.wFlags ||
      t - this.wT >= this.minInterval ||
      angleDiff(yaw, this.wYaw) > YAW_FORCE_WRITE_DEG;
    if (force) this.write(t, x, y, z, yaw);
    else this.pending = true;
  }

  private flushPending(): void {
    if (this.pending && this.sT > this.wT) this.write(this.sT, this.sX, this.sY, this.sZ, this.sYaw);
    this.pending = false;
  }

  private write(t: number, x: number, y: number, z: number, yaw: number): void {
    if (this.breakNext || this.n === 0) {
      this.segStarts.push(this.n);
      this.breakNext = false;
    }
    this.data.push(t, x, y, z, yaw, this.flags);
    this.n++;
    this.wT = t; this.wX = x; this.wY = y; this.wZ = z; this.wYaw = yaw; this.wFlags = this.flags;
    this.pending = false;
  }

  /** Finish this pawn lifetime. The last position is held until despawn. */
  close(endT: number): void {
    this.flushPending();
    if (this.n > 0 && endT > this.wT + 1e-3) this.write(endT, this.wX, this.wY, this.wZ, this.wYaw);
    this.endT = endT;
  }
}

export interface ZoneSnapshot {
  announcedAt: number;
  startWorld: number;
  finishWorld: number;
  lastCenter: RawVec | null;
  lastRadius: number | null;
  nextCenter: RawVec | null;
  nextRadius: number | null;
}

export interface RecorderOptions {
  sampleIntervalSec: number;
  onProgress?: (fraction: number, message: string) => void;
}

export class PawnRecorder {
  readonly pawns: PawnTrack[] = [];
  readonly zones: ZoneSnapshot[] = [];
  readonly worldOffsets: number[] = [];
  aircraftStartWorld: number | null = null;
  /** Captured from the first callback; same objects as result.gameData. */
  states: { players?: Record<string, RawPlayerState>; pawnChannelToStateChannel?: Record<string, number> } | null = null;
  lastSeenT = 0;

  private readonly live = new Map<number, PawnTrack>();
  private readonly zoneState: Record<string, any> = {}; // eslint-disable-line @typescript-eslint/no-explicit-any
  private lastReported = -1;

  constructor(private readonly opts: RecorderOptions) {}

  /** Pass this as `handleEventEmitter` to the parser. */
  readonly handleEventEmitter = (emitters: Emitters): void => {
    // Keep ALL of the library's default handlers (players, game state, ...)
    // and add ours on top. Our listeners run after the defaults, so the
    // pawn -> player-state channel map is already up to date.
    defaultEmitters(emitters);
    emitters.propertyExportEmitter.on(PAWN, (a) => this.onPawn(a));
    emitters.actorDespawnEmitter.on(PAWN, (a) => this.onPawnDespawn(a));
    emitters.propertyExportEmitter.on(GAME_STATE, (a) => this.onGameState(a));
    emitters.propertyExportEmitter.on(SAFE_ZONE, (a) => this.onSafeZone(a));
  };

  /** Close pawns that were still alive when the replay ended. */
  finish(endT: number): void {
    for (const p of this.live.values()) p.close(Math.max(endT, p.startT));
    this.live.clear();
  }

  private onPawn(a: any): void { // eslint-disable-line @typescript-eslint/no-explicit-any
    const { chIndex, data, timeSeconds, changedProperties, states, globalData } = a;
    this.states ??= states;
    if (timeSeconds > this.lastSeenT) this.lastSeenT = timeSeconds;

    let p = this.live.get(chIndex);
    if (!p) {
      p = new PawnTrack(chIndex, timeSeconds, this.opts.sampleIntervalSec);
      this.live.set(chIndex, p);
      this.pawns.push(p);
    }

    for (const key of changedProperties as string[]) {
      switch (key) {
        case 'bIsSkydiving': p.setFlag(FLAG.SKYDIVING, !!data.bIsSkydiving); break;
        case 'bIsParachuteOpen': p.setFlag(FLAG.PARACHUTE, !!data.bIsParachuteOpen); break;
        case 'bIsDBNO': p.setFlag(FLAG.DBNO, !!data.bIsDBNO); break;
        case 'Vehicle': p.setFlag(FLAG.VEHICLE, !!data.Vehicle); break;
        case 'bIsCrouched': p.setFlag(FLAG.CROUCHED, !!data.bIsCrouched); break;
        case 'bIsDying':
          p.setFlag(FLAG.DYING, !!data.bIsDying);
          if (data.bIsDying && p.dyingAt === null) p.dyingAt = timeSeconds;
          break;
        default: break;
      }
    }

    const stateCh = states?.pawnChannelToStateChannel?.[chIndex];
    if (stateCh !== undefined) p.stateCh = stateCh;

    const m = data.ReplicatedMovement;
    if (m?.location) p.addSample(timeSeconds, m.location.x, m.location.y, m.location.z, m.rotation?.yaw ?? 0);

    const lengthMs: number | undefined = globalData?.info?.LengthInMs;
    if (lengthMs && this.opts.onProgress) {
      const frac = Math.min(1, timeSeconds / (lengthMs / 1000));
      if (frac - this.lastReported >= 0.01) {
        this.lastReported = frac;
        this.opts.onProgress(frac, `Reading match data… ${Math.round(frac * 100)}%`);
      }
    }
  }

  private onPawnDespawn(a: any): void { // eslint-disable-line @typescript-eslint/no-explicit-any
    const p = this.live.get(a.chIndex);
    if (!p) return;
    const t = typeof a.timeSeconds === 'number' ? a.timeSeconds : this.lastSeenT;
    p.close(Math.max(t, p.startT));
    this.live.delete(a.chIndex);
  }

  private onGameState(a: any): void { // eslint-disable-line @typescript-eslint/no-explicit-any
    const { data, timeSeconds } = a;
    const wt = data.ReplicatedWorldTimeSecondsDouble ?? data.ReplicatedWorldTimeSeconds;
    if (typeof wt === 'number' && Number.isFinite(wt) && wt > 0) this.worldOffsets.push(wt - timeSeconds);
    if (typeof data.AircraftStartTime === 'number' && data.AircraftStartTime > 0) {
      this.aircraftStartWorld = data.AircraftStartTime;
    }
  }

  private onSafeZone(a: any): void { // eslint-disable-line @typescript-eslint/no-explicit-any
    const { data, timeSeconds, changedProperties } = a;
    for (const key of changedProperties as string[]) this.zoneState[key] = data[key];
    const s = this.zoneState;
    if (s.SafeZoneStartShrinkTime && s.SafeZoneFinishShrinkTime && data.SafeZoneStartShrinkTime && data.SafeZoneFinishShrinkTime) {
      this.zones.push({
        announcedAt: timeSeconds,
        startWorld: s.SafeZoneStartShrinkTime,
        finishWorld: s.SafeZoneFinishShrinkTime,
        lastCenter: s.LastCenter ? { ...s.LastCenter } : null,
        lastRadius: typeof s.LastRadius === 'number' ? s.LastRadius : null,
        nextCenter: s.NextCenter ? { ...s.NextCenter } : null,
        nextRadius: typeof s.NextRadius === 'number' ? s.NextRadius : null,
      });
    }
  }

  /** world-time minus replay-time, using the median of all GameState samples. */
  worldOffset(): number | null {
    if (this.worldOffsets.length === 0) return null;
    const s = [...this.worldOffsets].sort((a, b) => a - b);
    return s[Math.floor(s.length / 2)] ?? null;
  }
}
