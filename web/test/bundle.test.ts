import { describe, expect, it } from 'vitest';
import { TRACK_STRIDE } from '@shared/constants';
import { BundleFormatError, bundleFileName, decodeBundle, encodeBundle } from '../src/core/bundleFile';
import { generateDemo } from '../src/core/demo';
import type { ReplayBundle } from '../src/core/replay';

const toBuf = async (b: ReplayBundle) => encodeBundle(b).arrayBuffer();
const demo = generateDemo();

describe('.dropreplay files', () => {
  it('round-trips a replay exactly', async () => {
    const out = decodeBundle(await toBuf(demo));
    // JSON cannot represent -0, so compare with the JSON-normalized original (the file's contract).
    expect(out.data).toEqual(JSON.parse(JSON.stringify(demo.data)));
    expect(out.buffer.length).toBe(demo.data.sampleCount * TRACK_STRIDE);
    expect(Array.from(out.buffer.subarray(0, 600))).toEqual(Array.from(demo.buffer.subarray(0, 600)));
    expect(out.data.meta.source).toBe('demo'); // the synthetic label survives export/import
  });

  it('rejects files that are not DROPReplay files or are truncated', async () => {
    expect(() => decodeBundle(new TextEncoder().encode('hello world, not a replay').buffer)).toThrow(BundleFormatError);
    expect(() => decodeBundle(new ArrayBuffer(4))).toThrow(/not a DROPReplay/);
    const full = await toBuf(demo);
    expect(() => decodeBundle(full.slice(0, full.byteLength - 40))).toThrow(BundleFormatError);
    expect(() => decodeBundle(full.slice(0, 200))).toThrow(BundleFormatError);
  });

  it('rejects tracks that point outside the movement data', async () => {
    const bad = structuredClone(demo);
    bad.data.players[0]!.segments = [{ start: bad.data.sampleCount - 1, count: 50 }];
    expect(() => decodeBundle(encodeBundleSync(bad))).toThrow(/outside the movement data/);
  });

  it('rejects samples out of time order, events pointing at missing players and a wrong format version', async () => {
    const a = structuredClone(demo);
    const seg = a.data.players[0]!.segments[0]!;
    a.buffer = a.buffer.slice();
    a.buffer[(seg.start + 2) * TRACK_STRIDE] = -5;
    expect(() => decodeBundle(encodeBundleSync(a))).toThrow(/out of time order/);

    const b = structuredClone(demo);
    b.data.events[0]!.targetId = 9999;
    expect(() => decodeBundle(encodeBundleSync(b))).toThrow(/does not exist/);

    const c = structuredClone(demo);
    (c.data.meta as { schemaVersion: number }).schemaVersion = 99;
    expect(() => decodeBundle(encodeBundleSync(c))).toThrow(/data format 99/);
  });

  it('rejects non-finite numbers in the movement data', () => {
    const a = structuredClone(demo);
    a.buffer = a.buffer.slice();
    a.buffer[7] = Number.NaN;
    expect(() => decodeBundle(encodeBundleSync(a))).toThrow(/invalid numbers/);
  });

  it('builds safe file names', () => {
    expect(bundleFileName('client-17.40-full.replay')).toBe('client-17.40-full.dropreplay');
    expect(bundleFileName('../../etc/pass wd.replay')).not.toContain('/');
    expect(bundleFileName('')).toBe('replay.dropreplay');
  });
});

/** Synchronous encode for corrupted-fixture tests (Blob has no sync read in Node). */
function encodeBundleSync(b: ReplayBundle): ArrayBuffer {
  const json = new TextEncoder().encode(JSON.stringify(b.data));
  const padded = Math.ceil(json.length / 4) * 4;
  const out = new Uint8Array(12 + padded + b.data.sampleCount * TRACK_STRIDE * 4);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, 0x52505244, true);
  dv.setUint32(4, 1, true);
  dv.setUint32(8, padded, true);
  out.set(json, 12);
  out.fill(0x20, 12 + json.length, 12 + padded);
  out.set(new Uint8Array(b.buffer.buffer, b.buffer.byteOffset, b.data.sampleCount * TRACK_STRIDE * 4), 12 + padded);
  return out.buffer;
}
