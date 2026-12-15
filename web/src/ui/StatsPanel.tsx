import { Check, X } from 'lucide-react';
import { useMemo } from 'react';
import type { Capabilities, OwnerMatchStats } from '@shared/types';
import { teamColor } from '../core/palette';
import { cx, formatBytes, formatClock } from '../lib/format';
import { useApp } from '../state/store';

const CAP_LABEL: Record<keyof Capabilities, string> = {
  positions: 'Player positions', rotations: 'Facing direction', eliminations: 'Eliminations', knockdowns: 'Knockdowns', derivedDeaths: 'Derived deaths (pawn state)',
  storm: 'Storm circles', teams: 'Teams', placements: 'Placements', kills: 'Kill counts', ownerStats: 'Recording player stats', damage: 'Per-player damage', groundHeightmap: 'Ground heightmap',
};

const OWNER_LABEL: Record<keyof OwnerMatchStats, string> = {
  eliminations: 'Eliminations', assists: 'Assists', accuracy: 'Accuracy', damageToPlayers: 'Damage to players', weaponDamage: 'Weapon damage', otherDamage: 'Other damage', damageTaken: 'Damage taken',
  damageToStructures: 'Structure damage', revives: 'Revives', materialsGathered: 'Materials gathered', materialsUsed: 'Materials used', totalTraveled: 'Distance travelled',
};

export function StatsPanel() {
  const { data } = useApp((s) => s.replay)!;
  const { meta, players, events, storm, capabilities, ownerStats, teamResult, warnings } = data;

  const teams = useMemo(() => {
    const m = new Map<number, { team: number; members: number; kills: number; best: number | null }>();
    for (const p of players) {
      if (p.team === null) continue;
      const t = m.get(p.team) ?? { team: p.team, members: 0, kills: 0, best: null };
      t.members++;
      t.kills += p.kills ?? 0;
      if (p.placement !== null) t.best = t.best === null ? p.placement : Math.min(t.best, p.placement);
      m.set(p.team, t);
    }
    return [...m.values()].sort((a, b) => (a.best ?? 9999) - (b.best ?? 9999) || b.kills - a.kills);
  }, [players]);

  const tracked = players.filter((p) => p.segments.length > 0).length;
  const elim = events.filter((e) => e.type === 'elimination').length;
  const down = events.filter((e) => e.type === 'knockdown').length;
  const dead = events.filter((e) => e.type === 'death').length;
  const card = (label: string, value: string | number, hint?: string) => (
    <div className="rounded-lg border border-white/[0.07] bg-ink-850 p-2.5">
      <div className="font-display text-xl font-bold tracking-tight">{value}</div>
      <div className="text-[10px] uppercase tracking-wider text-ink-400">{label}</div>
      {hint && <div className="text-[10px] text-ink-500">{hint}</div>}
    </div>
  );

  return (
    <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-3" data-testid="stats-panel">
      <div className="grid grid-cols-2 gap-2">
        {card('Players', players.length, `${meta.humanCount} human · ${meta.botCount} bot`)}
        {card('Duration', formatClock(meta.durationSec))}
        {card('Eliminations', capabilities.eliminations ? elim : dead || '—', capabilities.eliminations ? 'from event records' : dead ? 'derived deaths' : 'not recorded')}
        {card('Knockdowns', capabilities.knockdowns ? down : '—', capabilities.knockdowns ? undefined : 'not recorded')}
        {card('Tracked players', `${tracked}/${players.length}`, 'with position data')}
        {card('Teams', meta.teamCount ?? '—')}
        {card('Storm phases', storm.length || '—')}
        {card('Samples', data.sampleCount.toLocaleString(), `${Math.round(1 / meta.sampleIntervalSec)} Hz max`)}
      </div>

      <section>
        <h3 className="eyebrow mb-2">Replay</h3>
        <dl className="space-y-1 text-xs">
          {[['File', meta.fileName], ['Size', formatBytes(meta.fileSizeBytes)], ['Parser', `${meta.parser.name} ${meta.parser.version}`], ['Build', meta.build?.branch ?? (meta.source === 'demo' ? 'n/a (synthetic)' : 'unknown')], ['Playlist', meta.playlist ?? 'unknown'], ['Recorded', meta.recordedAt ? new Date(meta.recordedAt).toLocaleString() : 'unknown']].map(([k, v]) => (
            <div key={k} className="flex justify-between gap-3"><dt className="text-ink-400">{k}</dt><dd className="truncate text-right font-mono text-ink-200" title={v}>{v}</dd></div>
          ))}
        </dl>
      </section>

      {(ownerStats || teamResult) && (
        <section>
          <h3 className="eyebrow mb-1">Recording player</h3>
          <p className="mb-2 text-[11px] text-ink-400">Totals for the player who recorded this replay. Other players&apos; damage is not stored in replays.</p>
          {teamResult?.placement != null && <div className="mb-2 text-xs text-ink-200">Team placement <span className="font-mono text-flame-300">#{teamResult.placement}</span>{teamResult.totalPlayers != null && <> of {teamResult.totalPlayers}</>}</div>}
          {ownerStats && (
            <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs">
              {(Object.keys(OWNER_LABEL) as (keyof OwnerMatchStats)[]).map((k) => ownerStats[k] !== null && (
                <div key={k} className="flex justify-between gap-2"><dt className="text-ink-400">{OWNER_LABEL[k]}</dt><dd className="font-mono text-ink-100">{k === 'accuracy' ? `${Math.round(ownerStats[k]! * 100) / 100}` : Math.round(ownerStats[k]! * 10) / 10}</dd></div>
              ))}
            </dl>
          )}
        </section>
      )}

      {teams.length > 0 && (
        <section>
          <h3 className="eyebrow mb-1">Teams</h3>
          <p className="mb-2 text-[11px] text-ink-400">Placement shown is the best recorded among members.</p>
          <table className="w-full text-xs">
            <thead><tr className="text-left text-[10px] uppercase tracking-wider text-ink-400"><th className="pb-1 font-medium">Team</th><th className="pb-1 text-right font-medium">Size</th><th className="pb-1 text-right font-medium">Kills</th><th className="pb-1 text-right font-medium">Place</th></tr></thead>
            <tbody>
              {teams.slice(0, 15).map((t) => (
                <tr key={t.team} className="border-t border-white/[0.05]">
                  <td className="py-1"><span className="mr-1.5 inline-block h-2 w-2 rounded-full align-middle" style={{ background: teamColor(t.team, 0, false).css }} />Team {t.team}</td>
                  <td className="py-1 text-right font-mono">{t.members}</td><td className="py-1 text-right font-mono">{t.kills}</td>
                  <td className="py-1 text-right font-mono text-flame-300">{t.best !== null ? `#${t.best}` : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {teams.length > 15 && <div className="mt-1 text-[11px] text-ink-400">+ {teams.length - 15} more teams</div>}
        </section>
      )}

      <section>
        <h3 className="eyebrow mb-2">Data availability</h3>
        <ul className="grid grid-cols-1 gap-1 text-xs">
          {(Object.keys(CAP_LABEL) as (keyof Capabilities)[]).map((k) => (
            <li key={k} className={cx('flex items-center gap-2', capabilities[k] ? 'text-ink-100' : 'text-ink-500')}>
              {capabilities[k] ? <Check size={13} className="text-emerald-400" /> : <X size={13} />}{CAP_LABEL[k]}
            </li>
          ))}
        </ul>
      </section>

      {warnings.length > 0 && (
        <section>
          <h3 className="eyebrow mb-2">Notes about this replay</h3>
          <ul className="space-y-1.5 text-xs text-ink-300">{warnings.map((w, i) => <li key={i} className="rounded-lg border border-white/[0.07] bg-ink-850 p-2">{w}</li>)}</ul>
        </section>
      )}
    </div>
  );
}
