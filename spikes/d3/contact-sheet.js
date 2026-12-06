// Spike D3 (throwaway). Builds results/t2-contact-sheet.png from the T2 renders, side by side,
// for a Hindi reader to sign off. Run after `node run.js canvaskit t2` and `node run.js napi t2`.
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';
import { here } from './common.js';

const require = createRequire(import.meta.url);
const { createCanvas, loadImage, GlobalFonts } = require('@napi-rs/canvas');
GlobalFonts.registerFromPath(`${here}fonts/NotoSans-Bold.ttf`, 'RS Sans');

const panels = [
  ['canvaskit (also hybrid text path)', 't2-canvaskit.png'],
  ['@napi-rs/canvas', 't2-napi.png'],
];
const PW = 540;
const PH = 960;
const HEAD = 48;
const sheet = createCanvas(PW * panels.length, PH + HEAD);
const ctx = sheet.getContext('2d');
ctx.fillStyle = '#ffffff';
ctx.fillRect(0, 0, sheet.width, sheet.height);
for (const [k, [label, file]] of panels.entries()) {
  const img = await loadImage(`${here}out/${file}`);
  ctx.drawImage(img, k * PW, HEAD, PW, PH);
  ctx.fillStyle = '#000000';
  ctx.font = '24px "RS Sans"';
  ctx.fillText(label, k * PW + 12, 32);
}
writeFileSync(`${here}results/t2-contact-sheet.png`, sheet.toBuffer('image/png'));

// T1 evidence: the injected Lottie text "store" at frame 15. CanvasKit uses the bundled
// Noto Sans Bold; napi's Lottie player ignores registered fonts and falls back to a system font.
const t1 = [
  ['canvaskit: bundled Noto Sans', 't1-canvaskit-store.png'],
  ['@napi-rs/canvas: system font', 't1-napi-store.png'],
];
const crop = { y: 510, h: 360 };
const t1Sheet = createCanvas(PW * t1.length, crop.h / 2 + HEAD);
const t1Ctx = t1Sheet.getContext('2d');
t1Ctx.fillStyle = '#ffffff';
t1Ctx.fillRect(0, 0, t1Sheet.width, t1Sheet.height);
for (const [k, [label, file]] of t1.entries()) {
  const img = await loadImage(`${here}out/${file}`);
  t1Ctx.drawImage(img, 0, crop.y, 1080, crop.h, k * PW, HEAD, PW, crop.h / 2);
  t1Ctx.fillStyle = '#000000';
  t1Ctx.font = '24px "RS Sans"';
  t1Ctx.fillText(label, k * PW + 12, 32);
}
writeFileSync(`${here}results/t1-lottie-text.png`, t1Sheet.toBuffer('image/png'));
