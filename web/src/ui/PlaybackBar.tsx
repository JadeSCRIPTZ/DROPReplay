import { FastForward, Maximize2, Minimize2, Pause, Play, RotateCcw, Rewind, SkipBack, SkipForward } from 'lucide-react';
import { useEffect, useRef, useState, type PointerEvent as RPointerEvent, type RefObject } from 'react';
import { EVENT_COLOR, EVENT_LABEL } from '../core/events';
import { SPEEDS } from '../core/playback';
import { cx, formatClock } from '../lib/format';
import { engine, useEngineState } from '../state/engine';
import { useApp } from '../state/store';
import { jumpToEvent, stepEvent } from './actions';

export function PlaybackBar({ fullscreenTarget }: { fullscreenTarget: RefObject<HTMLElement | null> }) {
  const replay = useApp((s) => s.replay)!;
  const { playing, speed, duration } = useEngineState();
  const track = useRef<HTMLDivElement>(null);
  const fill = useRef<HTMLDivElement>(null);
  const handle = useRef<HTMLDivElement>(null);
  const clock = useRef<HTMLSpanElement>(null);
  const hover = useRef<HTMLDivElement>(null);
  const drag = useRef<{ resume: boolean } | null>(null);
  const [fs, setFs] = useState(false);

  // Progress is written straight to the DOM every frame: zero React renders during playback.
  useEffect(() => {
    let raf = 0;
    const loop = () => {
      raf = requestAnimationFrame(loop);
      const f = duration > 0 ? engine.time / duration : 0;
      if (fill.current) fill.current.style.width = `${f * 100}%`;
      if (handle.current) handle.current.style.left = `${f * 100}%`;
      if (clock.current) clock.current.textContent = formatClock(engine.time);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [duration]);

  useEffect(() => {
    const onFs = () => setFs(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  const timeAt = (clientX: number): number => {
    const r = track.current!.getBoundingClientRect();
    return Math.min(1, Math.max(0, (clientX - r.left) / r.width)) * duration;
  };
  const down = (e: RPointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { resume: engine.playing };
    engine.pause();
    engine.seek(timeAt(e.clientX));
  };
  const move = (e: RPointerEvent<HTMLDivElement>) => {
    if (drag.current) engine.seek(timeAt(e.clientX));
    if (hover.current && track.current) {
      const r = track.current.getBoundingClientRect();
      hover.current.style.left = `${e.clientX - r.left}px`;
      hover.current.textContent = formatClock(timeAt(e.clientX));
      hover.current.style.opacity = '1';
    }
  };
  const up = (e: RPointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;
    e.currentTarget.releasePointerCapture(e.pointerId);
    if (drag.current.resume) engine.play();
    drag.current = null;
  };

  const toggleFs = () => {
    const el = fullscreenTarget.current;
    if (!el) return;
    if (document.fullscreenElement) void document.exitFullscreen();
    else void el.requestFullscreen?.();
  };

  const marks = replay.data.events.filter((e) => e.type !== 'storm');
  return (
    <div className="flex flex-none flex-wrap items-center gap-x-3 gap-y-2 border-t border-white/[0.07] bg-ink-900/95 px-3 py-2 backdrop-blur-md" data-testid="playback-bar">
      <div className="flex items-center gap-0.5">
        <button className="btn-icon" onClick={() => engine.restart()} aria-label="Restart" title="Restart (Home)"><RotateCcw size={16} /></button>
        <button className="btn-icon" onClick={() => stepEvent(-1)} aria-label="Previous elimination" title="Previous elimination (P)"><SkipBack size={16} /></button>
        <button className="btn-icon" onClick={() => engine.seekBy(-10)} aria-label="Back 10 seconds" title="Back 10 s"><Rewind size={16} /></button>
        <button className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-gradient-to-b from-flame-500 to-flame-600 text-white shadow-glow transition hover:from-flame-400" onClick={() => engine.toggle()} aria-label={playing ? 'Pause' : 'Play'} title="Play / pause (Space)" data-testid="play">
          {playing ? <Pause size={17} fill="currentColor" /> : <Play size={17} fill="currentColor" className="ml-0.5" />}
        </button>
        <button className="btn-icon" onClick={() => engine.seekBy(10)} aria-label="Forward 10 seconds" title="Forward 10 s"><FastForward size={16} /></button>
        <button className="btn-icon" onClick={() => stepEvent(1)} aria-label="Next elimination" title="Next elimination (N)"><SkipForward size={16} /></button>
      </div>

      <div className="font-mono text-xs tabular-nums text-ink-200" data-testid="clock">
        <span ref={clock}>0:00</span> <span className="text-ink-500">/</span> {formatClock(duration)}
      </div>

      <div className="relative order-last h-9 min-w-[220px] flex-[1_1_100%] md:order-none md:flex-1">
        <div
          ref={track}
          className="group absolute inset-x-0 top-1/2 h-9 -translate-y-1/2 cursor-pointer touch-none"
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={up}
          onPointerLeave={() => hover.current && (hover.current.style.opacity = '0')}
          role="slider"
          aria-label="Replay timeline"
          aria-valuemin={0}
          aria-valuemax={Math.round(duration)}
          data-testid="timeline"
        >
          <div className="absolute inset-x-0 top-1/2 h-1.5 -translate-y-1/2 rounded-full bg-ink-700" />
          {replay.data.storm.map((s) => (
            <div key={s.index} className="absolute top-1/2 h-1.5 -translate-y-1/2 rounded-full bg-violet-500/45" style={{ left: `${(s.shrinkStart / duration) * 100}%`, width: `${((s.shrinkEnd - s.shrinkStart) / duration) * 100}%` }} title={`Storm circle ${s.index + 1} shrinking`} />
          ))}
          <div ref={fill} className="absolute left-0 top-1/2 h-1.5 -translate-y-1/2 rounded-full bg-gradient-to-r from-flame-500 to-flame-400" />
          {marks.map((e) => (
            <button
              key={e.id}
              onPointerDown={(ev) => ev.stopPropagation()}
              onClick={() => jumpToEvent(e)}
              className="absolute top-1/2 h-3.5 w-[3px] -translate-x-1/2 -translate-y-1/2 rounded-full opacity-80 outline-none transition hover:scale-y-150 hover:opacity-100 focus-visible:ring-2 focus-visible:ring-white"
              style={{ left: `${(e.t / duration) * 100}%`, background: EVENT_COLOR[e.type] }}
              title={`${formatClock(e.t)} · ${EVENT_LABEL[e.type]}${e.targetLabel ? ` · ${e.targetLabel}` : ''}`}
              aria-label={`${EVENT_LABEL[e.type]} at ${formatClock(e.t)}`}
            />
          ))}
          <div ref={handle} className="pointer-events-none absolute top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-flame-500 shadow-glow" />
          <div ref={hover} className="pointer-events-none absolute -top-5 -translate-x-1/2 rounded bg-ink-950 px-1.5 py-0.5 font-mono text-[10px] text-ink-100 opacity-0 transition-opacity" />
        </div>
      </div>

      <div className="seg" role="group" aria-label="Playback speed">
        {SPEEDS.map((s) => (
          <button key={s} className={cx(speed === s && 'is-on')} onClick={() => engine.setSpeed(s)} data-testid={`speed-${s}`}>{s}×</button>
        ))}
      </div>
      <button className="btn-icon" onClick={toggleFs} aria-label="Toggle fullscreen" title="Fullscreen">{fs ? <Minimize2 size={16} /> : <Maximize2 size={16} />}</button>
    </div>
  );
}
