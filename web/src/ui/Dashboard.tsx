import { AlertTriangle, Box, Clock, Download, FileUp, Film, Info, Loader2, Play, Sparkles, Swords, Trash2, Users, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type DragEvent } from 'react';
import { openDemo } from '../App';
import { IS_STATIC_BUILD } from '../api/base';
import { ApiClientError, processReplayFile, type ProcessStatus } from '../api/client';
import { BundleFormatError, BUNDLE_EXTENSION, decodeBundle, downloadBundle } from '../core/bundleFile';
import { useServer } from '../state/server';
import { deleteFromLibrary, listLibrary, loadFromLibrary, saveToLibrary, clearLibrary, type LibraryEntry } from '../core/library';
import { loadBundle } from '../core/replay';
import { cx, formatBytes, formatClock, formatDate } from '../lib/format';
import { useApp } from '../state/store';

const MAX_CLIENT_MB = 300;

type Job =
  | { kind: 'idle' }
  | { kind: 'running'; file: File; status: ProcessStatus; startedAt: number }
  | { kind: 'error'; file: File; code: string; message: string };

const STAGES: { id: ProcessStatus['stage']; label: string }[] = [
  { id: 'uploading', label: 'Upload' },
  { id: 'parsing', label: 'Parse replay' },
  { id: 'downloading', label: 'Load into viewer' },
];

export function Dashboard() {
  const [job, setJob] = useState<Job>({ kind: 'idle' });
  const [library, setLibrary] = useState<LibraryEntry[]>([]);
  const [dragging, setDragging] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const abort = useRef<AbortController | null>(null);
  const openReplay = useApp((s) => s.openReplay);

  const refresh = useCallback(() => {
    listLibrary().then(setLibrary).catch(() => setLibrary([]));
  }, []);
  useEffect(refresh, [refresh]);

  const start = useCallback(
    async (file: File) => {
      const isBundle = /\.dropreplay$/i.test(file.name);
      if (!isBundle && !/\.replay$/i.test(file.name)) {
        setJob({ kind: 'error', file, code: 'BAD_TYPE', message: `Only Fortnite .replay files, or ${BUNDLE_EXTENSION} files exported from DROPReplay, are supported.` });
        return;
      }
      if (file.size > MAX_CLIENT_MB * 1024 * 1024) {
        setJob({ kind: 'error', file, code: 'FILE_TOO_LARGE', message: `This file is ${formatBytes(file.size)}. The limit is ${MAX_CLIENT_MB} MB.` });
        return;
      }
      if (isBundle) {
        // Already-parsed replay: opens entirely in the browser, no server involved.
        try {
          const bundle = decodeBundle(await file.arrayBuffer());
          await saveToLibrary(bundle).catch((e) => console.warn('Could not save to the browser library:', e));
          refresh();
          openReplay(loadBundle(bundle));
        } catch (e) {
          setJob({ kind: 'error', file, code: 'BAD_BUNDLE', message: e instanceof BundleFormatError ? e.message : 'This file could not be read.' });
        }
        return;
      }
      // Raw replay: needs a parser server. Say so up front instead of failing after an upload attempt.
      let server = useServer.getState().status;
      if (server.state !== 'online') server = await useServer.getState().check();
      if (server.state === 'offline') {
        setJob({
          kind: 'error', file, code: 'NO_SERVER',
          message: IS_STATIC_BUILD
            ? 'Reading a raw .replay needs a DROPReplay server, and this hosted site cannot run one (GitHub Pages only serves static files). Run the server on your computer and connect it, or open a .dropreplay file that was exported from an already parsed replay.'
            : server.reason,
        });
        return;
      }
      abort.current?.abort();
      const ac = new AbortController();
      abort.current = ac;
      const startedAt = Date.now();
      setJob({ kind: 'running', file, startedAt, status: { stage: 'uploading', progress: 0, message: 'Starting…' } });
      try {
        const bundle = await processReplayFile(file, (status) => setJob({ kind: 'running', file, startedAt, status }), ac.signal);
        await saveToLibrary(bundle).catch((e) => console.warn('Could not save to the browser library:', e));
        setJob({ kind: 'idle' });
        refresh();
        openReplay(loadBundle(bundle));
      } catch (e) {
        if ((e as Error).name === 'AbortError') return setJob({ kind: 'idle' });
        const err = e instanceof ApiClientError ? e : new ApiClientError('UNKNOWN', 'Something went wrong while processing the replay.');
        setJob({ kind: 'error', file, code: err.code, message: err.message });
      }
    },
    [openReplay, refresh],
  );

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const f = e.dataTransfer.files[0];
    if (f) void start(f);
  };

  const exportEntry = async (id: string) => {
    const b = await loadFromLibrary(id);
    if (b) downloadBundle(b);
  };

  const open = async (id: string) => {
    const b = await loadFromLibrary(id);
    if (b) openReplay(loadBundle(b));
  };

  const totals = library.reduce(
    (a, e) => ({ time: a.time + e.durationSec, players: a.players + e.tracked, elims: a.elims + e.eliminations }),
    { time: 0, players: 0, elims: 0 },
  );
  const latest = library[0];

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-6xl px-5 pb-16 pt-10">
        {/* hero + upload */}
        <section className="grid items-stretch gap-6 lg:grid-cols-[1.05fr_1fr]">
          <div className="rise flex flex-col justify-center">
            <div className="eyebrow mb-3">Fortnite replay analysis</div>
            <h1 className="font-display text-4xl font-bold leading-[1.05] tracking-tight sm:text-5xl">
              Relive every drop
              <br />
              <span className="bg-gradient-to-r from-flame-400 via-flame-500 to-volt-400 bg-clip-text text-transparent">in 3D.</span>
            </h1>
            <p className="mt-4 max-w-md text-[15px] leading-relaxed text-ink-300">
              Drop in a <code className="font-mono text-ink-100">.replay</code> file and DROPReplay rebuilds the match from the data inside it: player movement, eliminations and the storm.
              Anything the replay doesn&apos;t contain is shown as unavailable, never invented.
            </p>
            <div className="mt-6 flex flex-wrap items-center gap-3">
              <button className="btn" onClick={openDemo} data-testid="hero-demo">
                <Sparkles size={15} className="text-volt-300" /> Try Demo Mode
                <span className="chip chip-demo !py-0">synthetic</span>
              </button>
              <span className="text-xs text-ink-400">Files are parsed on a server you run and never sent to third parties.</span>
            </div>
            {IS_STATIC_BUILD && (
              <div className="panel mt-5 flex max-w-md gap-2.5 p-3 text-xs leading-relaxed text-ink-300" data-testid="static-note">
                <Info size={15} className="mt-0.5 flex-none text-volt-300" />
                <div>
                  <b className="text-ink-100">Hosted version.</b> Demo mode and <span className="font-mono">.dropreplay</span> files work right here. Reading a raw <span className="font-mono">.replay</span> needs the server running on your own computer.{' '}
                  <button className="text-volt-300 underline underline-offset-2 hover:text-volt-400" onClick={() => useServer.getState().setSettingsOpen(true)}>Connect your server</button>
                </div>
              </div>
            )}
          </div>

          <div
            onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
            onDragLeave={() => setDragging(false)}
            onDrop={onDrop}
            className={cx(
              'panel rise relative flex min-h-[260px] flex-col items-center justify-center overflow-hidden p-6 text-center transition',
              dragging ? 'border-flame-500/70 shadow-glow' : 'hover:border-white/15',
            )}
            data-testid="dropzone"
          >
            <div className="pointer-events-none absolute inset-0 opacity-60 [background:radial-gradient(420px_220px_at_50%_0%,rgba(255,122,26,.14),transparent_70%)]" />
            {job.kind === 'running' ? (
              <ProgressCard job={job} onCancel={() => abort.current?.abort()} />
            ) : (
              <>
                <div className="relative mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border border-white/10 bg-ink-800">
                  <FileUp className="text-flame-400" size={26} />
                </div>
                <div className="relative font-display text-lg font-semibold">Drop a .replay file here</div>
                <div className="relative mt-1 text-sm text-ink-300">or browse your computer. Also opens <span className="font-mono">.dropreplay</span> files. Up to {MAX_CLIENT_MB} MB.</div>
                <button className="btn btn-primary relative mt-5" onClick={() => input.current?.click()} data-testid="browse">
                  Browse files
                </button>
                <input
                  ref={input}
                  type="file"
                  accept=".replay,.dropreplay"
                  hidden
                  data-testid="file-input"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void start(f);
                    e.target.value = '';
                  }}
                />
                <div className="relative mt-4 text-[11px] text-ink-400">
                  Find replays in <span className="font-mono">%LOCALAPPDATA%\FortniteGame\Saved\Demos</span>
                </div>
              </>
            )}
            {job.kind === 'error' && <ErrorCard job={job} onRetry={() => void start(job.file)} onDismiss={() => setJob({ kind: 'idle' })} />}
          </div>
        </section>

        {/* stat cards */}
        <section className="mt-10 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatCard icon={<Film size={16} />} label="Replays in library" value={String(library.length)} hint="stored in this browser" />
          <StatCard icon={<Clock size={16} />} label="Total match time" value={formatClock(totals.time)} hint="across your library" />
          <StatCard icon={<Users size={16} />} label="Players tracked" value={String(totals.players)} hint="with real position data" />
          <StatCard icon={<Swords size={16} />} label="Eliminations" value={String(totals.elims)} hint="events or derived deaths" />
        </section>

        {/* library */}
        <section className="mt-10">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-display text-xl font-semibold">Replay library</h2>
            {library.length > 0 && (
              <button className="btn-icon w-auto gap-1.5 px-2 text-xs" onClick={() => void clearLibrary().then(refresh)}>
                <Trash2 size={14} /> Clear all
              </button>
            )}
          </div>
          {library.length === 0 ? (
            <div className="panel flex flex-col items-center gap-2 p-10 text-center text-sm text-ink-300">
              <Box size={22} className="text-ink-400" />
              Nothing here yet. Upload a replay or open Demo Mode. Parsed replays are kept in this browser only.
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {library.map((e, i) => (
                <ReplayCard key={e.id} e={e} latest={i === 0} onOpen={() => void open(e.id)} onExport={() => void exportEntry(e.id)} onDelete={() => void deleteFromLibrary(e.id).then(refresh)} />
              ))}
            </div>
          )}
          {latest && <div className="mt-2 text-xs text-ink-400">Latest: {formatDate(latest.savedAt)}</div>}
        </section>

        {/* honesty */}
        <section className="panel mt-10 grid gap-6 p-6 md:grid-cols-2">
          <div>
            <div className="eyebrow mb-2">Extracted from the replay</div>
            <ul className="space-y-1.5 text-sm text-ink-200">
              {['Player positions and facing over time', 'Pawn state: skydiving, parachute, knocked, crouched, vehicle', 'Teams, kills and placements (when recorded)', 'Eliminations and knockdowns (client-side recordings)', 'Storm circles and shrink timing'].map((t) => (
                <li key={t} className="flex gap-2"><span className="mt-1.5 h-1.5 w-1.5 flex-none rounded-full bg-emerald-400" />{t}</li>
              ))}
            </ul>
          </div>
          <div>
            <div className="eyebrow mb-2">Not available (and never faked)</div>
            <ul className="space-y-1.5 text-sm text-ink-300">
              {['Per-player damage (only the recording player\u2019s own totals)', 'Killer identity for server-side recordings', 'The real Fortnite map and buildings (you can add your own assets)', 'Players that were never replicated to the recording client'].map((t) => (
                <li key={t} className="flex gap-2"><span className="mt-1.5 h-1.5 w-1.5 flex-none rounded-full bg-ink-500" />{t}</li>
              ))}
            </ul>
          </div>
        </section>
      </div>
    </div>
  );
}

function ProgressCard({ job, onCancel }: { job: Extract<Job, { kind: 'running' }>; onCancel: () => void }) {
  const { status, file } = job;
  const idx = STAGES.findIndex((s) => s.id === status.stage);
  return (
    <div className="relative w-full max-w-sm text-left" data-testid="progress">
      <div className="mb-1 flex items-center gap-2">
        <Loader2 size={16} className="animate-spin text-flame-400" />
        <div className="truncate font-medium" title={file.name}>{file.name}</div>
      </div>
      <div className="mb-3 text-xs text-ink-400">{formatBytes(file.size)}</div>
      <div className="relative h-2 overflow-hidden rounded-full bg-ink-700">
        <div className="h-full rounded-full bg-gradient-to-r from-flame-500 to-volt-500 transition-[width] duration-300" style={{ width: `${Math.max(3, status.progress * 100)}%` }} />
        <div className="shimmer absolute inset-0" />
      </div>
      <div className="mt-2 flex items-center justify-between text-xs">
        <span className="text-ink-200" data-testid="progress-message">{status.message}</span>
        <span className="font-mono text-ink-400">{Math.round(status.progress * 100)}%</span>
      </div>
      <ol className="mt-4 flex gap-1.5">
        {STAGES.map((s, i) => (
          <li key={s.id} className={cx('flex-1 rounded-md border px-2 py-1 text-center text-[11px]', i < idx ? 'border-emerald-500/30 text-emerald-300' : i === idx ? 'border-flame-500/50 bg-flame-500/10 text-flame-300' : 'border-white/10 text-ink-400')}>
            {s.label}
          </li>
        ))}
      </ol>
      <button className="btn mt-4 w-full" onClick={onCancel}><X size={14} /> Cancel</button>
    </div>
  );
}

function ErrorCard({ job, onRetry, onDismiss }: { job: Extract<Job, { kind: 'error' }>; onRetry: () => void; onDismiss: () => void }) {
  return (
    <div className="absolute inset-0 z-10 flex items-center justify-center bg-ink-950/90 p-6 backdrop-blur-sm" role="alert" data-testid="error-card">
      <div className="max-w-sm text-left">
        <div className="mb-2 flex items-center gap-2 font-display text-lg font-semibold text-flame-300"><AlertTriangle size={18} /> Couldn&apos;t open this replay</div>
        <div className="mb-1 truncate text-xs text-ink-400">{job.file.name}</div>
        <p className="text-sm text-ink-200" data-testid="error-message">{job.message}</p>
        <div className="mt-1 font-mono text-[10px] text-ink-500">{job.code}</div>
        <div className="mt-4 flex gap-2">
          {job.code === 'NO_SERVER' && <button className="btn btn-primary" onClick={() => { onDismiss(); useServer.getState().setSettingsOpen(true); }} data-testid="connect-server">Connect a server</button>}
          {!['BAD_TYPE', 'FILE_TOO_LARGE', 'NOT_A_REPLAY', 'NO_SERVER', 'BAD_BUNDLE'].includes(job.code) && <button className="btn btn-primary" onClick={onRetry}>Try again</button>}
          <button className="btn" onClick={onDismiss}>Dismiss</button>
        </div>
      </div>
    </div>
  );
}

function StatCard({ icon, label, value, hint }: { icon: React.ReactNode; label: string; value: string; hint: string }) {
  return (
    <div className="panel rise p-4">
      <div className="flex items-center gap-2 text-ink-300">{icon}<span className="eyebrow">{label}</span></div>
      <div className="mt-2 font-display text-3xl font-bold tracking-tight">{value}</div>
      <div className="mt-0.5 text-xs text-ink-400">{hint}</div>
    </div>
  );
}

function ReplayCard({ e, latest, onOpen, onExport, onDelete }: { e: LibraryEntry; latest: boolean; onOpen: () => void; onExport: () => void; onDelete: () => void }) {
  return (
    <div className="panel rise group flex flex-col p-4 transition hover:border-white/15" data-testid="replay-card">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="truncate font-medium" title={e.fileName}>{e.fileName}</div>
          <div className="mt-0.5 text-xs text-ink-400">{formatDate(e.savedAt)} · {formatBytes(e.fileSizeBytes)}</div>
        </div>
        {latest && <span className="chip chip-warn flex-none">latest</span>}
      </div>
      <div className="mt-3 grid grid-cols-3 gap-2 text-center">
        <Mini label="Duration" value={formatClock(e.durationSec)} />
        <Mini label="Players" value={`${e.tracked}/${e.playerCount}`} />
        <Mini label="Build" value={e.build ?? '—'} />
      </div>
      <div className="mt-3 flex gap-2">
        <button className="btn btn-primary flex-1" onClick={onOpen}><Play size={14} /> Open in 3D</button>
        <button className="btn-icon" onClick={onExport} aria-label={`Export ${e.fileName} as a .dropreplay file`} title="Export as .dropreplay (open it anywhere, no server needed)"><Download size={15} /></button>
        <button className="btn-icon" onClick={onDelete} aria-label={`Delete ${e.fileName}`}><Trash2 size={15} /></button>
      </div>
    </div>
  );
}

const Mini = ({ label, value }: { label: string; value: string }) => (
  <div className="rounded-lg border border-white/[0.06] bg-ink-850 px-2 py-1.5">
    <div className="font-mono text-sm text-ink-100">{value}</div>
    <div className="text-[10px] uppercase tracking-wider text-ink-400">{label}</div>
  </div>
);

