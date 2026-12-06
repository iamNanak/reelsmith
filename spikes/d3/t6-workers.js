// Spike D3 (throwaway) T6: CanvasKit alone across N worker threads, 900 frames in total.
// Usage: node t6-workers.js <workers>
import console from 'node:console';
import { performance } from 'node:perf_hooks';
import process from 'node:process';
import { URL } from 'node:url';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { writeFileSync } from 'node:fs';
import { here, highlightAt, lottieFrameAt, makeSourceFrame, stats } from './common.js';
import { inject, makeFixture } from './fixture.js';

const FRAMES = 900;

async function work({ start, step }) {
  const { createEngine } = await import('./engine-ck.js');
  const engine = await createEngine();
  engine.loadLottie(JSON.stringify(inject(makeFixture(), { text: { hero: 'store' } })));
  const sources = [0, 1, 2, 3].map(makeSourceFrame);
  const times = [];
  parentPort.postMessage({ ready: true });
  await new Promise((resolve) => parentPort.once('message', resolve));
  for (let i = start; i < FRAMES; i += step) {
    const t = performance.now();
    const src = sources[i % 4];
    engine.background(src);
    engine.lottie(lottieFrameAt(i));
    engine.speaker(src);
    engine.captions(highlightAt(i));
    engine.read();
    times.push(performance.now() - t);
  }
  parentPort.postMessage({ times });
}

async function main(n) {
  const workers = Array.from(
    { length: n },
    (_, k) => new Worker(new URL(import.meta.url), { workerData: { start: k, step: n } }),
  );
  await Promise.all(workers.map((w) => new Promise((r) => w.once('message', r))));
  const t0 = performance.now();
  const done = workers.map((w) => new Promise((r) => w.once('message', (m) => r(m.times))));
  workers.forEach((w) => w.postMessage('go'));
  const times = (await Promise.all(done)).flat();
  const wallMs = performance.now() - t0;
  await Promise.all(workers.map((w) => w.terminate()));
  const result = {
    engine: 'canvaskit',
    test: 't6',
    workers: n,
    effectiveFps: +((FRAMES * 1000) / wallMs).toFixed(1),
    msPerFrameInWorker: stats(times),
  };
  writeFileSync(`${here}results/canvaskit-t6-${n}w.json`, `${JSON.stringify(result, null, 2)}\n`);
  console.log(JSON.stringify(result));
}

if (isMainThread) await main(Number(process.argv[2] ?? 4));
else await work(workerData);
