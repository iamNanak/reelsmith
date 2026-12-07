import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCanvas, ImageData } from '@napi-rs/canvas';
import { describe, it } from 'vitest';
import { createCanvasKitPainter } from '../src/adapters/canvaskit-painter.adapter.js';
import { createFsFontProvider } from '../src/adapters/fs-font-provider.adapter.js';
import { loadFontFaces } from '../src/application/font-faces.js';
import { defaultTheme } from '../src/domain/visual-themes.js';
import type { DisplayItem, DisplayText } from '../src/ports/visual-frames.port.js';

/**
 * Review stills, not a check: set RENDER_STILLS_DIR=<folder> to save a specimen of every
 * library face, drawn through render's own CanvasKit text path, and a data-visual card in
 * Inter next to the Noto fallback it used to get. Skipped otherwise.
 */
const OUT = process.env.RENDER_STILLS_DIR;
const INDEX = fileURLToPath(new URL('../assets/fonts/library/index.json', import.meta.url));
const SAMPLE = 'Stop editing reels by hand 3.2M';
const HINGLISH = 'Bhai ये trick 3.2M लोगों ने देखी';
const ROW = 92;
const COLUMN = 1900;

interface Face {
  readonly family: string;
  readonly weight: number;
  readonly devanagari: boolean;
}

function faces(): Face[] {
  const index = JSON.parse(readFileSync(INDEX, 'utf8')) as {
    families: {
      family: string;
      bundled: boolean;
      scripts: string[];
      faces: { weight: number }[];
    }[];
  };
  // Only bundled families are on disk here; the others download on demand.
  return index.families
    .filter((f) => f.bundled)
    .flatMap((f) =>
      f.faces.map((face) => ({
        family: f.family,
        weight: face.weight,
        devanagari: f.scripts.includes('devanagari'),
      })),
    );
}

function text(value: string, at: { x: number; y: number }, font: Omit<Face, 'devanagari'>) {
  const item: DisplayText = {
    kind: 'text',
    text: value,
    ...at,
    font: { ...font, sizePx: 56 },
    align: 'left',
    color: '#FFFFFFFF',
  };
  return item;
}

function specimenItems(list: readonly Face[], height: number): DisplayItem[] {
  const items: DisplayItem[] = [
    { kind: 'rect', x: 0, y: 0, width: COLUMN * 2, height, fill: '#15171CFF' },
  ];
  let y = [24, 24];
  list.forEach((face, i) => {
    const column = i < Math.ceil(list.length / 2) ? 0 : 1;
    const x = 24 + column * COLUMN;
    const label = { family: 'JetBrains Mono', weight: 400 };
    const name = text(`${face.family} ${String(face.weight)}`, { x, y: y[column] ?? 0 }, label);
    items.push({ ...name, font: { ...name.font, sizePx: 30 }, color: '#8A8F98FF' });
    items.push({ ...text(SAMPLE, { x: x + 620, y: y[column] ?? 0 }, face) });
    if (face.devanagari) {
      y = y.map((v, c) => (c === column ? v + ROW : v));
      items.push(text(HINGLISH, { x: x + 620, y: y[column] ?? 0 }, face));
    }
    y = y.map((v, c) => (c === column ? v + ROW : v));
  });
  return items;
}

function cardItems(x: number, caption: string): DisplayItem[] {
  return [
    { kind: 'rect', x, y: 60, width: 900, height: 520, radius: 40, fill: 'background' },
    {
      kind: 'text',
      text: '3.2M',
      x: x + 450,
      y: 120,
      font: { family: 'Inter', weight: 800, sizePx: 220 },
      align: 'center',
      color: 'accent',
    },
    {
      kind: 'text',
      text: 'views in 30 days',
      x: x + 450,
      y: 400,
      font: { family: 'Inter', weight: 600, sizePx: 64 },
      align: 'center',
      color: 'text',
    },
    {
      kind: 'text',
      text: caption,
      x: x + 450,
      y: 600,
      font: { family: 'Inter', weight: 400, sizePx: 36 },
      align: 'center',
      color: 'neutral',
    },
  ];
}

async function save(name: string, size: { width: number; height: number }, items: DisplayItem[]) {
  const fonts = createFsFontProvider({ stylesDir: '/nonexistent' });
  const noto = await fonts.bundled();
  const named = await loadFontFaces(fonts, new Map());
  if (!noto.ok || !named.ok) throw new Error('fonts missing');
  const withLibrary = !name.includes('before');
  const painter = await createCanvasKitPainter({
    fonts: noto.value,
    size,
    ...(withLibrary ? { faces: named.value.faces } : {}),
  });
  const { region } = painter.paintDisplayList({
    list: { items },
    theme: defaultTheme(),
    images: { image: () => undefined },
  });
  painter.dispose();
  if (region === undefined) throw new Error('nothing drawn');
  const image = createCanvas(size.width, size.height);
  const ctx = image.getContext('2d');
  ctx.fillStyle = '#2B2F38';
  ctx.fillRect(0, 0, size.width, size.height);
  const data = new Uint8ClampedArray(region.data);
  const layer = createCanvas(region.box.width, region.box.height);
  layer.getContext('2d').putImageData(new ImageData(data, region.box.width), 0, 0);
  ctx.drawImage(layer, region.box.x, region.box.y);
  writeFileSync(join(OUT ?? '.', name), image.toBuffer('image/png'));
}

describe.skipIf(OUT === undefined)('font stills', { timeout: 120_000 }, () => {
  it('saves the library specimen sheet', async () => {
    const list = faces();
    const rows = list.length + list.filter((face) => face.devanagari).length;
    const height = Math.ceil(rows / 2) * ROW + 160;
    await save('font-specimen.png', { width: COLUMN * 2, height }, specimenItems(list, height));
  });

  it('saves a data-visual card in Inter, and the Noto fallback it replaces', async () => {
    const size = { width: 1080, height: 700 };
    await save('visual-inter-after.png', size, cardItems(90, 'Inter 800 / 600 / 400'));
    await save('visual-inter-before.png', size, cardItems(90, 'before: Noto Sans Bold fallback'));
  });
});
