import { Skull, Swords, Wind, Zap } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { ReplayEvent, ReplayEventType } from '@shared/types';
import { EVENT_COLOR, EVENT_LABEL } from '../core/events';
import { teamColor } from '../core/palette';
import { cx, formatClock } from '../lib/format';
import { usePlaybackTime } from '../state/engine';
import { useApp } from '../state/store';
import { jumpToEvent } from './actions';

const ICON: Record<ReplayEventType, typeof Swords> = { elimination: Swords, knockdown: Zap, death: Skull, storm: Wind };

export function eventText(e: ReplayEvent): string {
  switch (e.type) {
    case 'elimination': return e.actorLabel ? `${e.actorLabel} eliminated ${e.targetLabel ?? 'a player'}` : `${e.targetLabel ?? 'A player'} was eliminated`;
    case 'knockdown': return e.actorLabel ? `${e.actorLabel} knocked ${e.targetLabel ?? 'a player'}` : `${e.targetLabel ?? 'A player'} was knocked`;
    case 'death': return `${e.targetLabel ?? 'A player'} died`;
    case 'storm': return e.detail ?? 'Storm shrinks';
  }
}

export function EventPanel() {
  const replay = useApp((s) => s.replay)!;
  const t = usePlaybackTime(4);
  const [on, setOn] = useState<Record<ReplayEventType, boolean>>({ elimination: true, knockdown: true, death: true, storm: true });
  const [picked, setPicked] = useState<number | null>(null);
  const { events, capabilities } = replay.data;

  const counts = useMemo(() => {
    const c: Record<ReplayEventType, number> = { elimination: 0, knockdown: 0, death: 0, storm: 0 };
    for (const e of events) c[e.type]++;
    return c;
  }, [events]);
  const shown = useMemo(() => events.filter((e) => on[e.type]), [events, on]);
  const currentId = useMemo(() => { let id = -1; for (const e of shown) if (e.t <= t) id = e.id; return id; }, [shown, t]);
  const detail = picked !== null ? events[picked] : null;
  const players = replay.data.players;

  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="event-panel">
      <div className="flex flex-wrap gap-1.5 border-b border-white/[0.07] p-3">
        {(Object.keys(counts) as ReplayEventType[]).map((k) => (
          <button key={k} disabled={counts[k] === 0} onClick={() => setOn({ ...on, [k]: !on[k] })} className={cx('chip transition disabled:opacity-30', on[k] && counts[k] > 0 && '!border-white/25 !bg-white/10 !text-white')}>
            <span className="h-2 w-2 rounded-full" style={{ background: EVENT_COLOR[k] }} />{EVENT_LABEL[k]} <span className="font-mono text-ink-400">{counts[k]}</span>
          </button>
        ))}
      </div>
      {!capabilities.eliminations && !capabilities.knockdowns && (
        <div className="m-3 rounded-lg border border-flame-500/30 bg-flame-500/10 p-3 text-xs text-flame-200" data-testid="no-elims-note">
          This recording has no elimination records.{capabilities.derivedDeaths ? ' The deaths below are derived from player state; the replay does not say who caused them.' : ''}
        </div>
      )}
      <div className="min-h-0 flex-1 space-y-0.5 overflow-y-auto p-2">
        {shown.map((e) => {
          const Icon = ICON[e.type];
          const tp = e.targetId !== null ? players[e.targetId] : null;
          return (
            <button key={e.id} onClick={() => { setPicked(e.id); jumpToEvent(e); }} className={cx('flex w-full items-start gap-2 rounded-lg border px-2 py-1.5 text-left transition', e.id === picked ? 'border-flame-500/50 bg-flame-500/10' : 'border-transparent hover:bg-white/[0.04]', e.id === currentId && 'bg-white/[0.04]')} data-testid="event-row">
              <span className="mt-0.5 flex h-5 w-5 flex-none items-center justify-center rounded-md" style={{ background: `${EVENT_COLOR[e.type]}22`, color: EVENT_COLOR[e.type] }}><Icon size={12} /></span>
              <div className="min-w-0 flex-1">
                <div className="truncate text-[13px]">
                  {tp && <span className="mr-1 inline-block h-1.5 w-1.5 rounded-full align-middle" style={{ background: teamColor(tp.team, tp.id, tp.isBot).css }} />}
                  {eventText(e)}
                </div>
                <div className="text-[11px] text-ink-400">{e.weapon ?? EVENT_LABEL[e.type]}{e.source === 'pawn-state' ? ' · derived' : ''}</div>
              </div>
              <span className="flex-none font-mono text-[11px] text-ink-300">{formatClock(e.t)}</span>
            </button>
          );
        })}
        {shown.length === 0 && <div className="p-6 text-center text-sm text-ink-400">No events to show.</div>}
      </div>
      {detail && (
        <div className="space-y-1 border-t border-white/[0.07] bg-ink-850/70 p-3 text-xs" data-testid="event-detail">
          <div className="font-display text-sm font-semibold">{EVENT_LABEL[detail.type]} · {formatClock(detail.t)}</div>
          <div className="text-ink-200">{eventText(detail)}</div>
          {detail.weapon && <div className="text-ink-400">Weapon: <span className="text-ink-200">{detail.weapon}</span></div>}
          <div className="text-ink-400">
            Location: {detail.position ? <span className="font-mono text-ink-200">{Math.round(detail.position.x / 100)}, {Math.round(detail.position.y / 100)} m ({detail.positionSource === 'victim-track' ? 'victim\u2019s last tracked position' : 'storm centre'})</span> : <span className="text-ink-300">unknown (not recorded)</span>}
          </div>
          <div className="text-ink-400">Source: <span className="text-ink-200">{detail.source === 'event-chunk' ? 'replay event record' : detail.source === 'pawn-state' ? 'derived from pawn state' : detail.source === 'safezone' ? 'storm data' : 'synthetic demo'}</span></div>
          {detail.detail && <div className="text-ink-400">{detail.detail}</div>}
        </div>
      )}
    </div>
  );
}
