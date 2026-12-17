/**
 * Where the parser API lives. By default the app talks to its own origin
 * (`npm start` serves both). On the static GitHub Pages site there is no API,
 * so the user can point the app at a server they run themselves.
 */
const KEY = 'dropreplay.apiBase';

/** True in the build deployed to GitHub Pages (no backend on the same origin). */
export const IS_STATIC_BUILD = import.meta.env.VITE_PAGES === '1';

export function getApiBase(): string {
  try {
    return localStorage.getItem(KEY) ?? '';
  } catch {
    return '';
  }
}

export function setApiBase(base: string | null): void {
  try {
    if (base) localStorage.setItem(KEY, base);
    else localStorage.removeItem(KEY);
  } catch {
    /* storage unavailable (private mode): the choice just won't persist */
  }
}

/** Turn user input into a bare origin ("http://127.0.0.1:8787"), or null if it is not a usable address. */
export function normalizeApiBase(input: string): string | null {
  const raw = input.trim();
  if (!raw) return null;
  try {
    const u = new URL(/^[a-z]+:\/\//i.test(raw) ? raw : `http://${raw}`);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    return u.origin;
  } catch {
    return null;
  }
}

export const apiUrl = (path: string): string => getApiBase() + path;

/** True for addresses that point at the user's own machine. */
export function isLocalAddress(origin: string): boolean {
  try {
    const h = new URL(origin).hostname;
    return h === 'localhost' || h === '127.0.0.1' || h === '[::1]' || h.endsWith('.localhost');
  } catch {
    return false;
  }
}
