import { AlertTriangle, ArrowLeft, Download, Keyboard, PanelLeft, PanelRight } from 'lucide-react';
import { useRef, useState } from 'react';
import { downloadBundle } from '../core/bundleFile';
import { cx, formatBytes, formatClock } from '../lib/format';
import { useApp, type RightTab } from '../state/store';
import { ViewerScene } from '../viewer/Scene';
import { useHotkeys } from './actions';
import { EventPanel } from './EventPanel';
import { MapPanel } from './MapPanel';
import { CameraToolbar, KillFeed, SelectionCard } from './Overlays';
import { PlaybackBar } from './PlaybackBar';
import { PlayerPanel } from './PlayerPanel';
import { StatsPanel } from './StatsPanel';

const TABS: { id: RightTab; label: string }[] = [
  { id: 'events', label: 'Events' },
  { id: 'stats', label: 'Stats' },
  { id: 'map', label: 'Map' },
];

const KEYS: [string, string][] = [
  ['Space', 'Play / pause'], ['← →', 'Seek 5 s (Shift: 30 s)'], [', .', 'Step 0.1 s'], ['N / P', 'Next / previous elimination'], ['1 – 6', 'Camera modes'],
  ['F', 'Focus selected player'], ['[ ]', 'Previous / next player'], ['R', 'Reset camera'], ['G', 'Toggle grid'], ['T', 'Cycle trails'], ['− +', 'Playback speed'], ['Esc', 'Deselect'],
];

export function ViewerPage() {
  const replay = useApp((s) => s.replay)!;
  const leftOpen = useApp((s) => s.leftOpen);
  const rightOpen = useApp((s) => s.rightOpen);
  const rightTab = useApp((s) => s.rightTab);
  const set = useApp((s) => s.set);
  const closeReplay = useApp((s) => s.closeReplay);
  const root = useRef<HTMLDivElement>(null);
  const [notes, setNotes] = useState(false);
  const [keys, setKeys] = useState(false);
  useHotkeys();

  const { meta, warnings, ground } = replay.data;
  const demo = meta.source === 'demo';
  const build = meta.build?.major != null ? `${meta.build.major}.${meta.build.minor}` : null;

  return (
    <div ref={root} className="flex h-full flex-col bg-ink-950" data-testid="viewer">
      {/* header */}
      <div className="relative z-20 flex h-11 flex-none items-center gap-3 border-b border-white/[0.07] bg-ink-900/90 px-3">
        <button className="btn-icon" onClick={closeReplay} aria-label="Back to dashboard"><ArrowLeft size={16} /></button>
        <div className="min-w-0 truncate font-display text-sm font-semibold" title={meta.fileName}>{meta.fileName}</div>
        {demo ? <span className="chip chip-demo" data-testid="demo-badge">DEMO · synthetic data</span> : <span className="chip border-emerald-500/30 text-emerald-300">Real replay</span>}
        <div className="hidden items-center gap-1.5 md:flex">
          {build && <span className="chip">Build {build}</span>}
          <span className="chip">{meta.playerCount} players</span>
          <span className="chip">{formatClock(meta.durationSec)}</span>
          {!demo && <span className="chip">{formatBytes(meta.fileSizeBytes)}</span>}
        </div>
        <div className="ml-auto flex items-center gap-1">
          {warnings.length > 0 && (
            <div className="relative">
              <button className={cx('chip', !demo && 'chip-warn')} onClick={() => setNotes(!notes)} data-testid="notes-button"><AlertTriangle size={12} />{warnings.length} note{warnings.length === 1 ? '' : 's'}</button>
              {notes && (
                <div className="panel absolute right-0 top-9 z-30 w-96 max-w-[90vw] space-y-2 p-3 text-xs text-ink-200" data-testid="notes-popover">
                  <div className="eyebrow">About this replay</div>
                  {warnings.map((w, i) => <p key={i} className="rounded-lg bg-ink-850 p-2 leading-relaxed">{w}</p>)}
                </div>
              )}
            </div>
          )}
          <div className="relative">
            <button className="btn-icon" onClick={() => setKeys(!keys)} aria-label="Keyboard shortcuts"><Keyboard size={16} /></button>
            {keys && (
              <div className="panel absolute right-0 top-9 z-30 w-64 space-y-1.5 p-3 text-xs">
                <div className="eyebrow mb-1">Shortcuts</div>
                {KEYS.map(([k, d]) => <div key={k} className="flex items-center justify-between gap-3"><span className="text-ink-300">{d}</span><span className="kbd">{k}</span></div>)}
              </div>
            )}
          </div>
          <button className="btn-icon" onClick={() => downloadBundle(replay)} aria-label="Export as .dropreplay" title="Export this replay as a .dropreplay file (open it anywhere, no server needed)" data-testid="export"><Download size={16} /></button>
          <button className={cx('btn-icon', leftOpen && 'is-on')} onClick={() => set('leftOpen', !leftOpen)} aria-label="Toggle player panel"><PanelLeft size={16} /></button>
          <button className={cx('btn-icon', rightOpen && 'is-on')} onClick={() => set('rightOpen', !rightOpen)} aria-label="Toggle details panel"><PanelRight size={16} /></button>
        </div>
      </div>

      <div className="flex min-h-0 flex-1">
        {leftOpen && <PlayerPanel />}
        <div className="relative min-w-0 flex-1 overflow-hidden" data-testid="canvas-area">
          <ViewerScene />
          <CameraToolbar />
          <KillFeed />
          <SelectionCard />
          {demo && (
            <div className="pointer-events-none absolute left-1/2 top-3 z-10 -translate-x-1/2 rounded-full border border-volt-500/50 bg-volt-500/15 px-3 py-1 text-xs font-semibold tracking-wide text-volt-300 backdrop-blur-sm">
              DEMO MODE · all data below is synthetic, not a real match
            </div>
          )}
          <div className="pointer-events-none absolute bottom-3 right-3 z-10 max-w-xs rounded-md border border-white/10 bg-ink-950/75 px-2 py-1 text-[10px] leading-snug text-ink-300 backdrop-blur-sm">
            Terrain: {ground?.source === 'replay-footprints' ? 'inferred from player footprints' : ground?.source === 'procedural' ? 'procedural placeholder' : 'none (flat plane)'}. Not the real Fortnite map.
          </div>
        </div>
        {rightOpen && (
          <aside className="flex w-80 flex-none flex-col border-l border-white/[0.07] bg-ink-900/90" data-testid="right-panel">
            <div className="flex border-b border-white/[0.07]" role="tablist">
              {TABS.map((t) => (
                <button key={t.id} role="tab" aria-selected={rightTab === t.id} onClick={() => set('rightTab', t.id)} className={cx('flex-1 border-b-2 px-3 py-2.5 text-sm font-medium transition', rightTab === t.id ? 'border-flame-500 text-white' : 'border-transparent text-ink-400 hover:text-ink-100')} data-testid={`tab-${t.id}`}>{t.label}</button>
              ))}
            </div>
            {rightTab === 'events' && <EventPanel />}
            {rightTab === 'stats' && <StatsPanel />}
            {rightTab === 'map' && <MapPanel />}
          </aside>
        )}
      </div>
      <PlaybackBar fullscreenTarget={root} />
    </div>
  );
}
