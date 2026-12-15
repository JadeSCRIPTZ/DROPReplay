import { Github, Home, Sparkles } from 'lucide-react';
import { useEffect, useState } from 'react';
import { openDemo } from '../App';
import { useApp } from '../state/store';
import { cx } from '../lib/format';

export function Logo() {
  return (
    <div className="flex items-center gap-2.5">
      <svg viewBox="0 0 64 64" className="h-8 w-8" aria-hidden>
        <defs>
          <linearGradient id="lg" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#ff9433" />
            <stop offset="1" stopColor="#1e90ff" />
          </linearGradient>
        </defs>
        <rect width="64" height="64" rx="14" fill="#14171c" stroke="rgba(255,255,255,.1)" />
        <path d="M14 44 32 12l18 32h-8L32 26 22 44z" fill="url(#lg)" />
        <circle cx="32" cy="48" r="4" fill="#ff7a1a" />
      </svg>
      <div className="font-display text-lg font-bold leading-none tracking-tight">
        DROP<span className="bg-gradient-to-r from-flame-400 to-volt-400 bg-clip-text text-transparent">Replay</span>
      </div>
    </div>
  );
}

type Health = { state: 'checking' } | { state: 'online'; parser: string } | { state: 'offline' };

export function TopNav() {
  const view = useApp((s) => s.view);
  const closeReplay = useApp((s) => s.closeReplay);
  const [health, setHealth] = useState<Health>({ state: 'checking' });

  useEffect(() => {
    let alive = true;
    const check = () =>
      fetch('/api/health')
        .then((r) => (r.ok ? r.json() : Promise.reject()))
        .then((j: { parser: string }) => alive && setHealth({ state: 'online', parser: j.parser }))
        .catch(() => alive && setHealth({ state: 'offline' }));
    check();
    const id = setInterval(check, 15_000);
    return () => { alive = false; clearInterval(id); };
  }, []);

  return (
    <header className="z-20 flex h-14 flex-none items-center justify-between border-b border-white/[0.07] bg-ink-950/80 px-4 backdrop-blur-md">
      <button onClick={closeReplay} className="rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-volt-500/60" aria-label="DROPReplay home">
        <Logo />
      </button>
      <nav className="flex items-center gap-2">
        <span
          className={cx('chip', health.state === 'online' && 'border-emerald-500/30 text-emerald-300', health.state === 'offline' && 'chip-warn')}
          title={health.state === 'online' ? `Parser: ${health.parser}` : 'Replay parsing server status'}
          data-testid="server-status"
        >
          <span className={cx('h-1.5 w-1.5 rounded-full', health.state === 'online' ? 'bg-emerald-400' : health.state === 'offline' ? 'bg-flame-500' : 'bg-ink-400')} />
          {health.state === 'online' ? 'Parser online' : health.state === 'offline' ? 'Server offline' : 'Checking…'}
        </span>
        <button className="btn" onClick={openDemo} data-testid="nav-demo">
          <Sparkles size={15} className="text-volt-300" /> Demo mode
        </button>
        {view === 'viewer' && (
          <button className="btn" onClick={closeReplay}>
            <Home size={15} /> Dashboard
          </button>
        )}
        <a className="btn-icon" href="https://github.com/JadeSCRIPTZ/DROPReplay" target="_blank" rel="noreferrer" aria-label="Source on GitHub">
          <Github size={17} />
        </a>
      </nav>
    </header>
  );
}
