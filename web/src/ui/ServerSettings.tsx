import { CheckCircle2, Loader2, ShieldAlert, XCircle } from 'lucide-react';
import { useEffect, useState } from 'react';
import { IS_STATIC_BUILD, isLocalAddress, normalizeApiBase } from '../api/base';
import { useServer, type ServerStatus } from '../state/server';

/** Popover to point the app at a parser server (needed on the static GitHub Pages site). */
export function ServerSettings() {
  const { base, status, connect, setSettingsOpen } = useServer();
  const [value, setValue] = useState(base || (IS_STATIC_BUILD ? 'http://127.0.0.1:8787' : ''));
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ServerStatus | null>(null);
  useEffect(() => setResult(null), [value]);

  const origin = typeof location !== 'undefined' ? location.origin : '';
  const normalized = value.trim() ? normalizeApiBase(value) : '';
  const remote = normalized ? !isLocalAddress(normalized) : false;

  const submit = async () => {
    if (normalized === null) return setResult({ state: 'offline', reason: 'That is not a valid http(s) address.' });
    setBusy(true);
    setResult(await connect(normalized));
    setBusy(false);
  };

  return (
    <div className="panel absolute right-0 top-10 z-30 w-[22rem] max-w-[92vw] space-y-3 p-4 text-xs text-ink-200" data-testid="server-settings" role="dialog" aria-label="Parser server">
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="font-display text-sm font-semibold text-ink-100">Parser server</div>
          <p className="mt-1 leading-relaxed text-ink-300">
            Reading a raw <code className="font-mono">.replay</code> needs the DROPReplay server.
            {IS_STATIC_BUILD ? ' This hosted site is static (GitHub Pages) and cannot run it, so run it on your own computer and connect it here.' : ''}
          </p>
        </div>
        <button className="btn-icon h-6 w-6 flex-none" onClick={() => setSettingsOpen(false)} aria-label="Close">×</button>
      </div>

      <div className="flex items-center gap-2 rounded-lg border border-white/[0.07] bg-ink-850 px-2.5 py-1.5">
        {status.state === 'online' ? <CheckCircle2 size={14} className="text-emerald-400" /> : status.state === 'checking' ? <Loader2 size={14} className="animate-spin" /> : <XCircle size={14} className="text-flame-400" />}
        <span className="truncate">{status.state === 'online' ? `Connected${base ? ` to ${base}` : ''} (parser: ${status.parser})` : status.state === 'checking' ? 'Checking…' : 'Not connected'}</span>
      </div>

      <label className="block">
        <span className="text-ink-400">Server address</span>
        <input className="field mt-1 font-mono text-xs" value={value} onChange={(e) => setValue(e.target.value)} placeholder={IS_STATIC_BUILD ? 'http://127.0.0.1:8787' : 'empty = this site'} spellCheck={false} data-testid="server-address" onKeyDown={(e) => e.key === 'Enter' && void submit()} />
      </label>
      <div className="flex gap-2">
        <button className="btn btn-primary flex-1" onClick={() => void submit()} disabled={busy} data-testid="server-connect">{busy ? 'Testing…' : 'Test & connect'}</button>
        {base && !IS_STATIC_BUILD && <button className="btn" onClick={() => { setValue(''); void connect(''); }}>Reset</button>}
      </div>
      {result?.state === 'offline' && <p className="rounded-lg border border-flame-500/30 bg-flame-500/10 p-2 text-flame-200" data-testid="server-error">{result.reason}</p>}
      {result?.state === 'online' && <p className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-2 text-emerald-200">Connected. You can now drop a .replay file.</p>}

      {remote && (
        <p className="flex gap-2 rounded-lg border border-flame-500/30 bg-flame-500/10 p-2 leading-relaxed text-flame-200">
          <ShieldAlert size={14} className="mt-0.5 flex-none" />
          This is not your own machine. Your replay file is uploaded to that server, so only connect to one you trust.
        </p>
      )}

      <details className="rounded-lg border border-white/[0.07] bg-ink-850 p-2.5" open={status.state !== 'online'}>
        <summary className="cursor-pointer font-medium text-ink-100">How to run the server locally</summary>
        <pre className="mt-2 overflow-x-auto whitespace-pre font-mono text-[11px] leading-relaxed text-ink-300">{`git clone https://github.com/JadeSCRIPTZ/DROPReplay.git
cd DROPReplay
npm install
echo "CORS_ORIGIN=${origin}" > .env
npm start`}</pre>
        <p className="mt-2 leading-relaxed text-ink-400">
          <code className="font-mono">CORS_ORIGIN</code> lets this site talk to your server. Nothing leaves your computer except to that server.
        </p>
      </details>
    </div>
  );
}
