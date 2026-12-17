import fs from 'node:fs';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import type { Config } from './config';
import type { JobManager } from './jobs/jobManager';
import { replaysRouter } from './routes/replays';

export function createApp(cfg: Config, jobs: JobManager): express.Express {
  const app = express();
  app.disable('x-powered-by');

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          // 'wasm-unsafe-eval' allows WebAssembly only (glTF meshopt decoder), never JS eval().
          scriptSrc: ["'self'", "'wasm-unsafe-eval'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:', 'blob:'],
          connectSrc: ["'self'", 'blob:', 'data:'],
          workerSrc: ["'self'", 'blob:'],
          fontSrc: ["'self'", 'data:'],
          objectSrc: ["'none'"],
          frameAncestors: ["'none'"],
        },
      },
    }),
  );

  if (cfg.corsOrigins.length > 0) {
    // Lets a page hosted elsewhere (the static GitHub Pages site) use THIS server as its parser.
    // Only the listed origins get CORS headers; everyone else is treated as same-origin only.
    app.use((req, res, next) => {
      const origin = req.headers.origin;
      if (origin && cfg.corsOrigins.includes(origin)) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Methods', 'GET,POST,DELETE,OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
        res.setHeader('Access-Control-Max-Age', '600');
        // Chrome's Private Network Access: a public site talking to localhost needs this opt-in.
        if (req.headers['access-control-request-private-network'] === 'true') {
          res.setHeader('Access-Control-Allow-Private-Network', 'true');
        }
        res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
      }
      if (req.method === 'OPTIONS') return void res.status(204).end();
      next();
    });
  }

  app.use(
    '/api/replays',
    rateLimit({ windowMs: 15 * 60_000, limit: cfg.uploadRateLimit, standardHeaders: true, legacyHeaders: false, skip: (r) => r.method !== 'POST' }),
  );
  app.use('/api', replaysRouter(cfg, jobs));

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Unknown API route.' } });
  });

  if (cfg.serveWeb && fs.existsSync(path.join(cfg.webDist, 'index.html'))) {
    app.use(express.static(cfg.webDist, { index: false, maxAge: '1h' }));
    app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(path.join(cfg.webDist, 'index.html')));
  }

  // Last-resort handler: never leak stack traces or filesystem paths.
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    console.error('[server] unhandled error:', err instanceof Error ? err.message : err);
    res.status(500).json({ error: { code: 'INTERNAL', message: 'Something went wrong on the server.' } });
  });
  return app;
}
