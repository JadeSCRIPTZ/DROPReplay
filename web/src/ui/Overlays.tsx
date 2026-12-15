import { Clapperboard, ChevronLeft, ChevronRight, Crosshair, Eye, Home, LocateFixed, Map as MapIcon, Orbit, User } from 'lucide-react';
import { useMemo } from 'react';
import { EVENT_COLOR } from '../core/events';
import { teamColor } from '../core/palette';
import { playerStatus, STATUS_LABEL } from '../core/status';
import { cx, formatClock } from '../lib/format';
import { usePlaybackTime } from '../state/engine';
import { CAMERA_MODES, useApp, type CameraMode } from '../state/store';
import { cyclePlayer, focusPlayer } from './actions';
import { eventText } from './EventPanel';

const MODE_ICON: Record<CameraMode, typeof Orbit> = { free: Orbit, follow: Crosshair, third: User, top: MapIcon, cinematic: Clapperboard, spectator: Eye };

export function CameraToolbar() {
  const mode = useApp((s) => s.cameraMode);
  const setMode = useApp((s) => s.setCameraMode);
  const resetCamera = useApp((s) => s.resetCamera);
  const selectedId = useApp((s) => s.selectedId);
  const needsPlayer = (m: CameraMode) => m === 'follow' || m === 'third';
  return (
    <div className="panel absolute left-3 top-3 z-10 flex items-center gap-0.5 p-1" role="toolbar" aria-label="Camera" data-testid="camera-toolbar">
      {CAMERA_MODES.map((m) => {
        const Icon = MODE_ICON[m.id];
        return (
          <button key={m.id} className={cx('btn-icon', mode === m.id && 'is-on')} onClick={() => setMode(m.id)} title={`${m.label} (${m.key}): ${m.hint}${needsPlayer(m.id) && selectedId === null ? ' — select a player first for best results' : ''}`} aria-label={m.label} aria-pressed={mode === m.id} data-testid={`cam-${m.id}`}>
            <Icon size={16} />
          </button>
        );
      })}
      <span className="mx-1 h-5 w-px bg-white/10" />
      <button className="btn-icon" onClick={() => selectedId !== null && focusPlayer(selectedId)} disabled={selectedId === null} title="Focus selected player (F)" aria-label="Focus selected player"><LocateFixed size={16} /></button>
      <button className="btn-icon" onClick={() => cyclePlayer(-1)} title="Previous player ([)" aria-label="Previous player"><ChevronLeft size={16} /></button>
      <button className="btn-icon" onClick={() => cyclePlayer(1)} title="Next player (])" aria-label="Next player"><ChevronRight size={16} /></button>
      <button className="btn-icon" onClick={resetCamera} title="Reset camera (R)" aria-label="Reset camera" data-testid="cam-reset"><Home size={16} /></button>
    </div>
  );
}

export function KillFeed() {
  const replay = useApp((s) => s.replay)!;
  const t = usePlaybackTime(5);
  const rows = useMemo(() => replay.data.events.filter((e) => e.type !== 'storm' && e.t <= t && t - e.t < 9).slice(-5), [replay, t]);
  if (rows.length === 0) return null;
  return (
    <div className="pointer-events-none absolute right-3 top-3 z-10 flex w-72 flex-col items-end gap-1" data-testid="kill-feed">
      {rows.map((e) => {
        const a = e.actorId !== null ? replay.data.players[e.actorId] : null;
        const v = e.targetId !== null ? replay.data.players[e.targetId] : null;
        const col = (p: typeof a, fallback: string) => (p ? teamColor(p.team, p.id, p.isBot).css : fallback);
        return (
          <div key={e.id} className="rise flex max-w-full items-center gap-1.5 rounded-md border border-white/10 bg-ink-950/80 px-2 py-1 text-xs backdrop-blur-sm" style={{ opacity: Math.max(0.35, 1 - (t - e.t) / 10) }}>
            <span className="h-3 w-0.5 rounded" style={{ background: EVENT_COLOR[e.type] }} />
            {e.actorLabel && <span className="truncate font-medium" style={{ color: col(a, '#e6e9ef') }}>{e.actorLabel}</span>}
            <span className="flex-none text-ink-400">{e.type === 'knockdown' ? 'knocked' : e.actorLabel ? '›' : ''}</span>
            <span className="truncate font-medium" style={{ color: col(v, '#e6e9ef') }}>{e.targetLabel ?? eventText(e)}</span>
            {!e.actorLabel && <span className="flex-none text-ink-400">{e.type === 'death' ? 'died' : 'eliminated'}</span>}
          </div>
        );
      })}
    </div>
  );
}

export function SelectionCard() {
  const replay = useApp((s) => s.replay)!;
  const id = useApp((s) => s.selectedId);
  const select = useApp((s) => s.select);
  const setMode = useApp((s) => s.setCameraMode);
  const mode = useApp((s) => s.cameraMode);
  const t = usePlaybackTime(5);
  if (id === null) return null;
  const p = replay.data.players[id]!;
  const status = playerStatus(p, replay.tracks, t);
  const c = teamColor(p.team, p.id, p.isBot);
  return (
    <div className="panel absolute bottom-3 left-3 z-10 w-64 p-3" data-testid="selection-card">
      <div className="flex items-center gap-2">
        <span className="h-3 w-3 rounded-full" style={{ background: c.css, boxShadow: `0 0 10px ${c.css}` }} />
        <div className="min-w-0 flex-1 truncate font-display text-sm font-semibold">{p.name}</div>
        <button className="btn-icon h-6 w-6" onClick={() => select(null)} aria-label="Deselect">×</button>
      </div>
      <div className="mt-1 flex flex-wrap gap-x-3 text-[11px] text-ink-300">
        <span>{STATUS_LABEL[status]}</span>{p.team !== null && <span>Team {p.team}</span>}{p.kills !== null && <span>{p.kills} kills</span>}{p.placement !== null && <span className="text-flame-300">#{p.placement}</span>}
        {p.eliminatedAt !== null && <span className="text-red-300">out {formatClock(p.eliminatedAt)}</span>}
      </div>
      <div className="mt-2 flex gap-1.5">
        <button className={cx('btn flex-1 !py-1 text-xs', mode === 'follow' && '!border-flame-500/50 !bg-flame-500/15')} onClick={() => setMode('follow')}>Follow</button>
        <button className={cx('btn flex-1 !py-1 text-xs', mode === 'third' && '!border-flame-500/50 !bg-flame-500/15')} onClick={() => setMode('third')}>Third person</button>
      </div>
    </div>
  );
}
