import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { createCanvasKitPainter } from './canvaskit-painter.adapter.js';
import {
  canvasKitHeapBytes,
  createStage,
  deleteStage,
  loadCanvasKit,
} from './canvaskit-runtime.adapter.js';
import { createFsFontProvider } from './fs-font-provider.adapter.js';

/**
 * CanvasKit's WASM heap only grows (QA C2: after about a minute of drafts every MakeSurface
 * failed). A surface's pixels are a separate malloc that only Surface.dispose() frees, so
 * painters made and disposed again and again must leave the heap where it was.
 */
const SIZE = { width: 1080, height: 1920 };
const MB = 1024 * 1024;

const lines = (round: number) =>
  Array.from({ length: 20 }, (_, i) => `Caption line ${String(round)}-${String(i)} with words`);

async function painterRound(round: number): Promise<void> {
  const fonts = await createFsFontProvider({ stylesDir: '/nonexistent' }).bundled();
  if (!fonts.ok) throw new Error(fonts.error.message);
  const painter = await createCanvasKitPainter({ fonts: fonts.value, size: SIZE });
  try {
    for (const text of lines(round)) painter.measurer.inkExtent?.(text, 88);
  } finally {
    painter.dispose();
  }
}

describe('CanvasKit heap', () => {
  it('does not grow when full-size stages are made and freed again and again', async () => {
    const ck = await loadCanvasKit();
    deleteStage(createStage(ck, SIZE));
    const before = canvasKitHeapBytes(ck);
    for (let i = 0; i < 60; i += 1) deleteStage(createStage(ck, SIZE));
    expect((canvasKitHeapBytes(ck) - before) / MB).toBeLessThan(1);
  });

  it('does not grow over many painters that measure caption ink', async () => {
    const ck = await loadCanvasKit();
    await painterRound(0);
    await painterRound(1);
    const before = canvasKitHeapBytes(ck);
    for (let round = 2; round < 12; round += 1) await painterRound(round);
    expect((canvasKitHeapBytes(ck) - before) / MB).toBeLessThan(1);
  }, 60_000);
});

describe('raster surfaces', () => {
  it('are made only through makeRasterSurface, so every one is freed with dispose()', async () => {
    const src = fileURLToPath(new URL('..', import.meta.url));
    const files = (await readdir(src, { recursive: true })).filter(
      (file) => file.endsWith('.ts') && !file.endsWith('.test.ts'),
    );
    const makers: string[] = [];
    for (const file of files) {
      const code = await readFile(join(src, file), 'utf8');
      if (/\bMake(RasterDirect)?Surface\(/u.test(code)) makers.push(file);
    }
    expect(makers).toEqual([join('adapters', 'canvaskit-runtime.adapter.ts')]);
  });
});
