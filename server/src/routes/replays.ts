import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import { Router, type NextFunction, type Request, type Response } from 'express';
import multer, { MulterError } from 'multer';
import type { Config } from '../config';
import type { ApiError } from '../../../shared/src/types';
import type { JobManager } from '../jobs/jobManager';
import { availableParsers } from '../parsers/registry';
import { isReplayHeader, safeDisplayName } from '../lib/validate';

const fail = (res: Response, status: number, code: string, message: string) =>
  res.status(status).json({ error: { code, message } } satisfies ApiError);

/** Read the first bytes of a file without loading it. */
function readHead(file: string, n = 8): Buffer {
  const fd = fs.openSync(file, 'r');
  try {
    const b = Buffer.alloc(n);
    const read = fs.readSync(fd, b, 0, n, 0);
    return b.subarray(0, read);
  } finally {
    fs.closeSync(fd);
  }
}

export function replaysRouter(cfg: Config, jobs: JobManager): Router {
  const router = Router();
  fs.mkdirSync(cfg.uploadDir, { recursive: true });

  const upload = multer({
    storage: multer.diskStorage({
      destination: cfg.uploadDir,
      // Random server-side name: the client file name is never used as a path.
      filename: (_req, _file, cb) => cb(null, `${randomUUID()}.replay`),
    }),
    limits: { fileSize: cfg.maxUploadBytes, files: 1, fields: 4 },
    fileFilter: (_req, file, cb) => {
      if (!/\.replay$/i.test(file.originalname)) {
        cb(new MulterError('LIMIT_UNEXPECTED_FILE'));
        return;
      }
      cb(null, true);
    },
  }).single('replay');

  router.get('/health', (_req, res) => {
    res.json({ ok: true, parser: cfg.parserId, parsers: availableParsers(), maxUploadMb: Math.round(cfg.maxUploadBytes / 1048576) });
  });

  router.post('/replays', (req: Request, res: Response, next: NextFunction) => {
    upload(req, res, (err: unknown) => {
      if (err instanceof MulterError) {
        if (err.code === 'LIMIT_FILE_SIZE') {
          return fail(res, 413, 'FILE_TOO_LARGE', `File is larger than the ${Math.round(cfg.maxUploadBytes / 1048576)} MB limit.`);
        }
        return fail(res, 400, 'BAD_UPLOAD', 'Upload a single file with the extension .replay in the "replay" field.');
      }
      if (err) return next(err);
      const file = req.file;
      if (!file) return fail(res, 400, 'NO_FILE', 'No file received. Use multipart field "replay".');

      if (!isReplayHeader(readHead(file.path))) {
        fs.rmSync(file.path, { force: true });
        return fail(res, 400, 'NOT_A_REPLAY', 'This file is not a valid Fortnite replay (bad file signature).');
      }
      const job = jobs.enqueue({
        filePath: file.path,
        fileName: safeDisplayName(file.originalname),
        fileSizeBytes: file.size,
      });
      res.status(202).json({ jobId: job.id });
    });
  });

  router.get('/jobs/:id', (req, res) => {
    const job = jobs.get(req.params.id!);
    if (!job) return fail(res, 404, 'NOT_FOUND', 'Unknown or expired job.');
    res.json(job);
  });

  router.get('/jobs/:id/result', (req, res) => {
    const job = jobs.get(req.params.id!);
    if (!job) return fail(res, 404, 'NOT_FOUND', 'Unknown or expired job.');
    const result = jobs.getResult(req.params.id!);
    if (!result) return fail(res, 409, 'NOT_READY', 'The replay is not parsed yet.');
    res.json(result.data);
  });

  router.get('/jobs/:id/tracks', (req, res) => {
    const result = jobs.getResult(req.params.id!);
    if (!result) return fail(res, 404, 'NOT_FOUND', 'Unknown, expired or unfinished job.');
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Content-Length', String(result.tracks.byteLength));
    res.setHeader('Cache-Control', 'no-store');
    res.end(result.tracks);
  });

  router.delete('/jobs/:id', (req, res) => {
    jobs.delete(req.params.id!);
    res.status(204).end();
  });

  return router;
}

