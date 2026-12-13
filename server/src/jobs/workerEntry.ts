/**
 * Child-process entry point. One replay is parsed per process because the
 * parsing library keeps global state (it refuses concurrent parses), can use
 * gigabytes of heap, and would otherwise block the Express event loop.
 */
import { loadParser } from '../parsers/registry';
import { ReplayParseError, type ParseRequest } from '../parsers/types';

export interface StartMessage {
  type: 'start';
  parserId: string;
  req: Omit<ParseRequest, 'onProgress'>;
}

const send = (msg: unknown, cb?: () => void) => process.send?.(msg, undefined, undefined, cb);

process.on('message', async (msg: StartMessage) => {
  if (msg?.type !== 'start') return;
  try {
    const parser = await loadParser(msg.parserId);
    const out = await parser.parse({
      ...msg.req,
      onProgress: (p) => send({ type: 'progress', ...p }),
    });
    send({ type: 'result', data: out.data, tracks: out.tracks }, () => process.exit(0));
  } catch (err) {
    const known = err instanceof ReplayParseError;
    send(
      {
        type: 'error',
        code: known ? err.code : 'PARSE_FAILED',
        message: known ? err.message : 'The replay could not be parsed.',
      },
      () => process.exit(0),
    );
  }
});
