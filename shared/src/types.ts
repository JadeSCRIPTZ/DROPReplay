/**
 * Normalized replay data model. This is the single contract between the
 * parser adapters (server) and the viewer (web). Every field is either taken
 * from the replay or is explicitly marked as derived / unavailable.
 *
 * All world coordinates are raw Unreal Engine units (centimetres, X forward,
 * Y right, Z up, left-handed). Conversion to Three.js happens in exactly one
 * place: web/src/core/coords.ts.
 */

export type DataSource = 'replay' | 'demo';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface BuildInfo {
  branch: string | null;
  major: number | null;
  minor: number | null;
  changelist: number | null;
  engineNetworkVersion: number | null;
}

export interface ReplayMeta {
  schemaVersion: number;
  /** 'demo' means synthetic data. Never show it as a real match. */
  source: DataSource;
  fileName: string;
  fileSizeBytes: number;
  parser: { id: string; name: string; version: string };
  build: BuildInfo | null;
  recordedAt: string | null;
  durationSec: number;
  playlist: string | null;
  isEncrypted: boolean;
  playerCount: number;
  humanCount: number;
  botCount: number;
  teamCount: number | null;
  /** Minimum spacing between stored samples per pawn (decimation). */
  sampleIntervalSec: number;
  parseMs: number;
}

export interface TrackSegment {
  /** First sample index (NOT float index) inside the track buffer. */
  start: number;
  /** Number of samples. Samples inside a segment are interpolated. */
  count: number;
}

export interface PlayerInfo {
  /** Index in ReplayData.players. Stable for the life of the replay. */
  id: number;
  name: string;
  isBot: boolean;
  /** TeamIndex replicated on the player state, if present in this build. */
  team: number | null;
  squad: number | null;
  /** KillScore from the player state. */
  kills: number | null;
  /** Final placement (Place). */
  placement: number | null;
  /** Death cause from the player state (e.g. "Rifle"), if the replay has it. */
  deathCause: string | null;
  /** Seconds. From an elimination event or a pawn "dying" state. */
  eliminatedAt: number | null;
  eliminatedAtSource: 'event-chunk' | 'pawn-state' | 'demo' | null;
  segments: TrackSegment[];
  /** Seconds covered by tracked segments. */
  trackedSeconds: number;
  firstSeen: number | null;
  lastSeen: number | null;
}

export type ReplayEventType = 'elimination' | 'knockdown' | 'death' | 'storm';

export interface ReplayEvent {
  id: number;
  t: number;
  type: ReplayEventType;
  /** Eliminator / knocker, if the replay says who and we can resolve them. */
  actorId: number | null;
  /** Victim. */
  targetId: number | null;
  actorLabel: string | null;
  targetLabel: string | null;
  /** Weapon name, or an explicit "unmapped code N" string. Never guessed. */
  weapon: string | null;
  /** Where it happened (UE units), if known. */
  position: Vec3 | null;
  /** How position was obtained. null when position is null. */
  positionSource: 'victim-track' | 'storm' | null;
  /** Where the event itself came from. */
  source: 'event-chunk' | 'pawn-state' | 'safezone' | 'demo';
  detail: string | null;
}

export interface StormPhase {
  index: number;
  /** Replay seconds at which this circle was first announced, if known. */
  announcedAt: number | null;
  shrinkStart: number;
  shrinkEnd: number;
  fromCenter: Vec3;
  fromRadius: number;
  toCenter: Vec3;
  toRadius: number;
}

export interface Bounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
}

export interface GroundHeightmap {
  /**
   * 'replay-footprints': inferred from where grounded players actually
   *   walked (real data, interpolated elsewhere).
   * 'procedural': synthetic (demo mode only).
   */
  source: 'replay-footprints' | 'procedural';
  minX: number;
  minY: number;
  cell: number;
  cols: number;
  rows: number;
  /** Row-major (y rows, x cols), UE units (cm). */
  heights: number[];
  /** 1 where at least one real grounded sample fell in the cell. */
  observed: number[];
}

/** Own-player stats from the replay's AthenaMatchStats event, if present. */
export interface OwnerMatchStats {
  accuracy: number | null;
  assists: number | null;
  eliminations: number | null;
  weaponDamage: number | null;
  otherDamage: number | null;
  damageToPlayers: number | null;
  revives: number | null;
  damageTaken: number | null;
  damageToStructures: number | null;
  materialsGathered: number | null;
  materialsUsed: number | null;
  totalTraveled: number | null;
}

export interface TeamResult {
  placement: number | null;
  totalPlayers: number | null;
}

/** What this replay actually contained. The UI uses it to be honest. */
export interface Capabilities {
  positions: boolean;
  rotations: boolean;
  eliminations: boolean;
  knockdowns: boolean;
  /** Deaths derived from pawn state (not from an elimination event). */
  derivedDeaths: boolean;
  storm: boolean;
  teams: boolean;
  placements: boolean;
  kills: boolean;
  ownerStats: boolean;
  damage: boolean;
  groundHeightmap: boolean;
}

export interface ReplayData {
  meta: ReplayMeta;
  capabilities: Capabilities;
  players: PlayerInfo[];
  events: ReplayEvent[];
  storm: StormPhase[];
  bounds: Bounds | null;
  ground: GroundHeightmap | null;
  ownerStats: OwnerMatchStats | null;
  teamResult: TeamResult | null;
  /** Total samples in the binary track buffer. */
  sampleCount: number;
  /** Human-readable limitations and caveats for this replay. */
  warnings: string[];
}

export type JobStatus = 'queued' | 'parsing' | 'done' | 'error';

export interface JobState {
  id: string;
  status: JobStatus;
  stage: string;
  /** 0..1 */
  progress: number;
  message: string;
  fileName: string;
  fileSizeBytes: number;
  error: { code: string; message: string } | null;
}

export interface ApiError {
  error: { code: string; message: string };
}
