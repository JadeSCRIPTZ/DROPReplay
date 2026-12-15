/**
 * Per-frame scratch state shared between viewer layers. PlayersLayer fills it
 * once per frame; name tags, picking and the camera read it. It is plain
 * typed arrays on purpose: nothing here may trigger a React render.
 */
export interface FrameState {
  capacity: number;
  /** Number of visible players this frame. */
  count: number;
  /** playerId of each visible slot. */
  ids: Int32Array;
  /** Feet position in Three space (x,y,z) per slot. */
  pos: Float32Array;
  flags: Int32Array;
  /** Slot index of a player this frame, or -1. */
  slotOf: Int32Array;
  time: number;
}

export const frame: FrameState = {
  capacity: 0,
  count: 0,
  ids: new Int32Array(0),
  pos: new Float32Array(0),
  flags: new Int32Array(0),
  slotOf: new Int32Array(0),
  time: 0,
};

export function ensureFrameCapacity(n: number): void {
  if (frame.capacity >= n) return;
  frame.capacity = n;
  frame.ids = new Int32Array(n);
  frame.pos = new Float32Array(n * 3);
  frame.flags = new Int32Array(n);
  frame.slotOf = new Int32Array(n).fill(-1);
}
