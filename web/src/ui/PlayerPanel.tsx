import { Eye, EyeOff, Search, Swords, Trophy } from 'lucide-react';
import { memo, useMemo, useState } from 'react';
import type { PlayerInfo } from '@shared/types';
import { teamColor } from '../core/palette';
import { playerStatus, STATUS_LABEL, type PlayerStatus } from '../core/status';
import { cx, formatClock } from '../lib/format';
import { usePlaybackTime } from '../state/engine';
import { useApp } from '../state/store';
import { selectAndFocus } from './actions';

const STATUS_CLASS: Record<PlayerStatus, string> = {
  alive: 'text-emerald-300',
  knocked: 'text-amber-300',
  skydiving: 'text-sky-300',
  gliding: 'text-cyan-300',
  eliminated: 'text-red-400',
  untracked: 'text-ink-400',
  nodata: 'text-ink-500',
};

type Sort = 'placement' | 'kills' | 'name' | 'team';

const Row = memo(function Row({ p, status, selected, hidden }: { p: PlayerInfo; status: PlayerStatus; selected: boolean; hidden: boolean }) {
  const toggleHidden = useApp((s) => s.toggleHidden);
  const c = teamColor(p.team, p.id, p.isBot);
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => selectAndFocus(p.id)}
      onKeyDown={(e) => (e.key === 'Enter' ? selectAndFocus(p.id) : undefined)}
      className={cx('group flex cursor-pointer items-center gap-2 rounded-lg border px-2 py-1.5 text-left transition', selected ? 'border-flame-500/50 bg-flame-500/10' : 'border-transparent hover:bg-white/[0.04]', hidden && 'opacity-45')}
      data-testid="player-row"
    >
      <span className="h-2.5 w-2.5 flex-none rounded-full" style={{ background: c.css, boxShadow: `0 0 8px ${c.css}66` }} />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <span className="truncate text-[13px] font-medium">{p.name}</span>
          {p.isBot && <span className="rounded bg-white/10 px-1 text-[9px] font-semibold uppercase tracking-wide text-ink-300">bot</span>}
        </div>
        <div className="flex items-center gap-2 text-[11px] text-ink-400">
          <span className={STATUS_CLASS[status]}>{STATUS_LABEL[status]}</span>
          {p.team !== null && <span>Team {p.team}</span>}
        </div>
      </div>
      <div className="flex flex-none items-center gap-2 font-mono text-[11px] text-ink-300">
        {p.kills !== null && <span className="flex items-center gap-0.5" title="Eliminations"><Swords size={11} />{p.kills}</span>}
        {p.placement !== null && <span className="flex items-center gap-0.5 text-flame-300" title="Placement"><Trophy size={11} />#{p.placement}</span>}
      </div>
      <button className="btn-icon h-6 w-6 flex-none" aria-label={hidden ? `Show ${p.name}` : `Hide ${p.name}`} onClick={(e) => { e.stopPropagation(); toggleHidden(p.id); }}>
        {hidden ? <EyeOff size={13} /> : <Eye size={13} />}
      </button>
    </div>
  );
});

export function PlayerPanel() {
  const replay = useApp((s) => s.replay)!;
  const selectedId = useApp((s) => s.selectedId);
  const hidden = useApp((s) => s.hidden);
  const setHiddenMany = useApp((s) => s.setHiddenMany);
  const t = usePlaybackTime(4);
  const [q, setQ] = useState('');
  const [team, setTeam] = useState<number | 'all'>('all');
  const [trackedOnly, setTrackedOnly] = useState(false);
  const [hideBots, setHideBots] = useState(false);
  const [sort, setSort] = useState<Sort>('placement');

  const { players } = replay.data;
  const teams = useMemo(() => [...new Set(players.map((p) => p.team).filter((x): x is number => x !== null))].sort((a, b) => a - b), [players]);

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const list = players.filter((p) => (!needle || p.name.toLowerCase().includes(needle)) && (team === 'all' || p.team === team) && (!trackedOnly || p.segments.length > 0) && (!hideBots || !p.isBot));
    const num = (v: number | null, d: number) => (v === null ? d : v);
    list.sort((a, b) => {
      switch (sort) {
        case 'kills': return num(b.kills, -1) - num(a.kills, -1) || a.name.localeCompare(b.name);
        case 'name': return a.name.localeCompare(b.name);
        case 'team': return num(a.team, 9999) - num(b.team, 9999) || a.name.localeCompare(b.name);
        default: return num(a.placement, 9999) - num(b.placement, 9999) || num(b.kills, -1) - num(a.kills, -1);
      }
    });
    return list;
  }, [players, q, team, trackedOnly, hideBots, sort]);

  const statuses = useMemo(() => rows.map((p) => playerStatus(p, replay.tracks, t)), [rows, replay, t]);

  return (
    <aside className="flex w-72 flex-none flex-col border-r border-white/[0.07] bg-ink-900/90" data-testid="player-panel">
      <div className="space-y-2 border-b border-white/[0.07] p-3">
        <div className="flex items-center justify-between">
          <div className="font-display text-sm font-semibold">Players <span className="font-mono text-xs text-ink-400">{rows.length}/{players.length}</span></div>
          <div className="flex gap-1 text-[11px]">
            <button className="btn-icon w-auto px-1.5 text-[11px]" onClick={() => setHiddenMany(players.map((p) => p.id), false)}>Show all</button>
            <button className="btn-icon w-auto px-1.5 text-[11px]" onClick={() => setHiddenMany(rows.map((p) => p.id), true)}>Hide listed</button>
          </div>
        </div>
        <div className="relative">
          <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-400" />
          <input className="field !pl-8" placeholder="Search players" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search players" data-testid="player-search" />
        </div>
        <div className="flex gap-2">
          <select className="field !py-1 text-xs" value={team} onChange={(e) => setTeam(e.target.value === 'all' ? 'all' : Number(e.target.value))} aria-label="Filter by team" disabled={teams.length === 0}>
            <option value="all">All teams</option>
            {teams.map((tm) => <option key={tm} value={tm}>Team {tm}</option>)}
          </select>
          <select className="field !py-1 text-xs" value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Sort players">
            <option value="placement">Sort: placement</option>
            <option value="kills">Sort: kills</option>
            <option value="team">Sort: team</option>
            <option value="name">Sort: name</option>
          </select>
        </div>
        <div className="flex gap-3 text-xs text-ink-300">
          <label className="flex items-center gap-1.5"><input type="checkbox" checked={trackedOnly} onChange={(e) => setTrackedOnly(e.target.checked)} className="accent-orange-500" />Tracked only</label>
          <label className="flex items-center gap-1.5"><input type="checkbox" checked={hideBots} onChange={(e) => setHideBots(e.target.checked)} className="accent-orange-500" />Hide bots</label>
        </div>
      </div>
      <div className="min-h-0 flex-1 space-y-0.5 overflow-y-auto p-2">
        {rows.map((p, i) => <Row key={p.id} p={p} status={statuses[i]!} selected={p.id === selectedId} hidden={hidden.has(p.id)} />)}
        {rows.length === 0 && <div className="p-6 text-center text-sm text-ink-400">No players match.</div>}
      </div>
      <SelectedStats />
    </aside>
  );
}

function SelectedStats() {
  const replay = useApp((s) => s.replay)!;
  const id = useApp((s) => s.selectedId);
  if (id === null) return <div className="border-t border-white/[0.07] p-3 text-xs text-ink-400">Select a player to see their statistics.</div>;
  const p = replay.data.players[id]!;
  const credited = replay.data.events.filter((e) => e.actorId === id);
  const elims = credited.filter((e) => e.type === 'elimination').length;
  const downs = credited.filter((e) => e.type === 'knockdown').length;
  const c = teamColor(p.team, p.id, p.isBot);
  const kv = (k: string, v: string | number | null) => (
    <div className="flex justify-between gap-3 text-xs"><span className="text-ink-400">{k}</span><span className="font-mono text-ink-100">{v ?? '—'}</span></div>
  );
  return (
    <div className="space-y-1 border-t border-white/[0.07] bg-ink-850/70 p-3" data-testid="selected-stats">
      <div className="mb-1 flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full" style={{ background: c.css }} /><span className="truncate font-display text-sm font-semibold">{p.name}</span></div>
      {kv('Team', p.team)}
      {kv('Placement', p.placement !== null ? `#${p.placement}` : null)}
      {kv('Kills (player state)', p.kills)}
      {kv('Eliminations in events', replay.data.capabilities.eliminations || replay.data.meta.source === 'demo' ? elims : null)}
      {kv('Knockdowns in events', replay.data.capabilities.knockdowns || replay.data.meta.source === 'demo' ? downs : null)}
      {kv('Eliminated at', p.eliminatedAt !== null ? `${formatClock(p.eliminatedAt)}${p.eliminatedAtSource === 'pawn-state' ? ' (derived)' : ''}` : null)}
      {kv('Death cause', p.deathCause)}
      {kv('Tracked', p.segments.length ? `${Math.round(p.trackedSeconds)} s` : 'no position data')}
    </div>
  );
}
