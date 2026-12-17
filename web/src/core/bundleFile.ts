/**
 * `.dropreplay`: a parsed replay in one file (normalized JSON + the Float32
 * track buffer). It is what lets the static site (GitHub Pages) show real
 * matches without a server: parse once locally, then open the file anywhere.
 *
 * Layout (little endian):
 *   0   4  magic "DRPR"
 *   4   4  format version (1)
 *   8   4  byte length N of the JSON
 *   12  N  ReplayData as UTF-8 JSON, padded with spaces to a multiple of 4
 *   ..  *  Float32 samples, ReplayData.sampleCount * TRACK_STRIDE floats
 *
 * Files can come from other people, so decoding validates everything the
 * viewer relies on instead of trusting it.
 */
import { COL, SCHEMA_VERSION, TRACK_STRIDE } from '@shared/constants';
import type { ReplayData } from '@shared/types';
import type { ReplayBundle } from './replay';

export const BUNDLE_EXTENSION = '.dropreplay';
const MAGIC = 0x52505244; // "DRPR" read as a little-endian u32
const FORMAT_VERSION = 1;
const MAX_JSON_BYTES = 64 * 1024 * 1024;
const MAX_PLAYERS = 4000;
const MAX_EVENTS = 200_000;

export class BundleFormatError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BundleFormatError';
  }
}

export function encodeBundle(bundle: ReplayBundle): Blob {
  const json = new TextEncoder().encode(JSON.stringify(bundle.data));
  const padded = Math.ceil(json.length / 4) * 4;
  const head = new ArrayBuffer(12);
  const dv = new DataView(head);
  dv.setUint32(0, MAGIC, true);
  dv.setUint32(4, FORMAT_VERSION, true);
  dv.setUint32(8, padded, true);
  const pad = new Uint8Array(padded - json.length).fill(0x20);
  // Copy the samples so a detached/shared buffer can never leak into the file.
  const samples = bundle.buffer.slice(0, bundle.data.sampleCount * TRACK_STRIDE);
  return new Blob([head, json, pad, samples.buffer as ArrayBuffer], { type: 'application/octet-stream' });
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v);

function fail(msg: string): never {
  throw new BundleFormatError(msg);
}

function validate(data: unknown, buffer: Float32Array): ReplayData {
  if (!isObj(data) || !isObj(data.meta)) fail('The file does not contain replay data.');
  const d = data as unknown as ReplayData;
  if (d.meta.schemaVersion !== SCHEMA_VERSION) {
    fail(`This file uses data format ${String(d.meta.schemaVersion)}, but this version of DROPReplay reads format ${SCHEMA_VERSION}.`);
  }
  if (d.meta.source !== 'replay' && d.meta.source !== 'demo') fail('Unknown replay source.');
  if (!Number.isFinite(d.meta.durationSec) || d.meta.durationSec <= 0 || d.meta.durationSec > 7 * 24 * 3600) fail('Invalid match duration.');
  if (!Array.isArray(d.players) || d.players.length > MAX_PLAYERS) fail('Invalid player list.');
  if (!Array.isArray(d.events) || d.events.length > MAX_EVENTS) fail('Invalid event list.');
  if (!Array.isArray(d.storm) || !Array.isArray(d.warnings)) fail('Invalid storm or notes.');
  if (!isInt(d.sampleCount) || d.sampleCount < 0) fail('Invalid sample count.');
  if (buffer.length !== d.sampleCount * TRACK_STRIDE) fail('The movement data does not match the sample count (file truncated?).');
  if (!isObj(d.capabilities)) fail('Missing capabilities.');

  d.players.forEach((p, i) => {
    if (!isObj(p) || p.id !== i || typeof p.name !== 'string' || p.name.length > 300) fail(`Invalid player #${i}.`);
    if (!Array.isArray(p.segments)) fail(`Invalid track list for player #${i}.`);
    for (const s of p.segments) {
      if (!isObj(s) || !isInt(s.start) || !isInt(s.count) || s.start < 0 || s.count < 2 || s.start + s.count > d.sampleCount) {
        fail(`Player #${i} points outside the movement data.`);
      }
      for (let k = 1; k < s.count; k++) {
        const o = (s.start + k) * TRACK_STRIDE;
        if (!(buffer[o + COL.T]! >= buffer[o - TRACK_STRIDE + COL.T]!)) fail(`Player #${i} has samples out of time order.`);
      }
    }
  });
  for (let i = 0; i < buffer.length; i++) if (!Number.isFinite(buffer[i]!)) fail('The movement data contains invalid numbers.');

  for (const e of d.events) {
    if (!isObj(e) || !Number.isFinite(e.t) || typeof e.type !== 'string') fail('Invalid event.');
    for (const ref of [e.actorId, e.targetId]) {
      if (ref !== null && (!isInt(ref) || ref < 0 || ref >= d.players.length)) fail('An event points to a player that does not exist.');
    }
  }
  for (let i = 1; i < d.events.length; i++) if (d.events[i]!.t < d.events[i - 1]!.t) fail('Events are not in time order.');

  if (d.ground !== null) {
    const g = d.ground;
    if (!isObj(g) || !isInt(g.cols) || !isInt(g.rows) || g.cols < 2 || g.rows < 2 || g.cols > 2048 || g.rows > 2048) fail('Invalid terrain.');
    if (!Array.isArray(g.heights) || g.heights.length !== g.cols * g.rows || !Array.isArray(g.observed) || g.observed.length !== g.cols * g.rows) fail('Invalid terrain data.');
    if (!(g.cell > 0)) fail('Invalid terrain cell size.');
  }
  return d;
}

export function decodeBundle(file: ArrayBuffer): ReplayBundle {
  if (file.byteLength < 12) fail('This is not a DROPReplay file.');
  const dv = new DataView(file);
  if (dv.getUint32(0, true) !== MAGIC) fail('This is not a DROPReplay file.');
  const version = dv.getUint32(4, true);
  if (version !== FORMAT_VERSION) fail(`Unsupported file version ${version}.`);
  const jsonLen = dv.getUint32(8, true);
  if (jsonLen > MAX_JSON_BYTES || 12 + jsonLen > file.byteLength || jsonLen % 4 !== 0) fail('This file is damaged or incomplete (its header does not match its size).');

  let data: unknown;
  try {
    data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(new Uint8Array(file, 12, jsonLen)));
  } catch {
    fail('The replay data inside the file is damaged.');
  }
  const bytes = file.byteLength - 12 - jsonLen;
  if (bytes % 4 !== 0) fail('The movement data is damaged.');
  const buffer = new Float32Array(file.slice(12 + jsonLen)); // aligned copy
  const checked = validate(data, buffer);
  return { id: crypto.randomUUID(), data: checked, buffer };
}

/** "match.replay" -> "match.dropreplay". */
export function bundleFileName(replayName: string): string {
  const base = replayName.replace(/\.(replay|dropreplay)$/i, '').replace(/[^\w.\- ()]+/g, '_').slice(0, 80) || 'replay';
  return base + BUNDLE_EXTENSION;
}

export function downloadBundle(bundle: ReplayBundle): void {
  const url = URL.createObjectURL(encodeBundle(bundle));
  const a = document.createElement('a');
  a.href = url;
  a.download = bundleFileName(bundle.data.meta.fileName);
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
