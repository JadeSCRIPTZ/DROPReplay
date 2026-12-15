/**
 * Constants shared by the server (which writes the track buffer) and the web
 * app (which reads it). Changing any of these is a breaking change to the
 * binary track format — bump SCHEMA_VERSION when you do.
 */
export const SCHEMA_VERSION = 1;

/** Number of float32 values per track sample: t, x, y, z, yaw, flags. */
export const TRACK_STRIDE = 6;

/** Sample column indices inside the Float32 track buffer. */
export const COL = { T: 0, X: 1, Y: 2, Z: 3, YAW: 4, FLAGS: 5 } as const;

/**
 * Per-sample pawn state flags (stored in the float column as an integer).
 * All of them come straight from replicated PlayerPawn properties.
 */
export const FLAG = {
  SKYDIVING: 1, // bIsSkydiving
  PARACHUTE: 2, // bIsParachuteOpen
  DBNO: 4, // bIsDBNO (knocked / down but not out)
  VEHICLE: 8, // Vehicle property is set
  DYING: 16, // bIsDying
  CROUCHED: 32, // bIsCrouched
} as const;

/**
 * Interpolation policy (documented in docs/DATA_FORMAT.md).
 * A pawn that stands still sends no updates, so a long gap between two
 * samples usually means "did not move", not "moved slowly". For gaps longer
 * than HOLD_GAP_SEC we therefore hold the previous position and only glide
 * during the last GLIDE_SEC before the next sample.
 */
export const HOLD_GAP_SEC = 2.0;
export const GLIDE_SEC = 0.25;

/**
 * A pawn's replicated location is the centre of its collision capsule, not its
 * feet. The viewer draws feet this far below the sample, and the server
 * subtracts it when inferring ground height from footprints, so models stand
 * on the inferred ground. 88 cm is Unreal's default character capsule half
 * height; it is an ASSUMPTION (documented in docs/DATA_FORMAT.md) and is only
 * visual: it never changes extracted positions.
 */
export const PAWN_CAPSULE_HALF_HEIGHT_CM = 88;
