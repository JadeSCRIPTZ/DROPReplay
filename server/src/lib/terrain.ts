import type { Bounds, GroundHeightmap } from '../../../shared/src/types';

/** Percentile of a numeric array (sorts a copy). */
export function percentile(values: ArrayLike<number>, p: number): number {
  if (values.length === 0) return 0;
  const sorted = Float64Array.from(values as ArrayLike<number>).sort();
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.floor(p * (sorted.length - 1))));
  return sorted[idx] ?? 0;
}

export interface GroundPoint { x: number; y: number; z: number }

/**
 * Infer a ground heightmap from where grounded players actually stood.
 *
 *  - Each cell takes the median Z of the grounded samples inside it.
 *  - Cells without samples are filled by diffusion from observed neighbours
 *    (they are flagged observed=0 so the viewer can show them as inferred).
 *
 * This is derived from real replay data; it is NOT the real Fortnite terrain
 * and the UI labels it as such.
 */
export function buildGroundHeightmap(
  points: GroundPoint[],
  bounds: Bounds,
  targetCols = 128,
): GroundHeightmap | null {
  if (points.length < 200) return null;
  const width = bounds.maxX - bounds.minX;
  const height = bounds.maxY - bounds.minY;
  if (!(width > 0) || !(height > 0)) return null;

  const cell = Math.max(100, Math.ceil(Math.max(width, height) / targetCols / 100) * 100);
  const cols = Math.ceil(width / cell) + 1;
  const rows = Math.ceil(height / cell) + 1;
  const buckets = new Map<number, number[]>();

  for (const p of points) {
    const cx = Math.floor((p.x - bounds.minX) / cell);
    const cy = Math.floor((p.y - bounds.minY) / cell);
    if (cx < 0 || cy < 0 || cx >= cols || cy >= rows) continue;
    const k = cy * cols + cx;
    const arr = buckets.get(k);
    if (arr) arr.push(p.z);
    else buckets.set(k, [p.z]);
  }
  if (buckets.size < 10) return null;

  const heights = new Float64Array(cols * rows);
  const observed = new Uint8Array(cols * rows);
  let sum = 0;
  for (const [k, arr] of buckets) {
    arr.sort((a, b) => a - b);
    const med = arr[Math.floor(arr.length / 2)] ?? 0;
    heights[k] = med;
    observed[k] = 1;
    sum += med;
  }
  const mean = sum / buckets.size;
  for (let i = 0; i < heights.length; i++) if (!observed[i]) heights[i] = mean;

  // Gauss-Seidel diffusion: unobserved cells relax towards neighbour average.
  for (let iter = 0; iter < 80; iter++) {
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const i = y * cols + x;
        if (observed[i]) continue;
        let acc = 0;
        let n = 0;
        if (x > 0) { acc += heights[i - 1]!; n++; }
        if (x < cols - 1) { acc += heights[i + 1]!; n++; }
        if (y > 0) { acc += heights[i - cols]!; n++; }
        if (y < rows - 1) { acc += heights[i + cols]!; n++; }
        if (n) heights[i] = acc / n;
      }
    }
  }

  return {
    source: 'replay-footprints',
    minX: bounds.minX,
    minY: bounds.minY,
    cell,
    cols,
    rows,
    heights: Array.from(heights, (v) => Math.round(v)),
    observed: Array.from(observed),
  };
}
