import { ReplayParseError, type ReplayParserAdapter } from './types';

/**
 * Parsers are loaded lazily so that an adapter with heavy or optional
 * dependencies is only imported inside the worker process that needs it.
 */
const loaders: Record<string, () => Promise<ReplayParserAdapter>> = {
  xnocken: async () => (await import('./xnocken/adapter')).xnockenAdapter,
};

export const availableParsers = (): string[] => Object.keys(loaders);

export async function loadParser(id: string): Promise<ReplayParserAdapter> {
  const loader = loaders[id];
  if (!loader) {
    throw new ReplayParseError(
      'UNSUPPORTED_PARSER',
      `Unknown parser "${id}". Available parsers: ${availableParsers().join(', ')}.`,
    );
  }
  return loader();
}
