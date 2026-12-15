import { BufferAttribute, BufferGeometry, Float32BufferAttribute } from 'three';
import type { GroundHeightmap } from '@shared/types';
import { ueToThree } from '../core/coords';

export interface TextureBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

const LOW: [number, number, number] = [0.1, 0.16, 0.14];
const MID: [number, number, number] = [0.22, 0.29, 0.24];
const HIGH: [number, number, number] = [0.58, 0.6, 0.55];
const UNSEEN: [number, number, number] = [0.085, 0.105, 0.14];

const mix = (a: number[], b: number[], t: number): [number, number, number] => [a[0]! + (b[0]! - a[0]!) * t, a[1]! + (b[1]! - a[1]!) * t, a[2]! + (b[2]! - a[2]!) * t];

/**
 * Build a displaced grid from a ground heightmap, in Three space.
 * Triangle winding is chosen so normals point up (verified by a test).
 * Cells nobody walked on (observed = 0) are tinted darker so interpolated
 * terrain is never mistaken for measured terrain.
 */
export function buildTerrainGeometry(g: GroundHeightmap, tex?: TextureBounds | null): BufferGeometry {
  const { cols, rows, cell, minX, minY, heights, observed } = g;
  const n = cols * rows;
  const pos = new Float32Array(n * 3);
  const col = new Float32Array(n * 3);
  const uv = new Float32Array(n * 2);

  let lo = Infinity;
  let hi = -Infinity;
  for (let i = 0; i < n; i++) {
    if (heights[i]! < lo) lo = heights[i]!;
    if (heights[i]! > hi) hi = heights[i]!;
  }
  const span = Math.max(1, hi - lo);
  const tmp = { x: 0, y: 0, z: 0 };

  for (let cy = 0; cy < rows; cy++) {
    for (let cx = 0; cx < cols; cx++) {
      const i = cy * cols + cx;
      const ueX = minX + cx * cell;
      const ueY = minY + cy * cell;
      ueToThree(ueX, ueY, heights[i]!, tmp);
      pos[i * 3] = tmp.x;
      pos[i * 3 + 1] = tmp.y;
      pos[i * 3 + 2] = tmp.z;

      const h = (heights[i]! - lo) / span;
      let c = h < 0.5 ? mix(LOW, MID, h * 2) : mix(MID, HIGH, (h - 0.5) * 2);
      if (!observed[i]) c = mix(c, UNSEEN, 0.6);
      col[i * 3] = c[0];
      col[i * 3 + 1] = c[1];
      col[i * 3 + 2] = c[2];

      const b = tex ?? { minX, maxX: minX + (cols - 1) * cell, minY, maxY: minY + (rows - 1) * cell };
      uv[i * 2] = (ueY - b.minY) / (b.maxY - b.minY); // east
      uv[i * 2 + 1] = (ueX - b.minX) / (b.maxX - b.minX); // north = top of image
    }
  }

  const idx = new Uint32Array((cols - 1) * (rows - 1) * 6);
  let k = 0;
  for (let cy = 0; cy < rows - 1; cy++) {
    for (let cx = 0; cx < cols - 1; cx++) {
      const i00 = cy * cols + cx;
      const i10 = i00 + 1; // +X (north)
      const i01 = i00 + cols; // +Y (east)
      const i11 = i01 + 1;
      idx[k++] = i00; idx[k++] = i01; idx[k++] = i10;
      idx[k++] = i10; idx[k++] = i01; idx[k++] = i11;
    }
  }

  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new Float32BufferAttribute(col, 3));
  geo.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  geo.setIndex(new BufferAttribute(idx, 1));
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

/** Bilinear ground height (Unreal cm) at a world position, or null outside the map. */
export function groundHeightAt(g: GroundHeightmap, x: number, y: number): number | null {
  const fx = (x - g.minX) / g.cell;
  const fy = (y - g.minY) / g.cell;
  if (fx < 0 || fy < 0 || fx > g.cols - 1 || fy > g.rows - 1) return null;
  const x0 = Math.min(g.cols - 2, Math.floor(fx));
  const y0 = Math.min(g.rows - 2, Math.floor(fy));
  const tx = fx - x0;
  const ty = fy - y0;
  const h = (cx: number, cy: number) => g.heights[cy * g.cols + cx]!;
  return (h(x0, y0) * (1 - tx) + h(x0 + 1, y0) * tx) * (1 - ty) + (h(x0, y0 + 1) * (1 - tx) + h(x0 + 1, y0 + 1) * tx) * ty;
}
