import { fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { ReplayParseError, type ParseOutput, type ParseProgress, type ParseRequest } from '../parsers/types';
import type { StartMessage } from './workerEntry';

export interface RunOptions {
  parserId: string;
  maxHeapMb: number;
  timeoutMs: number;
}

export interface RunningParse {
  promise: Promise<ParseOutput>;
  cancel(): void;
}

export type ParseRunner = (
  req: Omit<ParseRequest, 'onProgress'>,
  opts: RunOptions,
  onProgress: (p: ParseProgress) => void,
) => RunningParse;

/** Default runner: parse in a forked child process. */
export const runInWorker: ParseRunner = (req, opts, onProgress) => {
  const entry = fileURLToPath(new URL('./workerEntry.ts', import.meta.url));
  const child = fork(entry, [], {
    execArgv: ['--import', 'tsx', `--max-old-space-size=${opts.maxHeapMb}`],
    serialization: 'advanced',
    stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
  });

  let settled = false;
  const promise = new Promise<ParseOutput>((resolve, reject) => {
    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fn();
    };
    const timer = setTimeout(() => {
      finish(() => reject(new ReplayParseError('PARSE_FAILED', 'Parsing took too long and was stopped.')));
      child.kill('SIGKILL');
    }, opts.timeoutMs);
    timer.unref();

    child.on('message', (m: any) => { // eslint-disable-line @typescript-eslint/no-explicit-any
      if (m?.type === 'progress') onProgress({ stage: m.stage, progress: m.progress, message: m.message });
      else if (m?.type === 'result') finish(() => resolve({ data: m.data, tracks: m.tracks }));
      else if (m?.type === 'error') finish(() => reject(new ReplayParseError(m.code, m.message)));
    });
    child.on('error', () =>
      finish(() => reject(new ReplayParseError('WORKER_CRASHED', 'The parser process could not be started.'))),
    );
    child.on('exit', (code, signal) =>
      finish(() =>
        reject(
          new ReplayParseError(
            signal === 'SIGKILL' || code === 134 ? 'OUT_OF_MEMORY' : 'WORKER_CRASHED',
            signal === 'SIGKILL' || code === 134
              ? 'The parser ran out of memory. Raise WORKER_MAX_HEAP_MB or try a smaller replay.'
              : 'The parser process stopped unexpectedly.',
          ),
        ),
      ),
    );
    const msg: StartMessage = { type: 'start', parserId: opts.parserId, req };
    child.send(msg);
  });

  return { promise, cancel: () => { if (!settled) child.kill('SIGKILL'); } };
};
