export interface TeamColor {
  r: number;
  g: number;
  b: number;
  css: string;
}

function hsl(h: number, s: number, l: number): TeamColor {
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  const r = f(0), g = f(8), b = f(4);
  const hex = (v: number) => Math.round(v * 255).toString(16).padStart(2, '0');
  return { r, g, b, css: `#${hex(r)}${hex(g)}${hex(b)}` };
}

const cache = new Map<string, TeamColor>();

/**
 * Stable, well-separated colour per team (golden-angle hue spacing).
 * Bots are desaturated so they read as "not a real player" at a glance.
 */
export function teamColor(team: number | null, playerId: number, isBot: boolean): TeamColor {
  const key = `${team ?? `p${playerId}`}:${isBot ? 1 : 0}`;
  let c = cache.get(key);
  if (!c) {
    const seed = team ?? playerId * 7 + 3;
    const hue = (seed * 137.508) % 360;
    c = isBot ? hsl(hue, 0.22, 0.5) : hsl(hue, 0.78, 0.56);
    cache.set(key, c);
  }
  return c;
}
