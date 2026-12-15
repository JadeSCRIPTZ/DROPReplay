/**
 * THE ONLY place where Unreal Engine coordinates are converted to Three.js.
 *
 * Unreal (replay data):  X = north/forward, Y = east/right, Z = up, left-handed, 1 unit = 1 cm.
 *   yaw is measured in degrees, 0 = facing +X, positive = clockwise seen from above.
 * Three.js (scene):      X = east, Y = up, Z = south (so -Z = north), right-handed, 1 unit = 1 m.
 *
 *   three.x =  ue.y * 0.01
 *   three.y =  ue.z * 0.01
 *   three.z = -ue.x * 0.01
 *
 * Unreal is left-handed and Three.js is right-handed, so this mapping has
 * determinant -1 by necessity. What it preserves is the physical scene:
 * compass directions are kept (north is "up" on a top-down map, east is
 * "right"), so nothing is mirrored. Verified by test/core.test.ts.
 */
export const UE_UNIT_M = 0.01;
const DEG2RAD = Math.PI / 180;

export interface V3 {
  x: number;
  y: number;
  z: number;
}

export function ueToThree(x: number, y: number, z: number, out: V3 = { x: 0, y: 0, z: 0 }): V3 {
  out.x = y * UE_UNIT_M;
  out.y = z * UE_UNIT_M;
  out.z = -x * UE_UNIT_M;
  return out;
}

export function threeToUe(x: number, y: number, z: number, out: V3 = { x: 0, y: 0, z: 0 }): V3 {
  out.x = -z / UE_UNIT_M;
  out.y = x / UE_UNIT_M;
  out.z = y / UE_UNIT_M;
  return out;
}

/** Three.js Object3D.rotation.y (radians) for an Unreal yaw in degrees. */
export function ueYawToThreeRotY(yawDeg: number): number {
  return -yawDeg * DEG2RAD;
}

/** Shortest-path interpolation between two angles in degrees. */
export function lerpAngleDeg(a: number, b: number, t: number): number {
  let d = (b - a) % 360;
  if (d > 180) d -= 360;
  else if (d < -180) d += 360;
  return a + d * t;
}
