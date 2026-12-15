import type { ReplayData } from '@shared/types';
import type { ReplayBundle } from './replay';

/**
 * The replay library lives in the browser (IndexedDB). Replays are never kept
 * on the server and never sent anywhere except the app's own backend for
 * parsing.
 */
export interface LibraryEntry {
  id: string;
  savedAt: number;
  fileName: string;
  fileSizeBytes: number;
  durationSec: number;
  playerCount: number;
  humanCount: number;
  eliminations: number;
  build: string | null;
  playlist: string | null;
  tracked: number;
}

const DB = 'dropreplay';
const ENTRIES = 'entries';
const BLOBS = 'blobs';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore(ENTRIES, { keyPath: 'id' });
      req.result.createObjectStore(BLOBS, { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function tx<T>(db: IDBDatabase, stores: string[], mode: IDBTransactionMode, fn: (t: IDBTransaction) => IDBRequest | void): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = db.transaction(stores, mode);
    const r = fn(t);
    t.oncomplete = () => resolve((r ? r.result : undefined) as T);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
}

export function summarize(id: string, data: ReplayData): LibraryEntry {
  const b = data.meta.build;
  return {
    id,
    savedAt: Date.now(),
    fileName: data.meta.fileName,
    fileSizeBytes: data.meta.fileSizeBytes,
    durationSec: data.meta.durationSec,
    playerCount: data.meta.playerCount,
    humanCount: data.meta.humanCount,
    eliminations: data.events.filter((e) => e.type === 'elimination' || e.type === 'death').length,
    build: b?.major != null ? `${b.major}.${b.minor ?? 0}` : null,
    playlist: data.meta.playlist,
    tracked: data.players.filter((p) => p.segments.length > 0).length,
  };
}

export async function saveToLibrary(bundle: ReplayBundle): Promise<LibraryEntry> {
  const db = await open();
  const entry = summarize(bundle.id, bundle.data);
  // Copy so the viewer's buffer is not detached by structured cloning.
  const buffer = bundle.buffer.slice().buffer;
  await tx(db, [ENTRIES, BLOBS], 'readwrite', (t) => {
    t.objectStore(ENTRIES).put(entry);
    t.objectStore(BLOBS).put({ id: bundle.id, data: bundle.data, buffer });
  });
  db.close();
  return entry;
}

export async function listLibrary(): Promise<LibraryEntry[]> {
  const db = await open();
  const all = await tx<LibraryEntry[]>(db, [ENTRIES], 'readonly', (t) => t.objectStore(ENTRIES).getAll());
  db.close();
  return all.sort((a, b) => b.savedAt - a.savedAt);
}

export async function loadFromLibrary(id: string): Promise<ReplayBundle | null> {
  const db = await open();
  const rec = await tx<{ id: string; data: ReplayData; buffer: ArrayBuffer } | undefined>(db, [BLOBS], 'readonly', (t) => t.objectStore(BLOBS).get(id));
  db.close();
  return rec ? { id: rec.id, data: rec.data, buffer: new Float32Array(rec.buffer) } : null;
}

export async function deleteFromLibrary(id: string): Promise<void> {
  const db = await open();
  await tx(db, [ENTRIES, BLOBS], 'readwrite', (t) => {
    t.objectStore(ENTRIES).delete(id);
    t.objectStore(BLOBS).delete(id);
  });
  db.close();
}

export async function clearLibrary(): Promise<void> {
  const db = await open();
  await tx(db, [ENTRIES, BLOBS], 'readwrite', (t) => {
    t.objectStore(ENTRIES).clear();
    t.objectStore(BLOBS).clear();
  });
  db.close();
}
