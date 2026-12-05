#!/usr/bin/env node
/**
 * Render CrazyGames store media into store/:
 *   covers  - cover-landscape-1920x1080.png, cover-portrait-800x1200.png, cover-square-800x800.png
 *   videos  - preview-landscape-1920x1080.mp4, preview-portrait-1080x1620.mp4 (18 s, no audio,
 *             opening on the static cover, then three staged beats played by the autopilot:
 *             shotgun vs. a horde closing in, the flamethrower through a pack, then Kane)
 *
 * Usage: npm run media [-- covers|videos [landscape|portrait]]
 * Needs Google Chrome (set CHROME_PATH if not in the default macOS location) and ffmpeg for videos.
 */
import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'vite';

const OUT = 'store';
const CHROME = process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const PORT = 9334;
const only = process.argv[2];
/** Optional: record just one video, e.g. `npm run media -- videos portrait`. */
const pick = process.argv[3];

const COVERS = [
  { name: 'cover-landscape-1920x1080', w: 960, h: 540, dsf: 2, z: 2.9 },
  { name: 'cover-portrait-800x1200', w: 400, h: 600, dsf: 2, z: 2.3 },
  { name: 'cover-square-800x800', w: 400, h: 400, dsf: 2, z: 2.3 },
];
const VIDEOS = [
  { name: 'preview-landscape-1920x1080', w: 960, h: 540, dsf: 2, zoom: 1.45, cover: 'cover-landscape-1920x1080' },
  { name: 'preview-portrait-1080x1620', w: 720, h: 1080, dsf: 1.5, zoom: 1.15, cover: 'cover-portrait-800x1200' },
];
const FPS = 30, COVER_SECONDS = 1, GAMEPLAY_SECONDS = 17, WARP = 75;

/**
 * Staged beats (start second → in-page setup). Each clears the stage around the player and sets up
 * one of the game's best moments; the autopilot then plays it out for real.
 */
const SETUP = `(async () => {
  const g = window.__debug.game, T = 32;
  const { mkEnemy } = await import('/src/game/enemies.ts');
  const { equipWeapon } = await import('/src/game/player.ts');
  window.__beat = (kind) => {
    const p = g.p, w = g.world;
    // Stand and fight here (the bot ignores the objective), with no stray horde wandering in.
    g.spawnT = Infinity; window.__hold = true;
    const clearAround = (x, y, r) => { for (const [ax, ay] of [[r,0],[-r,0],[0,r],[0,-r],[r*.7,r*.7],[-r*.7,r*.7],[r*.7,-r*.7],[-r*.7,-r*.7]]) if (!w.los(x, y, x + ax*T, y + ay*T)) return false; return !w.solidPx(x, y); };
    const openSpot = (r) => { for (let k = 0; k < 6000; k++) { const x = (4 + (k * 37) % 92) * T + 16, y = (4 + Math.floor(k * 37 / 92) % 92) * T + 16; if (clearAround(x, y, r)) return { x, y }; } return { x: p.x, y: p.y }; };
    const ring = (kinds, r0, r1) => kinds.forEach((kind, i) => {
      const a = (i / kinds.length) * 6.283 + 0.3, d = (r0 + ((i * 7) % 5) / 4 * (r1 - r0)) * T;
      const q = w.snap(p.x + Math.cos(a) * d, p.y + Math.sin(a) * d);
      if (q) g.enemies.push(mkEnemy(g.rng, g.diff, kind, q.x, q.y));
    });
    if (kind === 'horde') {
      const s = openSpot(6); p.x = s.x; p.y = s.y;
      g.enemies = g.enemies.filter((e) => e === g.boss);
      equipWeapon(g, 'shotgun'); p.special.ammo = 60; p.power = 1;
      ring(['walker','runner','walker','walker','brute','walker','runner','walker','walker','walker','runner','walker'], 4, 7);
    } else if (kind === 'flame') {
      equipWeapon(g, 'flamer'); p.special.ammo = 100;
      ring(['walker','walker','runner','walker','walker','walker','bloater','walker'], 3.5, 6);
    } else if (kind === 'kane') {
      const b = g.boss; g.enemies = g.enemies.filter((e) => e === b || e.kind === 'scav');
      for (let k = 0; k < 24; k++) { const a = k * 0.26, q = w.snap(b.x + Math.cos(a) * 7 * T, b.y + Math.sin(a) * 7 * T); if (q && w.los(q.x, q.y, b.x, b.y)) { p.x = q.x; p.y = q.y; break; } }
      // Pistol at low firepower, so the fight lasts long enough to show his volleys and a charge.
      b.alert = true; b.chargeCd = 0.6; p.power = 1; p.special = null;
    }
    g.cam.ready = false;
  };
})()`;
const BEATS = [[0, 'horde'], [6.5, 'flame'], [11, 'kane']];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
mkdirSync(OUT, { recursive: true });

const server = await createServer({ server: { port: 5199, strictPort: true, host: '127.0.0.1' }, logLevel: 'warn' });
await server.listen();
const BASE = 'http://127.0.0.1:5199';

const profile = mkdtempSync(join(tmpdir(), 'ar-chrome-'));
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${PORT}`, '--no-first-run', '--no-default-browser-check', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', `--user-data-dir=${profile}`, 'about:blank'], { stdio: 'ignore' });
let targets;
for (let i = 0; i < 40 && !targets; i++) { await sleep(500); try { targets = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json(); } catch {} }
if (!targets) throw new Error('Chrome did not start; set CHROME_PATH');
const ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r));
let id = 0; const pending = new Map();
ws.addEventListener('message', (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  if (m.method === 'Runtime.exceptionThrown') console.error('page error:', m.params.exceptionDetails.exception?.description);
});
/** CDP call with a time limit, so a hung page fails loudly instead of stalling the run forever. */
const send = (method, params = {}, timeoutMs = 120000) => new Promise((resolve, reject) => {
  const i = ++id;
  const timer = setTimeout(() => { pending.delete(i); reject(new Error(`CDP ${method} timed out after ${timeoutMs / 1000}s`)); }, timeoutMs);
  pending.set(i, (m) => { clearTimeout(timer); resolve(m); });
  ws.send(JSON.stringify({ id: i, method, params }));
});
const evalJS = async (expression) => (await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })).result?.result?.value;
const waitFor = async (expr) => { for (let i = 0; i < 120; i++) { if (await evalJS(expr)) return; await sleep(250); } throw new Error(`timeout: ${expr}`); };
const shot = async (format = 'png', quality) => Buffer.from((await send('Page.captureScreenshot', { format, quality, captureBeyondViewport: false })).result.data, 'base64');
const viewport = (v) => send('Emulation.setDeviceMetricsOverride', { width: v.w, height: v.h, deviceScaleFactor: v.dsf, mobile: false });

await send('Runtime.enable'); await send('Page.enable');

try {
  if (only !== 'videos') {
    for (const c of COVERS) {
      await viewport(c);
      await send('Page.navigate', { url: `${BASE}/tools/covers.html?z=${c.z}` });
      await waitFor("document.body.dataset.ready === '1'");
      await sleep(300);
      writeFileSync(join(OUT, `${c.name}.png`), await shot('png'));
      console.log(`✓ ${OUT}/${c.name}.png`);
    }
  }
  if (only !== 'covers') {
    for (const v of VIDEOS.filter((x) => !pick || x.name.includes(pick))) {
      // Start each recording from a blank page so the previous run's page can't block the next load.
      await send('Page.navigate', { url: 'about:blank' });
      await sleep(500);
      const frames = mkdtempSync(join(tmpdir(), 'ar-frames-'));
      await viewport(v);
      await send('Page.navigate', { url: `${BASE}/?autopilot&r=high` });
      await waitFor('!!window.__autopilot');
      // Difficulty: Standard looks busiest on video.
      await evalJS("document.querySelector('#mode button:nth-child(2)').click()");
      await evalJS(`window.__autopilot.start(${WARP}, ${v.zoom})`);
      await evalJS(SETUP);
      const n = FPS * GAMEPLAY_SECONDS;
      for (let f = 0; f < n; f++) {
        const beat = BEATS.find(([t]) => Math.round(t * FPS) === f);
        if (beat) await evalJS(`window.__beat('${beat[1]}')`);
        // Footage, not a balance test: keep enough health that one of Kane's volleys can't end the take.
        await evalJS(`{ const p = window.__debug.game.p; if (p.hp < 80) p.hp = 80; } window.__autopilot.step(${1 / FPS})`);
        writeFileSync(join(frames, `${String(f).padStart(4, '0')}.jpg`), await shot('jpeg', 92));
        if (f % 60 === 0) process.stdout.write(`\r${v.name}: frame ${f}/${n}`);
      }
      const W = v.w * v.dsf, H = v.h * v.dsf, out = join(OUT, `${v.name}.mp4`);
      execFileSync('ffmpeg', [
        '-y', '-loglevel', 'error',
        '-loop', '1', '-t', String(COVER_SECONDS), '-framerate', String(FPS), '-i', join(OUT, `${v.cover}.png`),
        '-framerate', String(FPS), '-i', join(frames, '%04d.jpg'),
        '-filter_complex', `[0:v]scale=${W}:${H},setsar=1,format=yuv420p[a];[1:v]scale=${W}:${H},setsar=1,format=yuv420p[b];[a][b]concat=n=2:v=1:a=0[v]`,
        '-map', '[v]', '-an', '-c:v', 'libx264', '-preset', 'slow', '-crf', '20', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', out,
      ]);
      rmSync(frames, { recursive: true, force: true });
      console.log(`\r✓ ${out}                      `);
    }
  }
} finally {
  ws.close();
  const exited = new Promise((r) => chrome.once('exit', r));
  chrome.kill();
  await exited;
  await server.close();
  try { rmSync(profile, { recursive: true, force: true }); } catch { /* temp dir; OS cleans it */ }
}
