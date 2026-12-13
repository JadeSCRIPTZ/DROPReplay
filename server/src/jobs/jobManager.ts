import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import type { Config } from '../config';
import type { JobState, ReplayData } from '../../../shared/src/types';
import { ReplayParseError } from '../parsers/types';
import { runInWorker, type ParseRunner } from './workerClient';

export interface StoredResult {
  data: ReplayData;
  tracks: Buffer;
  expiresAt: number;
}

interface Job {
  state: JobState;
  filePath: string;
  result?: StoredResult;
  finishedAt?: number;
}

export interface EnqueueInput {
  filePath: string;
  fileName: string;
  fileSizeBytes: number;
}

/**
 * In-memory job queue. Uploaded files are deleted as soon as their job
 * finishes (success or failure); results live only for RESULT_TTL_MIN.
 * The browser keeps its own library in IndexedDB, so the server stays
 * stateless in practice and never needs a database.
 */
export class JobManager {
  private readonly jobs = new Map<string, Job>();
  private readonly queue: string[] = [];
  private running = 0;
  private sweeper: NodeJS.Timeout | null = null;

  constructor(
    private readonly cfg: Pick<Config, 'parserId' | 'workerMaxHeapMb' | 'sampleIntervalSec' | 'resultTtlMs' | 'maxStoredResults' | 'parseConcurrency'>,
    private readonly runner: ParseRunner = runInWorker,
    private readonly parseTimeoutMs = 20 * 60_000,
  ) {}

  start(): void {
    this.sweeper = setInterval(() => this.sweep(), 60_000);
    this.sweeper.unref();
  }

  stop(): void {
    if (this.sweeper) clearInterval(this.sweeper);
  }

  enqueue(input: EnqueueInput): JobState {
    const id = randomUUID();
    const state: JobState = {
      id,
      status: 'queued',
      stage: 'queued',
      progress: 0,
      message: 'Waiting in queue…',
      fileName: input.fileName,
      fileSizeBytes: input.fileSizeBytes,
      error: null,
    };
    this.jobs.set(id, { state, filePath: input.filePath });
    this.queue.push(id);
    queueMicrotask(() => this.pump());
    return { ...state };
  }

  get(id: string): JobState | undefined {
    const j = this.jobs.get(id);
    return j ? { ...j.state } : undefined;
  }

  getResult(id: string): StoredResult | undefined {
    const j = this.jobs.get(id);
    if (!j?.result) return undefined;
    j.result.expiresAt = Date.now() + this.cfg.resultTtlMs; // sliding expiry
    return j.result;
  }

  delete(id: string): boolean {
    const j = this.jobs.get(id);
    if (!j) return false;
    const idx = this.queue.indexOf(id);
    if (idx >= 0) this.queue.splice(idx, 1);
    void fs.rm(j.filePath, { force: true });
    return this.jobs.delete(id);
  }

  /** Drop expired results and old failed jobs; cap how many results are kept. */
  sweep(now = Date.now()): void {
    for (const [id, j] of this.jobs) {
      if (j.result && j.result.expiresAt < now) this.jobs.delete(id);
      else if (j.state.status === 'error' && j.finishedAt !== undefined && now - j.finishedAt > this.cfg.resultTtlMs) {
        this.jobs.delete(id);
      }
    }
    const done = [...this.jobs.entries()].filter(([, j]) => j.result);
    if (done.length > this.cfg.maxStoredResults) {
      done.sort((a, b) => a[1].result!.expiresAt - b[1].result!.expiresAt);
      for (const [id] of done.slice(0, done.length - this.cfg.maxStoredResults)) this.jobs.delete(id);
    }
  }

  private pump(): void {
    while (this.running < this.cfg.parseConcurrency && this.queue.length > 0) {
      const id = this.queue.shift()!;
      const job = this.jobs.get(id);
      if (!job) continue;
      this.running++;
      void this.run(job).finally(() => {
        this.running--;
        this.pump();
      });
    }
  }

  private async run(job: Job): Promise<void> {
    const set = (patch: Partial<JobState>) => Object.assign(job.state, patch);
    set({ status: 'parsing', stage: 'starting', progress: 0.01, message: 'Starting parser…' });
    try {
      const running = this.runner(
        {
          filePath: job.filePath,
          fileName: job.state.fileName,
          fileSizeBytes: job.state.fileSizeBytes,
          sampleIntervalSec: this.cfg.sampleIntervalSec,
        },
        { parserId: this.cfg.parserId, maxHeapMb: this.cfg.workerMaxHeapMb, timeoutMs: this.parseTimeoutMs },
        (p) => set({ stage: p.stage, progress: Math.max(job.state.progress, Math.min(0.99, p.progress)), message: p.message }),
      );
      const out = await running.promise;
      job.result = {
        data: out.data,
        tracks: Buffer.from(out.tracks.buffer, out.tracks.byteOffset, out.tracks.byteLength),
        expiresAt: Date.now() + this.cfg.resultTtlMs,
      };
      set({ status: 'done', stage: 'done', progress: 1, message: 'Replay ready' });
    } catch (err) {
      const known = err instanceof ReplayParseError;
      set({
        status: 'error',
        stage: 'error',
        message: known ? err.message : 'The replay could not be parsed.',
        error: {
          code: known ? err.code : 'PARSE_FAILED',
          message: known ? err.message : 'The replay could not be parsed.',
        },
      });
    } finally {
      // Privacy: never keep the uploaded file around once parsing ended.
      job.finishedAt = Date.now();
      await fs.rm(job.filePath, { force: true }).catch(() => undefined);
    }
  }
}
