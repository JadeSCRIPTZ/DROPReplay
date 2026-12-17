import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { readConfig } from '../src/config';
import { JobManager } from '../src/jobs/jobManager';
import type { ParseRunner } from '../src/jobs/workerClient';
import { ReplayParseError } from '../src/parsers/types';
import type { ReplayData } from '../../shared/src/types';

const fakeData = { meta: { fileName: 'x', playerCount: 0 }, players: [], events: [], storm: [], sampleCount: 2, warnings: [] } as unknown as ReplayData;
const okRunner: ParseRunner = (_req, _o, onProgress) => ({
  promise: (async () => {
    onProgress({ stage: 'parsing', progress: 0.5, message: 'half' });
    return { data: fakeData, tracks: new Float32Array(12) };
  })(),
  cancel() {},
});
const badRunner: ParseRunner = () => ({
  promise: Promise.reject(new ReplayParseError('PARSE_FAILED', 'nope')),
  cancel() {},
});

const REPLAY_BYTES = Buffer.concat([Buffer.from([0x7f, 0xe2, 0xa2, 0x1c]), Buffer.alloc(64)]);
let dir: string;
const mk = (runner: ParseRunner, over: Record<string, string> = {}) => {
  const cfg = readConfig({ UPLOAD_DIR: dir, SERVE_WEB: 'false', MAX_UPLOAD_MB: '1', ...over });
  const jobs = new JobManager(cfg, runner);
  return { app: createApp(cfg, jobs), jobs };
};
const waitDone = async (app: ReturnType<typeof createApp>, id: string) => {
  for (let i = 0; i < 100; i++) {
    const r = await request(app).get(`/api/jobs/${id}`);
    if (r.body.status === 'done' || r.body.status === 'error') return r.body;
    await new Promise((r2) => setTimeout(r2, 10));
  }
  throw new Error('timeout');
};

beforeAll(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dr-test-')); });
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

describe('API', () => {
  it('reports health', async () => {
    const { app } = mk(okRunner);
    const r = await request(app).get('/api/health');
    expect(r.status).toBe(200);
    expect(r.body.ok).toBe(true);
  });

  it('sends a strict CSP that allows WebAssembly but never JS eval or third-party hosts', async () => {
    const { app } = mk(okRunner);
    const csp = (await request(app).get('/api/health')).headers['content-security-policy']!;
    expect(csp).toContain("script-src 'self' 'wasm-unsafe-eval'");
    expect(csp).not.toMatch(/(?<!wasm-)unsafe-eval/);
    expect(csp).not.toMatch(/https?:\/\//); // no external origins at all
    expect(csp).toContain("frame-ancestors 'none'");
  });

  it('answers CORS preflights only for configured origins, including Private Network Access', async () => {
    const { app } = mk(okRunner, { CORS_ORIGIN: 'https://jadescriptz.github.io, http://localhost:5173/' });
    const ok = await request(app).options('/api/replays').set('Origin', 'https://jadescriptz.github.io').set('Access-Control-Request-Method', 'POST').set('Access-Control-Request-Private-Network', 'true');
    expect(ok.status).toBe(204);
    expect(ok.headers['access-control-allow-origin']).toBe('https://jadescriptz.github.io');
    expect(ok.headers['access-control-allow-private-network']).toBe('true');
    expect(ok.headers['vary']).toContain('Origin');

    const trailing = await request(app).get('/api/health').set('Origin', 'http://localhost:5173');
    expect(trailing.headers['access-control-allow-origin']).toBe('http://localhost:5173');

    const evil = await request(app).options('/api/replays').set('Origin', 'https://evil.example').set('Access-Control-Request-Method', 'POST');
    expect(evil.headers['access-control-allow-origin']).toBeUndefined();
    expect(evil.headers['access-control-allow-private-network']).toBeUndefined();
  });

  it('sends no CORS headers at all when CORS_ORIGIN is not set', async () => {
    const { app } = mk(okRunner);
    const r = await request(app).get('/api/health').set('Origin', 'https://jadescriptz.github.io');
    expect(r.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('rejects non-.replay extensions and bad signatures', async () => {
    const { app } = mk(okRunner);
    const a = await request(app).post('/api/replays').attach('replay', Buffer.from('x'), 'a.txt');
    expect(a.status).toBe(400);
    const b = await request(app).post('/api/replays').attach('replay', Buffer.from('definitely not a replay'), 'a.replay');
    expect(b.status).toBe(400);
    expect(b.body.error.code).toBe('NOT_A_REPLAY');
    expect(fs.readdirSync(dir)).toHaveLength(0);
  });

  it('enforces the upload size limit', async () => {
    const { app } = mk(okRunner);
    const big = Buffer.concat([REPLAY_BYTES, Buffer.alloc(2 * 1024 * 1024)]);
    const r = await request(app).post('/api/replays').attach('replay', big, 'big.replay');
    expect(r.status).toBe(413);
    expect(r.body.error.code).toBe('FILE_TOO_LARGE');
  });

  it('runs a job, serves result + tracks, and deletes the upload', async () => {
    const { app } = mk(okRunner);
    const up = await request(app).post('/api/replays').attach('replay', REPLAY_BYTES, '../../evil/name.replay');
    expect(up.status).toBe(202);
    const job = await waitDone(app, up.body.jobId);
    expect(job.status).toBe('done');
    expect(job.fileName).toBe('name.replay');
    const res = await request(app).get(`/api/jobs/${up.body.jobId}/result`);
    expect(res.body.sampleCount).toBe(2);
    const tr = await request(app).get(`/api/jobs/${up.body.jobId}/tracks`).buffer(true).parse((r, cb) => {
      const chunks: Buffer[] = [];
      r.on('data', (c: Buffer) => chunks.push(c));
      r.on('end', () => cb(null, Buffer.concat(chunks)));
    });
    expect(tr.body.length).toBe(12 * 4);
    expect(fs.readdirSync(dir)).toHaveLength(0);
  });

  it('surfaces parse errors without leaking internals', async () => {
    const { app } = mk(badRunner);
    const up = await request(app).post('/api/replays').attach('replay', REPLAY_BYTES, 'a.replay');
    const job = await waitDone(app, up.body.jobId);
    expect(job.status).toBe('error');
    expect(job.error.code).toBe('PARSE_FAILED');
    expect(JSON.stringify(job)).not.toContain(dir);
    expect(fs.readdirSync(dir)).toHaveLength(0);
  });

  it('returns 404 for unknown jobs and API routes', async () => {
    const { app } = mk(okRunner);
    expect((await request(app).get('/api/jobs/nope')).status).toBe(404);
    expect((await request(app).get('/api/nothing')).status).toBe(404);
  });
});
