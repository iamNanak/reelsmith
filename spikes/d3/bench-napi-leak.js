// Spike D3 (throwaway). Which @napi-rs/canvas call leaks native memory? Run with --expose-gc.
import console from 'node:console';
import { createRequire } from 'node:module';
import process from 'node:process';
import { setImmediate } from 'node:timers';
import { H, W } from './common.js';

const require = createRequire(import.meta.url);
const { createCanvas, ImageData } = require('@napi-rs/canvas');
const cv = createCanvas(W, H);
const ctx = cv.getContext('2d');
const scratch = createCanvas(W, H);
const sctx = scratch.getContext('2d');
const data = new Uint8ClampedArray(W * H * 4).fill(128);
const reused = new ImageData(data, W, H);

const ops = {
  getImageData: () => ctx.getImageData(0, 0, W, H),
  canvasData: () => cv.data(),
  newImageData: () => new ImageData(data, W, H),
  putImageDataNew: () => ctx.putImageData(new ImageData(data, W, H), 0, 0),
  putImageDataReused: () => ctx.putImageData(reused, 0, 0),
  drawImageCanvas: () => ctx.drawImage(scratch, 0, 0),
  putThenDraw: () => {
    sctx.putImageData(reused, 0, 0);
    ctx.drawImage(scratch, 0, 0);
  },
};

const rssMb = () => Math.round(process.memoryUsage().rss / 1048576);
const name = process.argv[2];
globalThis.gc();
const before = rssMb();
const tick = () => new Promise((r) => setImmediate(r));
const yieldEach = process.argv[3] === 'yield';
for (let i = 0; i < 300; i++) {
  if (yieldEach) await tick();
  ops[name]();
  if (i % 50 === 0) globalThis.gc();
}
globalThis.gc();
console.log(name.padEnd(20), 'rss MB before', before, 'after 300', rssMb());
