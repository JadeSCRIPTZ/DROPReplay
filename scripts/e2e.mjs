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
import zlib from 'node:zlib';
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


/** Tiny test assets, generated here so the repo ships no binary fixtures. */
function makePng(w = 128, h = 128) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const o = y * (w * 3 + 1) + 1 + x * 3;
    raw[o] = 60 + (120 * x) / w; raw[o + 1] = 90 + (100 * y) / h; raw[o + 2] = (x >> 4) + (y >> 4) & 1 ? 160 : 110;
  }
  const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (b) => { let c = 0xffffffff; for (const v of b) c = crcTable[(c ^ v) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (t, d) => { const len = Buffer.alloc(4); len.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

function makeCubeGlb() {
  const P = [[-6, 0, -6], [6, 0, -6], [6, 12, -6], [-6, 12, -6], [-6, 0, 6], [6, 0, 6], [6, 12, 6], [-6, 12, 6]];
  const I = [4, 5, 6, 4, 6, 7, 1, 0, 3, 1, 3, 2, 0, 4, 7, 0, 7, 3, 5, 1, 2, 5, 2, 6, 3, 7, 6, 3, 6, 2, 0, 1, 5, 0, 5, 4];
  const pos = Buffer.alloc(P.length * 12); P.forEach((v, i) => v.forEach((c, k) => pos.writeFloatLE(c, i * 12 + k * 4)));
  const idx = Buffer.alloc(Math.ceil((I.length * 2) / 4) * 4); I.forEach((v, i) => idx.writeUInt16LE(v, i * 2));
  const bin = Buffer.concat([pos, idx]);
  const json = {
    asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1, material: 0 }] }],
    materials: [{ pbrMetallicRoughness: { baseColorFactor: [0.9, 0.35, 0.1, 1], metallicFactor: 0, roughnessFactor: 0.8 } }],
    buffers: [{ byteLength: bin.length }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: pos.length, target: 34962 }, { buffer: 0, byteOffset: pos.length, byteLength: I.length * 2, target: 34963 }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 8, type: 'VEC3', min: [-6, 0, -6], max: [6, 12, 6] }, { bufferView: 1, componentType: 5123, count: I.length, type: 'SCALAR' }],
  };
  let js = Buffer.from(JSON.stringify(json)); js = Buffer.concat([js, Buffer.alloc((4 - (js.length % 4)) % 4, 0x20)]);
  const head = Buffer.alloc(12); head.write('glTF'); head.writeUInt32LE(2, 4); head.writeUInt32LE(12 + 8 + js.length + 8 + bin.length, 8);
  const ch = (len, type) => { const b = Buffer.alloc(8); b.writeUInt32LE(len); b.write(type, 4, 'latin1'); return b; };
  return Buffer.concat([head, ch(js.length, 'JSON'), js, ch(bin.length, 'BIN\0'), bin]);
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



  // export the open replay as .dropreplay and open it again (no server involved)
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('[data-testid=export]')]);
  const bundlePath = path.join(OUT, 'exported.dropreplay');
  await download.saveAs(bundlePath);
  check('export downloads a .dropreplay file', download.suggestedFilename().endsWith('.dropreplay') && fs.statSync(bundlePath).size > 1000);
  await page.click('button[aria-label="Back to dashboard"]');
  await page.waitForSelector('[data-testid=dropzone]');
  await page.setInputFiles('[data-testid=file-input]', bundlePath);
  await page.waitForSelector('[data-testid=viewer]', { timeout: 20000 });
  check('the exported file re-opens and stays labelled as demo', !!(await page.$('[data-testid=demo-badge]')));
  fs.writeFileSync(path.join(OUT, 'damaged.dropreplay'), fs.readFileSync(bundlePath).subarray(0, 3000));
  await page.click('button[aria-label="Back to dashboard"]');
  await page.waitForSelector('[data-testid=dropzone]');
  await page.setInputFiles('[data-testid=file-input]', path.join(OUT, 'damaged.dropreplay'));
  await page.waitForSelector('[data-testid=error-card]');
  check('a damaged .dropreplay is rejected with a clear message', /damaged|incomplete/i.test(await page.innerText('[data-testid=error-message]')));
  await page.click('text=Dismiss');
  await page.click('[data-testid=hero-demo]');
  await page.waitForSelector('canvas');
  await sleep(1500);

  // user-supplied map texture + 3D model (also proves the CSP allows glTF decoding)
  const requests = [];
  page.on('request', (r) => requests.push(r.url()));
  fs.writeFileSync(path.join(OUT, 'map.png'), makePng());
  fs.writeFileSync(path.join(OUT, 'cube.glb'), makeCubeGlb());
  await page.click('[data-testid=tab-map]');
  await page.setInputFiles('[data-testid=texture-input]', path.join(OUT, 'map.png'));
  await page.setInputFiles('[data-testid=model-input]', path.join(OUT, 'cube.glb'));
  await sleep(2500);
  check('map texture and 3D model can be added', await page.evaluate(() => !!window.__drop.useApp.getState().mapTexture && window.__drop.useApp.getState().models.length === 1));
  await page.screenshot({ path: path.join(OUT, 'user-assets.png') });
  const external = requests.filter((u) => !/^(http:\/\/127\.0\.0\.1|http:\/\/localhost|blob:|data:)/.test(u));
  check('no third-party network requests', external.length === 0, external.slice(0, 2).join(' '));
  await page.click('[aria-label="Toggle fullscreen"]');
  const fullscreen = await page
    .waitForFunction(() => document.fullscreenElement?.getAttribute('data-testid') === 'viewer', null, { timeout: 8000 })
    .then(() => true, () => false);
  check('fullscreen toggles on the viewer', fullscreen);
  await page.evaluate(() => document.fullscreenElement && document.exitFullscreen()).catch(() => undefined);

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
