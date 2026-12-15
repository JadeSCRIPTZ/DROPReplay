import fs from 'node:fs/promises';
import { SCHEMA_VERSION } from '../../../../shared/src/constants';
import { validateReplayHeader } from '../../lib/validate';
import { ReplayParseError, type ParseOutput, type ParseRequest, type ReplayParserAdapter } from '../types';
import { normalize } from './normalize';
import { PawnRecorder, customNetFieldExports, parseReplayLib, parserLibVersion } from './recorder';

void SCHEMA_VERSION;

/** Remove anything that looks like a filesystem path from a library error. */
const scrub = (msg: string): string =>
  msg.replace(/(?:[A-Za-z]:)?(?:[\\/][\w.@~+-]+){2,}/g, '[path]').slice(0, 240);

function mapError(err: unknown): ReplayParseError {
  const msg = err instanceof Error ? err.message : String(err);
  if (/not a valid replay/i.test(msg)) {
    return new ReplayParseError('NOT_A_REPLAY', 'This file is not a valid Fortnite replay.');
  }
  if (/heap|allocation failed|out of memory/i.test(msg)) {
    return new ReplayParseError('OUT_OF_MEMORY', 'The replay is too large to parse with the current memory limit. Raise WORKER_MAX_HEAP_MB.');
  }
  return new ReplayParseError(
    'PARSE_FAILED',
    `The replay could not be parsed (${scrub(msg)}). The file may be corrupted or incomplete, or come from a Fortnite build that this parser does not support yet.`,
  );
}

export const xnockenAdapter: ReplayParserAdapter = {
  id: 'xnocken',
  displayName: 'fortnite-replay-parser (xNocken)',
  version: parserLibVersion,

  async parse(req: ParseRequest): Promise<ParseOutput> {
    const started = Date.now();
    req.onProgress?.({ stage: 'reading', progress: 0.02, message: 'Reading file…' });
    const buf = await fs.readFile(req.filePath);
    validateReplayHeader(buf);

    const recorder = new PawnRecorder({
      sampleIntervalSec: req.sampleIntervalSec,
      onProgress: (frac, message) =>
        req.onProgress?.({ stage: 'parsing', progress: 0.05 + frac * 0.8, message }),
    });

    req.onProgress?.({ stage: 'parsing', progress: 0.05, message: 'Decompressing and parsing replay…' });
    let raw;
    try {
      // NOTE: useCheckpoints / fastForward are deliberately left off. They
      // skip packets and would discard the movement history we need.
      raw = await parseReplayLib(buf, {
        handleEventEmitter: recorder.handleEventEmitter,
        customNetFieldExports,
        parseEvents: true,
        parsePackets: true,
      });
    } catch (err) {
      throw mapError(err);
    }

    req.onProgress?.({ stage: 'normalizing', progress: 0.9, message: 'Building player tracks…' });
    const out = normalize(raw, recorder, {
      fileName: req.fileName,
      fileSizeBytes: req.fileSizeBytes,
      sampleIntervalSec: req.sampleIntervalSec,
      parseMs: Date.now() - started,
      parser: { id: 'xnocken', name: 'fortnite-replay-parser (xNocken)', version: parserLibVersion },
    });
    req.onProgress?.({ stage: 'done', progress: 1, message: 'Done' });
    return out;
  },
};
