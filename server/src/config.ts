import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const SERVER_ROOT = path.resolve(here, '..');
export const REPO_ROOT = path.resolve(SERVER_ROOT, '..');

/** Load .env files if present (Node >= 20.12). Real env vars always win. */
export function loadEnvFiles(): void {
  for (const file of [path.join(REPO_ROOT, '.env'), path.join(SERVER_ROOT, '.env')]) {
    try {
      const existing = { ...process.env };
      process.loadEnvFile(file);
      Object.assign(process.env, existing);
    } catch {
      /* no .env file: fine */
    }
  }
}

const num = (v: string | undefined, d: number): number => {
  const n = Number(v);
  return v !== undefined && v !== '' && Number.isFinite(n) ? n : d;
};

export interface Config {
  host: string;
  port: number;
  maxUploadBytes: number;
  resultTtlMs: number;
  maxStoredResults: number;
  parseConcurrency: number;
  workerMaxHeapMb: number;
  sampleIntervalSec: number;
  parserId: string;
  uploadDir: string;
  /** Origins allowed to call the API from another site (e.g. the GitHub Pages site). */
  corsOrigins: string[];
  serveWeb: boolean;
  webDist: string;
  uploadRateLimit: number;
}

export function readConfig(env: NodeJS.ProcessEnv = process.env): Config {
  return {
    host: env.HOST || '127.0.0.1',
    port: num(env.PORT, 8787),
    maxUploadBytes: num(env.MAX_UPLOAD_MB, 300) * 1024 * 1024,
    resultTtlMs: num(env.RESULT_TTL_MIN, 30) * 60_000,
    maxStoredResults: num(env.MAX_STORED_RESULTS, 6),
    parseConcurrency: Math.max(1, num(env.PARSE_CONCURRENCY, 1)),
    workerMaxHeapMb: num(env.WORKER_MAX_HEAP_MB, 4096),
    sampleIntervalSec: num(env.SAMPLE_INTERVAL_SEC, 0.1),
    parserId: env.REPLAY_PARSER || 'xnocken',
    uploadDir: env.UPLOAD_DIR || path.join(os.tmpdir(), 'dropreplay-uploads'),
    corsOrigins: (env.CORS_ORIGIN ?? '').split(',').map((o) => o.trim().replace(/\/+$/, '')).filter(Boolean),
    serveWeb: env.SERVE_WEB !== 'false',
    webDist: path.join(REPO_ROOT, 'web', 'dist'),
    uploadRateLimit: num(env.UPLOAD_RATE_LIMIT, 60),
  };
}
