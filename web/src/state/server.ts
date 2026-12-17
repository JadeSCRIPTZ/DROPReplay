import { create } from 'zustand';
import { apiUrl, getApiBase, setApiBase } from '../api/base';

export type ServerStatus = { state: 'checking' } | { state: 'online'; parser: string } | { state: 'offline'; reason: string };

interface ServerState {
  base: string;
  status: ServerStatus;
  settingsOpen: boolean;
  setSettingsOpen(open: boolean): void;
  /** Probe the current server. Resolves with the new status. */
  check(baseOverride?: string): Promise<ServerStatus>;
  /** Persist a new server address ('' = same origin) and probe it. */
  connect(base: string): Promise<ServerStatus>;
}

export const useServer = create<ServerState>()((set, get) => ({
  base: getApiBase(),
  status: { state: 'checking' },
  settingsOpen: false,
  setSettingsOpen: (settingsOpen) => set({ settingsOpen }),
  async check(baseOverride) {
    const url = (baseOverride ?? getApiBase()) + '/api/health';
    let status: ServerStatus;
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 4000);
      const res = await fetch(url, { signal: ctrl.signal });
      clearTimeout(timer);
      const body = res.ok ? ((await res.json().catch(() => null)) as { ok?: boolean; parser?: string } | null) : null;
      status = body?.ok ? { state: 'online', parser: body.parser ?? 'unknown' } : { state: 'offline', reason: `No DROPReplay server answered at ${baseOverride ?? (getApiBase() || 'this site')}.` };
    } catch {
      status = { state: 'offline', reason: `Could not reach ${baseOverride ?? (getApiBase() || 'this site')}. It is not running, or it does not allow requests from this site (see CORS_ORIGIN).` };
    }
    if (baseOverride === undefined) set({ status });
    return status;
  },
  async connect(base) {
    const status = await get().check(base);
    if (status.state === 'online') {
      setApiBase(base || null);
      set({ base, status });
    }
    return status;
  },
}));

export { apiUrl };
