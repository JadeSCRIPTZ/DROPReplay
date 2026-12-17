import { Github, Home, Sparkles } from 'lucide-react';
import { useEffect } from 'react';
import { IS_STATIC_BUILD } from '../api/base';
import { useServer } from '../state/server';
import { ServerSettings } from './ServerSettings';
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

export function TopNav() {
  const view = useApp((s) => s.view);
  const closeReplay = useApp((s) => s.closeReplay);
  const { status, check, settingsOpen, setSettingsOpen } = useServer();

  useEffect(() => {
    void check();
    const id = setInterval(() => void check(), 15_000);
    return () => clearInterval(id);
  }, [check]);

  return (
    <header className="z-20 flex h-14 flex-none items-center justify-between border-b border-white/[0.07] bg-ink-950/80 px-4 backdrop-blur-md">
      <button onClick={closeReplay} className="rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-volt-500/60" aria-label="DROPReplay home">
        <Logo />
      </button>
      <nav className="flex items-center gap-2">
        <div className="relative">
          <button
            onClick={() => setSettingsOpen(!settingsOpen)}
            className={cx('chip cursor-pointer transition hover:border-white/25', status.state === 'online' && 'border-emerald-500/30 text-emerald-300', status.state === 'offline' && 'chip-warn')}
            title={status.state === 'online' ? `Parser: ${status.parser}. Click to change server.` : 'Parsing server status. Click to connect one.'}
            data-testid="server-status"
          >
            <span className={cx('h-1.5 w-1.5 rounded-full', status.state === 'online' ? 'bg-emerald-400' : status.state === 'offline' ? 'bg-flame-500' : 'bg-ink-400')} />
            {status.state === 'online' ? 'Parser online' : status.state === 'offline' ? (IS_STATIC_BUILD ? 'No parser server' : 'Server offline') : 'Checking…'}
          </button>
          {settingsOpen && <ServerSettings />}
        </div>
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
