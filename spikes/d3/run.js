// Spike D3 (throwaway).
// Usage: node run.js <canvaskit|napi|hybrid|hybrid-region> <t1|t2|t3|t4|t5|t7|t8|hash>
import { execFileSync } from 'node:child_process';
import console from 'node:console';
import process from 'node:process';
import { setImmediate } from 'node:timers';
import { mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { DEVANAGARI, H, T2_LINES, W, here, highlightAt, lottieFrameAt } from './common.js';
import { makeSourceFrame, sha256, stats } from './common.js';
import { inject, makeFixture } from './fixture.js';

const t0 = performance.now();
const [engineName, test] = process.argv.slice(2);
const { createEngine } = await import(
  `./engine-${engineName === 'canvaskit' ? 'ck' : engineName}.js`
);
const engine = await createEngine();
const lottieJson = (opts) => JSON.stringify(inject(makeFixture(), opts));
const STORE = { text: { hero: 'store' }, color: { accent: [0.6, 1, 0] } };
const HINDI = { ...STORE, text: { hero: 'किसी' }, fontName: 'NotoSansDevanagari-Bold' };
const markers = engine.loadLottie(lottieJson(STORE));
const initMs = performance.now() - t0;
mkdirSync(`${here}results`, { recursive: true });
mkdirSync(`${here}out`, { recursive: true });

const px = (bytes, x, y) => Array.from(bytes.slice((y * W + x) * 4, (y * W + x) * 4 + 4));

function blueSum(bytes) {
  let sum = 0;
  for (let y = 560; y < 840; y++) for (let x = 140; x < 940; x++) sum += bytes[(y * W + x) * 4 + 2];
  return sum;
}

function lottieOnly(frame) {
  engine.clear([0, 0, 0]);
  engine.lottie(frame);
  return engine.read();
}

function t1() {
  const at15 = lottieOnly(15);
  const card = px(at15, 110, 700);
  const storeHash = sha256(at15);
  writeFileSync(`${here}out/t1-${engine.name}-store.png`, engine.png());
  const ramp = [2, 2.5, 3].map((f) => blueSum(lottieOnly(f)));
  engine.loadLottie(lottieJson({ text: { hero: 'HERO' }, color: { accent: [1, 0, 0] } }));
  const heroBytes = lottieOnly(15);
  const heroCard = px(heroBytes, 110, 700);
  const heroHash = sha256(heroBytes);
  engine.loadLottie(lottieJson(HINDI));
  lottieOnly(15);
  writeFileSync(`${here}out/t1-${engine.name}-hindi.png`, engine.png());
  return {
    markers,
    injectedCardPixel: card,
    expectedCardPixel: [153, 255, 0, 255],
    defaultCardPixel: heroCard,
    textChangesFrame: storeHash !== heroHash,
    opacityRampBlueSum: ramp,
    fractionalSeekBetween: ramp[0] < ramp[1] && ramp[1] < ramp[2],
  };
}

function t2() {
  engine.clear([24, 24, 24]);
  const glyphs = T2_LINES.map((line, k) => engine.textLine(line, 40 + k * 120, 56));
  engine.loadLottie(lottieJson(HINDI));
  engine.lottie(15);
  engine.captions(4);
  writeFileSync(`${here}out/t2-${engine.name}.png`, engine.png());
  return { devanagariCodepoints: [...DEVANAGARI].length, shapedGlyphsPerLine: glyphs };
}

function t3() {
  const S = [200, 100, 50];
  const frame = new Uint8Array(W * H * 4);
  // Mask by column: x < 360 → alpha 0, x < 720 → 255, else 128.
  const alphaAt = (x) => [0, 255, 128][Math.min(2, Math.floor(x / 360))];
  for (let i = 0; i < W * H; i++) frame.set([...S, alphaAt(i % W)], i * 4);
  engine.clear([10, 20, 30]);
  engine.background(frame);
  const bg = engine.read();
  const background = [100, 500, 900].map((x) => px(bg, x, 100));
  engine.clear([10, 20, 30]);
  engine.rect([255, 0, 0], [0, 0, W, H]);
  engine.speaker(frame);
  const fg = engine.read();
  const masked = [100, 500, 900].map((x) => px(fg, x, 100));
  return {
    background,
    backgroundExpected: [S, S, S].map((c) => [...c, 255]),
    masked,
    maskedExpected: [
      [255, 0, 0, 255],
      [...S, 255],
      [227, 50, 25, 255],
    ],
  };
}

const sources = [0, 1, 2, 3].map(makeSourceFrame);

function renderFrame(i) {
  const src = sources[i % sources.length];
  const marks = [performance.now()];
  engine.background(src);
  marks.push(performance.now());
  engine.lottie(lottieFrameAt(i));
  marks.push(performance.now());
  engine.speaker(src);
  marks.push(performance.now());
  engine.captions(highlightAt(i));
  marks.push(performance.now());
  const bytes = engine.read();
  marks.push(performance.now());
  return { bytes, parts: marks.slice(1).map((m, k) => m - marks[k]) };
}

// A real render loop awaits sink.write each frame; that turn of the event loop is also when
// N-API frees native pixel buffers, so the spike yields once per frame (outside the timing).
const tick = () => new Promise((resolve) => setImmediate(resolve));

async function t4(frames = 900) {
  for (let i = 0; i < 10; i++) renderFrame(i);
  const totals = [];
  const parts = [[], [], [], [], []];
  for (let i = 0; i < frames; i++) {
    const r = renderFrame(i);
    r.parts.forEach((p, k) => parts[k].push(p));
    totals.push(r.parts.reduce((s, v) => s + v, 0));
    await tick();
  }
  const names = ['background', 'lottie', 'speaker', 'captions', 'readPixels'];
  const breakdown = Object.fromEntries(names.map((n, k) => [n, stats(parts[k]).mean]));
  const s = stats(totals);
  return { frames, msPerFrame: s, fps: +(1000 / s.mean).toFixed(1), breakdown };
}

function mem() {
  const m = process.memoryUsage();
  const mb = (b) => +(b / 1048576).toFixed(1);
  return {
    rss: mb(m.rss),
    heap: mb(m.heapUsed),
    external: mb(m.external),
    wasm: mb(engine.wasmBytes()),
  };
}

async function t5() {
  const samples = [];
  let peakRss = 0;
  for (let i = 0; i < 1800; i++) {
    renderFrame(i);
    await tick();
    peakRss = Math.max(peakRss, process.memoryUsage().rss);
    if (i % 150 === 0 || i === 1799) samples.push({ frame: i, ...mem() });
  }
  return { peakRssMb: +(peakRss / 1048576).toFixed(1), samples };
}

function hashFrame() {
  return sha256(renderFrame(37).bytes);
}

function t7() {
  const first = hashFrame();
  for (let i = 0; i < 60; i++) renderFrame(i);
  const second = hashFrame();
  const child = () =>
    execFileSync(process.execPath, [`${here}run.js`, engineName, 'hash'], {
      encoding: 'utf8',
    }).trim();
  const processes = [child(), child()];
  return {
    inProcess: [first, second],
    processes,
    identical: new Set([first, second, ...processes]).size === 1,
  };
}

function dirSize(path) {
  const st = statSync(path);
  if (!st.isDirectory()) return st.size;
  return readdirSync(path).reduce((s, n) => s + dirSize(`${path}/${n}`), 0);
}

function t8() {
  const f0 = performance.now();
  renderFrame(0);
  const firstFrameMs = performance.now() - f0;
  const napiPkgs = ['@napi-rs/canvas', '@napi-rs/canvas-darwin-arm64'];
  const pkgs = {
    napi: napiPkgs,
    canvaskit: ['canvaskit-wasm'],
    hybrid: [...napiPkgs, 'canvaskit-wasm'],
    'hybrid-region': [...napiPkgs, 'canvaskit-wasm'],
  }[engineName];
  const installMb = pkgs.reduce((s, p) => s + dirSize(`${here}node_modules/${p}`), 0) / 1048576;
  return {
    initMs: +initMs.toFixed(1),
    firstFrameMs: +firstFrameMs.toFixed(1),
    installMb: +installMb.toFixed(1),
  };
}

const tests = { t1, t2, t3, t4, t5, t7, t8 };
if (test === 'hash') {
  process.stdout.write(`${hashFrame()}\n`);
} else {
  const result = { engine: engine.name, test, ...(await tests[test]()) };
  writeFileSync(
    `${here}results/${engine.name}-${test}.json`,
    `${JSON.stringify(result, null, 2)}\n`,
  );
  console.log(JSON.stringify(result));
}
void H;
