#!/usr/bin/env node
/**
 * Browser smoke test (real Chromium + WebGL).
 *
 *   npm run build && npm start        # in one terminal
 *   CHROMIUM_PATH=/path/to/chrome npm run e2e
 *
 * Checks: dashboard, Demo Mode, 3D canvas, playback clock, camera modes, event
 * navigation, keyboard shortcuts, error handling, and (if ./fixtures exists) a
 * real replay upload. Screenshots go to ./test-results.
 */
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

const BASE = process.env.BASE_URL ?? 'http://127.0.0.1:8787';
const EXE = process.env.CHROMIUM_PATH;
const FIXTURE = path.resolve('fixtures/client-17.40-full.replay');
const OUT = path.resolve('test-results');
fs.mkdirSync(OUT, { recursive: true });

if (!EXE) {
  console.error('Set CHROMIUM_PATH to a Chromium/Chrome executable.');
  process.exit(2);
}

const failures = [];
const check = (name, ok, extra = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? '  ' + extra : ''}`);
  if (!ok) failures.push(name);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await chromium.launch({
  executablePath: EXE,
  headless: true,
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox'],
});
const page = await browser.newPage({ viewport: { width: 1500, height: 900 } });
const errors = [];
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
page.on('pageerror', (e) => errors.push(String(e)));

try {
  await page.goto(`${BASE}/?e2e`);
  await page.waitForSelector('[data-testid=dropzone]');
  await page.waitForFunction(() => document.querySelector('[data-testid=server-status]')?.textContent?.includes('online'), null, { timeout: 8000 });
  check('dashboard loads and the parser server is online', true);

  // error handling
  fs.writeFileSync(path.join(OUT, 'not-a-replay.replay'), 'definitely not a replay');
  await page.setInputFiles('[data-testid=file-input]', path.join(OUT, 'not-a-replay.replay'));
  await page.waitForSelector('[data-testid=error-card]');
  check('invalid file is rejected with a clear message', /not a valid/i.test(await page.innerText('[data-testid=error-message]')));
  await page.click('text=Dismiss');

  // demo mode
  await page.click('[data-testid=hero-demo]');
  await page.waitForSelector('canvas', { timeout: 15000 });
  await sleep(2000);
  check('demo mode is labelled synthetic', !!(await page.$('[data-testid=demo-badge]')));
  check('3D canvas is rendered', (await page.$$('canvas')).length === 1);
  await page.screenshot({ path: path.join(OUT, 'demo-overview.png') });

  const time = () => page.evaluate(() => window.__drop.engine.time);
  await page.keyboard.press('Space');
  await sleep(2500);
  const t1 = await time();
  check('Space starts playback and the clock advances', t1 > 0.5, `t=${t1.toFixed(1)}s`);
  await page.keyboard.press('Space');
  const paused = await time();
  await sleep(600);
  check('pausing stops the clock', Math.abs((await time()) - paused) < 0.01);

  await page.keyboard.press('ArrowRight');
  check('ArrowRight seeks forward 5 s', Math.abs((await time()) - paused - 5) < 0.2);
  await page.keyboard.press('ArrowLeft');
  check('ArrowLeft seeks back (backwards seek works)', Math.abs((await time()) - paused) < 0.2);

  for (const [key, id] of [['2', 'follow'], ['3', 'third'], ['4', 'top'], ['5', 'cinematic'], ['6', 'spectator'], ['1', 'free']]) {
    await page.keyboard.press(key);
    await sleep(400);
    const on = await page.getAttribute(`[data-testid=cam-${id}]`, 'aria-pressed');
    check(`camera mode "${id}" (key ${key})`, on === 'true');
  }

  await page.click('[data-testid=tab-events]');
  await page.click('[data-testid=event-row] >> nth=3');
  await sleep(300);
  check('clicking an event seeks to it and shows details', (await time()) > 1 && !!(await page.$('[data-testid=event-detail]')));

  await page.fill('[data-testid=player-search]', 'Player 17');
  await sleep(200);
  check('player search filters the list', (await page.$$('[data-testid=player-row]')).length === 1);
  await page.click('[data-testid=player-row]');
  check('selecting a player shows their stats', !!(await page.$('[data-testid=selection-card]')));

  if (fs.existsSync(FIXTURE)) {
    await page.click('button[aria-label="Back to dashboard"]');
    await page.waitForSelector('[data-testid=dropzone]');
    await page.setInputFiles('[data-testid=file-input]', FIXTURE);
    await page.waitForSelector('[data-testid=viewer]', { timeout: 90000 });
    await sleep(2500);
    check('real replay opens (no DEMO badge)', !(await page.$('[data-testid=demo-badge]')));
    const n = await page.evaluate(() => window.__drop.useApp.getState().replay.data.players.length);
    check('real replay has players', n > 100, `players=${n}`);
    await page.screenshot({ path: path.join(OUT, 'real-replay.png') });
  } else {
    console.log('SKIP  real replay upload (run `npm run fixtures` first)');
  }

  const real = errors.filter((e) => !/status of 400|Failed to load resource/.test(e));
  check('no console errors', real.length === 0, real.slice(0, 3).join(' | '));
} catch (e) {
  check('smoke test ran to completion', false, String(e));
} finally {
  await browser.close();
}
console.log(failures.length ? `\n${failures.length} check(s) failed` : '\nAll checks passed');
process.exit(failures.length ? 1 : 0);
