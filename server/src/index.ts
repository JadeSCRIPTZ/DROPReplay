import fs from 'node:fs';
import path from 'node:path';
import { createApp } from './app';
import { loadEnvFiles, readConfig } from './config';
import { JobManager } from './jobs/jobManager';

loadEnvFiles();
const cfg = readConfig();

// Remove upload leftovers from a previous crash (privacy: nothing lingers).
fs.mkdirSync(cfg.uploadDir, { recursive: true });
for (const f of fs.readdirSync(cfg.uploadDir)) {
  if (f.endsWith('.replay')) fs.rmSync(path.join(cfg.uploadDir, f), { force: true });
}

const jobs = new JobManager(cfg);
jobs.start();
const app = createApp(cfg, jobs);

const server = app.listen(cfg.port, cfg.host, () => {
  console.log(`DROPReplay server listening on http://${cfg.host}:${cfg.port}  (parser: ${cfg.parserId})`);
});

const shutdown = () => {
  jobs.stop();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 3000).unref();
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
